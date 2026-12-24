import { packEnclose, packSiblings } from 'd3-hierarchy'
import type { HistoryFileEntry } from '../history'

/** The radius of a File's circle. */
export const FILE_RADIUS = 5

/** The rectangle around some circles. */
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/**
 * Every living Node at one Commit as a circle inside the circle of its Directory. A Node's index is
 * its place in `paths`: Directories first, each after its parent, then Files.
 */
export interface Layout {
  paths: string[]
  /** How many of `paths`, from the start, are Directories. */
  directories: number
  /** The index of each Node's Directory; the Root's own is 0. */
  parents: Int32Array
  /** The File id of each Node, -1 for a Directory. It has no part in where the circles are. */
  files: Int32Array
  /** The middle of the circle of Node `i` is `(xy[2i], xy[2i + 1])`. */
  xy: Float32Array
  /** The radius of the circle of each Node. */
  radii: Float32Array
  /** How many Files are under each Directory. */
  counts: Int32Array
  /** The radius of the largest child of each Directory, 0 for one without children. */
  largest: Float32Array
  /** The Box around the Root's circle. */
  box: Box
  /** The index of the Node at `path`, or -1. */
  find(path: string): number
}

export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** The circles of the children of a Directory, seen from the middle of its own. */
interface Packing {
  /** Padded, to keep circles apart. */
  circles: { r: number; x: number; y: number }[]
  /** The radius of the Directory. */
  r: number
}

function pack(radii: number[]): Packing {
  // Only the Root of an empty tree has no children.
  if (!radii.length) return { circles: [], r: FILE_RADIUS + 2 }
  const circles = radii.map((r) => ({ r, x: 0, y: 0 }))
  const around = packEnclose(packSiblings(circles))
  for (const circle of circles) {
    circle.x -= around.x
    circle.y -= around.y
  }
  return { circles, r: around.r + 2 }
}

const byPath = (a: string, b: string) => (a < b ? -1 : 1)

/**
 * Lays out the trees whose Files are at any of `allPaths`. A layout is made for every Commit shown, so
 * what is the same for many is worked out once: the order of the Paths, and how a Directory's children
 * are packed, which depends on their radii alone.
 */
