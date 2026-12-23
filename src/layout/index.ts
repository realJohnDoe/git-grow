import type { HistoryFileEntry } from '../history'

/** Distance between rings: a Node's ring is its depth. */
export const RING = 40

export interface Position {
  x: number
  y: number
}

/** The rectangle around some Positions. */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/**
 * The Positions of every living Node at one Commit. A Node's index is its place in
 * `paths`: Directories first, each after its parent, then Files.
 */
export interface Layout {
  paths: string[]
  /** How many of `paths`, from the start, are Directories. */
  directories: number
  /** The index of each Node's Directory; the Root's own is 0. */
  parents: Int32Array
  /** The File id of each Node, -1 for a Directory. It has no part in the Positions. */
  files: Int32Array
  /** The Position of Node `i` is `(xy[2i], xy[2i + 1])`. */
  xy: Float32Array
  /** The smallest Box around every Position. */
  box: Box
  /** The wedge of Node `i`, as the angles `(spans[2i], spans[2i + 1])` clockwise from straight up, in radians. */
  spans: Float32Array
  /** PROTOTYPE: how many Files are under a Directory that is drawn closed, as one Node; 0 for every other Node. */
  closed: Int32Array
  /** The index of the Node at `path`, or -1. */
  find(path: string): number
}

/** PROTOTYPE (#118): which Nodes a layout shows. */
export interface Rule {
  /** The most Nodes to open Directories for. */
  limit: number
  /** The Directory the limit is spent in first; `''` is none. */
  focus: string
  /** Wedges are sized by the Nodes shown instead of the Files, and `focus` gets at least three quarters of the circle. */
  unfold: boolean
}

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/**
 * Lays out the trees whose Files are at any of `allPaths`. Sorting those once is what makes a
 * layout cheap: a Commit's Nodes are in the same order, with the ones that are not alive left out.
 */
export function buildLayouts(allPaths: Iterable<string>): (files: readonly HistoryFileEntry[], rule?: Rule) => Layout {
  const children = new Map<string, string[]>([['', []]])
  const add = (path: string) => {
    if (children.has(path)) return
    children.set(path, [])
    const parent = parentOf(path)
    add(parent)
    children.get(parent)!.push(path)
  }
  for (const path of allPaths) add(path)

  // Every Path breadth first, children by Path among their siblings: a parent comes before its
  // children, and each Directory's children are together. A Path's place in `order` is its rank.
  const order = ['']
  const ranks = new Map([['', 0]])
  const parentRank = [0]
  const depth = [0]
  for (let r = 0; r < order.length; r++) {
    for (const path of children.get(order[r]!)!.sort((a, b) => (a < b ? -1 : 1))) {
      ranks.set(path, order.length)
      order.push(path)
      parentRank.push(r)
      depth.push(depth[r]! + 1)
    }
  }
  const total = order.length

  /** The children of rank r are the ranks from `kids[r]` to `kids[r + 1]`, as `order` is breadth first. */
  const kids = new Int32Array(total + 1).fill(total)
  for (let r = total - 1, end = total; r >= 0; r--) {
    end -= children.get(order[r]!)!.length
    kids[r] = end
  }

  /**
   * PROTOTYPE: which Directories to open. From the Root, always the one with the most living Files
   * whose children still fit, so that it depends on nothing but the tree and `rule`.
   */
  function choose(count: Int32Array, { limit, focus }: Rule) {
    const open = new Uint8Array(total)
    const living = (r: number) => {
      let n = 0
      for (let c = kids[r]!; c < kids[r + 1]!; c++) if (count[c]) n++
      return n
    }
    /** Opens `r`, and gives its child Directories to `frontier`. */
    const expand = (r: number, frontier: number[]) => {
      open[r] = 1
      for (let c = kids[r]!; c < kids[r + 1]!; c++) if (count[c] && fileOf[c] === -1) frontier.push(c)
    }
    const greedy = (frontier: number[], room: number) => {
      while (frontier.length) {
        let best = 0
        for (let i = 1; i < frontier.length; i++) if (count[frontier[i]!]! > count[frontier[best]!]!) best = i
        const r = frontier.splice(best, 1)[0]!
        const n = living(r)
        if (n > room) continue
        room -= n
        expand(r, frontier)
      }
      return room
    }
    const at = ranks.get(focus) ?? 0
    const target = count[at] && fileOf[at] === -1 ? at : 0
    // The way to the focus is always open, whatever the limit.
    const way: number[] = []
    for (let r = target; r > 0; r = parentRank[r]!) way.unshift(r)
    const around: number[] = []
    let beside = 0
    if (target) {
      expand(0, around)
      beside += living(0)
      for (const r of way.slice(0, -1)) {
        expand(r, around)
        beside += living(r)
      }
    }
    const inside: number[] = []
    expand(target, inside)
    const room = greedy(inside, limit - living(target))
    // What is left over goes to the rest, so a small repository stays as it is.
    greedy(around.filter((r) => !way.includes(r)), room - beside)
    return { open, target }
  }

  // Working space, by rank, that every layout overwrites.
  /** The File id, or -1. */
  const fileOf = new Int32Array(total)
  /** Where the wedge of a Directory's next child starts, and how much of the circle one File gets there. */
  const next = new Float64Array(total)
  const share = new Float64Array(total)

  /**
   * Gives every living Node a Position as a radial tree over the tree of `files`
   * alone: the Root at (0, 0), a Node's ring its depth, and each Directory a wedge
   * sized by its share of the Files, children ordered by Path.
   * A pure function of the Paths, so a Commit looks the same however you got to it.
   */
  return function layoutAt(files, rule) {
    /** How many living Files are at or under each Path. */
    const count = new Int32Array(total)
    fileOf.fill(-1)
    for (const { id, path } of files) {
      const r = ranks.get(path)!
      fileOf[r] = id
      count[r] = 1
    }
    let nodes = 1
    let directories = 1
    for (let r = total - 1; r > 0; r--) {
      if (!count[r]) continue
      count[parentRank[r]!]! += count[r]!
      nodes++
      if (fileOf[r] === -1) directories++
    }
    /** What a Node's wedge is sized by. */
    let size: ArrayLike<number> = count
    /** Whether each Path has a Node, and whether it is a closed Directory. */
    let has: ArrayLike<number> = count
    let open: Uint8Array | undefined
    if (rule) {
      const chosen = choose(count, rule)
      open = chosen.open
      const visible = new Uint8Array(total)
      visible[0] = 1
      nodes = directories = 1
      for (let r = 1; r < total; r++) {
        const p = parentRank[r]!
        if (!count[r] || !visible[p] || !open[p]) continue
        visible[r] = 1
        nodes++
        if (fileOf[r] === -1) directories++
      }
      has = visible
      if (rule.unfold) {
        const { target } = chosen
        const within = new Uint8Array(total)
        let [mine, others] = [0, 0]
        for (let r = target; r < total; r++) {
          within[r] = r === target || within[parentRank[r]!] ? 1 : 0
          if (visible[r] && !open[r] && within[r]) mine++
        }
        for (let r = 1; r < total; r++) if (visible[r] && !open[r] && !within[r]) others++
        const shrink = others ? Math.min(1, mine / (3 * others)) : 1
        const leaves = new Float64Array(total)
        for (let r = total - 1; r > 0; r--) {
          if (!visible[r]) continue
          if (!open[r]) leaves[r] = within[r] ? 1 : shrink
          leaves[parentRank[r]!]! += leaves[r]!
        }
        size = leaves
      }
    }

    const paths = new Array<string>(nodes).fill('')
    const parents = new Int32Array(nodes)
    const ids = new Int32Array(nodes).fill(-1)
    const xy = new Float32Array(2 * nodes)
    const spans = new Float32Array(2 * nodes)
    const closed = new Int32Array(nodes)
    /** The index of each living Node, by rank. */
    const index = new Int32Array(total).fill(-1)
    index[0] = 0
    spans[1] = 2 * Math.PI
    next[0] = 0
    share[0] = (2 * Math.PI) / size[0]!
    const box = { x0: 0, y0: 0, x1: 0, y1: 0 }
    let directory = 1
    let file = directories
    for (let r = 1; r < total; r++) {
      if (!has[r]) continue
      const p = parentRank[r]!
      const x0 = next[p]!
      const x1 = (next[p] = x0 + size[r]! * share[p]!)
      next[r] = x0
      share[r] = (x1 - x0) / size[r]!
      const i = (index[r] = fileOf[r] === -1 ? directory++ : file++)
      paths[i] = order[r]!
      parents[i] = index[p]!
      ids[i] = fileOf[r]!
      if (open && !open[r] && fileOf[r] === -1) closed[i] = count[r]!
      spans[2 * i] = x0
      spans[2 * i + 1] = x1
      const angle = (x0 + x1) / 2
      const radius = RING * depth[r]!
      const x = (xy[2 * i] = radius * Math.sin(angle))
      const y = (xy[2 * i + 1] = -radius * Math.cos(angle))
      if (x < box.x0) box.x0 = x
      else if (x > box.x1) box.x1 = x
      if (y < box.y0) box.y0 = y
      else if (y > box.y1) box.y1 = y
    }
    return { paths, directories, parents, files: ids, xy, box, spans, closed, find: (path) => index[ranks.get(path) ?? -1] ?? -1 }
  }
}