export function buildLayouts(allPaths: Iterable<string>): (files: readonly HistoryFileEntry[]) => Layout {
  // By rank: every Directory breadth first, so a parent comes before its children, then every File,
  // by its Directory. Siblings are by Path, never by size, or Directories would swap places during Play.
  // A Path that is a File at one Commit and a Directory at another has a rank as each.
  const directoriesIn = new Map<string, string[]>([['', []]])
  const filesIn = new Map<string, string[]>()
  const addDirectory = (path: string) => {
    if (directoriesIn.has(path)) return
    directoriesIn.set(path, [])
    addDirectory(parentOf(path))
    directoriesIn.get(parentOf(path))!.push(path)
  }
  for (const path of new Set(allPaths)) {
    const parent = parentOf(path)
    addDirectory(parent)
    const siblings = filesIn.get(parent)
    if (siblings) siblings.push(path)
    else filesIn.set(parent, [path])
  }
  const order = ['']
  const parentRank = [0]
  /** The first of a Directory's Directories, which are together. */
  const firstIn: number[] = []
  for (let d = 0; d < order.length; d++) {
    firstIn[d] = order.length
    for (const path of directoriesIn.get(order[d]!)!.sort(byPath)) parentRank[order.push(path) - 1] = d
  }
  /** How many ranks are Directories. */
  const split = order.length
  firstIn.push(split)
  for (let d = 0; d < split; d++) for (const path of filesIn.get(order[d]!)?.sort(byPath) ?? []) parentRank[order.push(path) - 1] = d
  const total = order.length
  const directoryRank = new Map(order.slice(0, split).map((path, d) => [path, d]))
  const fileRank = new Map(order.slice(split).map((path, f) => [path, split + f]))

  /** The last Packing of each Directory. */
  const packings = new Array<Packing | undefined>(split)
  /** The Packing for children with these radii, in this order: the last one if it still is, as it would come out the same. */
  const packingOf = (d: number, radii: number[]) => {
    const last = packings[d]
    if (last?.circles.length === radii.length && radii.every((r, i) => r === last.circles[i]!.r)) return last
    return (packings[d] = pack(radii))
  }
  let last: { files: readonly HistoryFileEntry[]; layout: Layout } | undefined

  /**
   * Lays out the tree of `files` as nested circles, the Root's at (0, 0): in each Directory, Directories
   * first, then Files. A pure function of the Paths, so a Commit looks the same however you got to it.
   */
  return function layoutAt(files) {
    // Most Commits only modify Files. A step back makes the entries anew, so they are compared by what is in them.
    const before = last?.files
    if (last && before?.length === files.length && files.every(({ id, path }, i) => id === before[i]!.id && path === before[i]!.path)) return last.layout

    /** The File id, by rank. */
    const fileOf = new Int32Array(total).fill(-1)
    /** How many Files are in each Directory itself, and how many under it, by rank. */
    const own = new Int32Array(split)
    const under = new Int32Array(split)
    for (const { id, path } of files) {
      const f = fileRank.get(path)!
      fileOf[f] = id
      own[parentRank[f]!]!++
    }
    let directories = 0
    for (let d = split - 1; d >= 0; d--) {
      under[d]! += own[d]!
      if (d && !under[d]) continue
      directories++
      if (d) under[parentRank[d]!]! += under[d]!
      const radii: number[] = []
      for (let c = firstIn[d]!; c < firstIn[d + 1]!; c++) if (under[c]) radii.push(packings[c]!.r * 1.04 + 1.5)
      for (let n = own[d]!; n > 0; n--) radii.push(FILE_RADIUS + 1)
      packingOf(d, radii)
    }

    const nodes = directories + files.length
    const paths = new Array<string>(nodes).fill('')
    const parents = new Int32Array(nodes)
    const ids = new Int32Array(nodes).fill(-1)
    const xy = new Float32Array(2 * nodes)
    const radii = new Float32Array(nodes)
    const counts = new Int32Array(directories)
    const largest = new Float32Array(directories)
    /** The index of each living Node, by rank. */
    const index = new Int32Array(total).fill(-1)
    /** The middle of each Directory, more exact than in `xy`, and how many of its children are placed, by rank. */
    const xs = new Float64Array(split)
    const ys = new Float64Array(split)
    const placed = new Int32Array(split)
    let i = 0
    for (let rank = 0; rank < total; rank++) {
      const isFile = rank >= split
      if (isFile ? fileOf[rank] === -1 : rank && !under[rank]) continue
      const p = parentRank[rank]!
      const circle = rank ? packings[p]!.circles[placed[p]!++]! : { x: 0, y: 0 }
      const x = xs[p]! + circle.x
      const y = ys[p]! + circle.y
      const r = isFile ? FILE_RADIUS : packings[rank]!.r
      index[rank] = i
      paths[i] = order[rank]!
      parents[i] = index[p]!
      ids[i] = fileOf[rank]!
      xy[2 * i] = x
      xy[2 * i + 1] = y
      radii[i] = r
      if (!isFile) {
        xs[rank] = x
        ys[rank] = y
        counts[i] = under[rank]!
      }
      if (rank) largest[index[p]!] = Math.max(largest[index[p]!]!, r)
      i++
    }
    const { r } = packings[0]!
    const find = (path: string) => {
      const d = index[directoryRank.get(path) ?? -1] ?? -1
      return d < 0 ? (index[fileRank.get(path) ?? -1] ?? -1) : d
    }
    const layout = { paths, directories, parents, files: ids, xy, radii, counts, largest, box: { x0: -r, y0: -r, x1: r, y1: r }, find }
    last = { files, layout }
    return layout
  }
}
