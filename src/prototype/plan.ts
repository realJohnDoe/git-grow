/**
 * PROTOTYPE for issue #118: a tree that shows only as many Nodes as fit without overlapping.
 * Every Node claims the width it needs on its ring, in CSS px. A Directory opens only if there is
 * room for its child Directories; of too many siblings, the smallest share one "+N" Node. Files share
 * one Node too, and are shown one by one only where there is room left after the Directories.
 * A pure function of the Files, the selection and the size of the canvas.
 */
import type { HistoryFileEntry } from '../history'
import type { Layout } from '../layout'

export interface Plan {
  focus: string
  /** The radius there is for the tree, in CSS px. */
  room: number
  /** The focus is in the middle and nothing around it is shown. */
  centre: boolean
  /** How many levels are shown under the focus. */
  levels: number
  /** Scales what Nodes claim: larger shows fewer. */
  size: number
}

/** What the drawing needs besides the Layout. */
export interface Look {
  /** The radius of each Node. */
  radii: Float32Array
  /** How far each Node is under the focus: 0 is the focus, -1 is around it. */
  levels: Int8Array
  /** How many Files are at or under each Node. */
  counts: Int32Array
  /** The distance of each Node from the middle, and of every ring. */
  distance: Float32Array
  rings: number[]
  /** What is in each "+N" Node, by its Path. */
  bundles: Map<string, { files: number[]; dirs: string[]; label: string }>
}
export type PlanLayout = Layout & { look: Look }
export const lookOf = (layout: Layout | undefined): Look | undefined => (layout as PlanLayout | undefined)?.look

/** Ends the Path of a "+N" Node. No File is called this. */
export const BUNDLE = '/+'
const TAU = 2 * Math.PI
/** The ring distance on the way to the focus, at most between other rings, and the share of the circle around the focus. */
const NEAR = 22
const FAR = 64
const AROUND = 0.2
const GAP = 3

interface Tree { path: string; file: number; count: number; kids: Map<string, Tree> }
interface Shown { path: string; file: number; count: number; depth: number; level: number; kids: Shown[]; open: boolean; tree?: Tree; need: number; parent?: Shown }

function treeOf(files: readonly HistoryFileEntry[]): Tree {
  const root: Tree = { path: '', file: -1, count: 0, kids: new Map() }
  for (const { id, path } of files) {
    let at = root
    at.count++
    for (let i = 0; i <= path.length; ) {
      let end = path.indexOf('/', i)
      if (end < 0) end = path.length
      const name = path.slice(i, end)
      let next = at.kids.get(name)
      if (!next) at.kids.set(name, (next = { path: path.slice(0, end), file: end === path.length ? id : -1, count: 0, kids: new Map() }))
      next.count++
      at = next
      i = end + 1
    }
  }
  return root
}

/** The radius a leaf would like, in CSS px. */
const wish = (v: { file: number; count: number }) => (v.file >= 0 ? 3.5 : Math.min(10, 4 + 0.5 * Math.log2(v.count)))

export function planLayout(files: readonly HistoryFileEntry[], plan: Plan): PlanLayout {
  const root = treeOf(files)
  let target = root
  const way = [root]
  for (const name of plan.focus ? plan.focus.split('/') : []) {
    const next = target.kids.get(name)
    if (!next || next.file >= 0) {
      target = root
      way.length = 1
      break
    }
    way.push((target = next))
  }
  if (plan.centre) way.splice(0, way.length - 1)
  const f = way.length - 1
  const bundles: Look['bundles'] = new Map()

  const show = (t: Tree, depth: number): Shown => ({ path: t.path, file: t.file, count: t.count, depth, level: depth - f, kids: [], open: false, tree: t, need: 0 })
  /** The `keep` largest child Directories, by Path, and one Node for everything else. */
  function children(v: Shown, keep: number, always?: Tree): Shown[] {
    const all = [...v.tree!.kids.values()].sort((a, b) => Number(a.file >= 0) - Number(b.file >= 0) || b.count - a.count || (a.path < b.path ? -1 : 1))
    const cut = Math.min(keep, all.filter((t) => t.file < 0).length)
    const kept = all.slice(0, cut)
    const rest = all.slice(cut)
    // One Node for a single one saves nothing.
    if (rest.length === 1) kept.push(rest.pop()!)
    if (always && rest.includes(always)) {
      rest.splice(rest.indexOf(always), 1)
      kept.push(always)
    }
    const out = kept.sort((a, b) => (a.path < b.path ? -1 : 1)).map((t) => show(t, v.depth + 1))
    if (rest.length) {
      const path = v.path + BUNDLE
      const dirs = rest.filter((t) => t.file < 0).map((t) => t.path)
      bundles.set(path, { files: rest.filter((t) => t.file >= 0).map((t) => t.file), dirs, label: !dirs.length ? `${rest.length} files` : `+${rest.length}` })
      out.push({ path, file: -1, count: rest.reduce((n, t) => n + t.count, 0), depth: v.depth + 1, level: v.level + 1, kids: [], open: false, need: 0 })
    }
    for (const k of out) k.parent = v
    return out
  }

  const top = show(target, f)
  /** The deepest ring there is, and how far each ring is from the middle. */
  let deepest = f + 1
  const inner = Math.min(f * NEAR, 0.45 * plan.room)
  const ring = (depth: number, to = deepest) => (depth <= f ? (f ? (depth * inner) / f : 0) : inner + (depth - f) * Math.min(FAR, (plan.room - inner) / (to - f)))
  /** The angle a Node and all under it need; the rings move closer together as the tree gets deeper. */
  function need(v: Shown, to: number): number {
    const own = v.depth ? (2 * wish(v.open ? { file: -1, count: 1 } : v) + GAP) * plan.size / Math.max(1, ring(v.depth, to)) : 0
    return (v.need = Math.max(own, v.kids.reduce((sum, k) => sum + need(k, to), 0)))
  }
  const circle = f ? TAU * (1 - AROUND) : TAU
  const fits = (to = deepest, share = 1) => need(top, to) <= circle * share
  /** Opens `v` with its `keep` largest Directories if they fit. */
  function open(v: Shown, keep: number, to = Math.max(deepest, v.depth + 1), share = 1) {
    v.kids = children(v, keep)
    v.open = true
    if (fits(to, share)) {
      deepest = Math.max(deepest, v.depth + 1)
      return true
    }
    bundles.delete(v.path + BUNDLE)
    v.kids = []
    v.open = false
    return false
  }
  const directoriesIn = (t: Tree) => [...t.kids.values()].filter((k) => k.file < 0).length
  // The focus always opens, with as many Directories as leave some room for the level under them.
  const deeper = plan.levels > 1 && [...target.kids.values()].some((k) => k.kids.size > 1)
  let keep = directoriesIn(target)
  while (keep > 1 && !open(top, keep, f + (deeper ? 2 : 1), deeper ? 0.75 : 1)) keep--
  if (!top.open) {
    top.kids = children(top, keep)
    top.open = true
  }
  // Then always the Directory with the most Files that has Directories in it.
  const canOpen = (k: Shown) => !!k.tree && k.file < 0
  const frontier = top.kids.filter(canOpen)
  const small: Shown[] = []
  while (frontier.length) {
    let best = 0
    for (let i = 1; i < frontier.length; i++) if (frontier[i]!.count > frontier[best]!.count) best = i
    const v = frontier.splice(best, 1)[0]!
    if (v.level >= plan.levels) continue
    if (!directoriesIn(v.tree!)) small.push(v)
    else if (open(v, Infinity) || open(v, 6) || open(v, 3)) frontier.push(...v.kids.filter(canOpen))
  }
  // Last the Files, all of a Directory or none, from the top down. Only the focus shows some of too many.
  const opened: Shown[] = []
  for (let level: Shown[] = [top]; level.length; level = level.flatMap((v) => v.kids).filter((v) => v.open)) opened.push(...level)
  for (const v of [...opened, ...small]) {
    const { kids } = v
    const bundle = bundles.get(v.path + BUNDLE)
    if (v.open && (!bundle || bundle.dirs.length)) continue
    const loose = [...v.tree!.kids.values()].filter((t) => t.file >= 0).sort((a, b) => (a.path < b.path ? -1 : 1))
    const to = Math.max(deepest, v.depth + 1)
    const single = kids.filter((k) => k.tree && k.file < 0)
    v.open = true
    v.kids = [...single, ...loose.map((t) => show(t, v.depth + 1))]
    for (const k of v.kids) k.parent = v
    if (fits(to)) {
      deepest = to
      bundles.delete(v.path + BUNDLE)
    } else if (v === top && !single.length) {
      // Nothing but Files, and too many.
      let n = loose.length
      do v.kids = v.kids.slice(0, (n = Math.floor(n * 0.9)))
      while (n > 1 && !fits(to, 0.95))
      const rest = loose.slice(n)
      const path = v.path + BUNDLE
      bundles.set(path, { files: rest.map((t) => t.file), dirs: [], label: `+${rest.length}` })
      v.kids.push({ path, file: -1, count: rest.length, depth: v.depth + 1, level: v.level + 1, kids: [], open: false, need: 0, parent: v })
    } else {
      v.kids = kids
      v.open = kids.length > 0
    }
  }
  need(top, deepest)

  // Around the focus: the way to it, and the largest of what is beside that way.
  let whole = top
  for (let i = f - 1; i >= 0; i--) {
    const v = show(way[i]!, i)
    v.open = true
    v.kids = children(v, 3, way[i + 1]).map((k) => (k.path === whole.path ? whole : k))
    for (const k of v.kids) k.parent = v
    whole = v
  }

  // Angles: what each Node needs, stretched to fill the circle.
  const list: { v: Shown; a0: number; a1: number }[] = []
  const place = (v: Shown, a0: number, a1: number) => {
    list.push({ v, a0, a1 })
    const sum = v.kids.reduce((n, k) => n + k.need, 0)
    let a = a0
    for (const k of v.kids) place(k, a, (a += (k.need / sum) * (a1 - a0)))
  }
  // Around the focus the shares are fixed, so that it does not matter how many Nodes are there.
  const placeWay = (v: Shown, a0: number, a1: number) => {
    if (v === top) return place(v, a0, a1)
    list.push({ v, a0, a1 })
    const beside = v.kids.filter((k) => !k.open)
    const side = beside.length ? ((AROUND * TAU) / f) / beside.length : 0
    let a = a0
    for (const k of v.kids) {
      const next = k.open ? a + (a1 - a0) - side * beside.length : a + side
      if (k.open) placeWay(k, a, next)
      else list.push({ v: k, a0: a, a1: next })
      a = next
    }
  }
  placeWay(whole, 0, TAU)

  // Directories first, each after its parent, then Files, as in every Layout.
  const dirs = list.filter(({ v }) => v.file < 0)
  const all = [...dirs, ...list.filter(({ v }) => v.file >= 0)]
  const n = all.length
  const index = new Map(all.map(({ v }, i) => [v.path, i]))
  const layout: PlanLayout = {
    paths: all.map(({ v }) => v.path),
    directories: dirs.length,
    parents: Int32Array.from(all, ({ v }) => (v.parent ? index.get(v.parent.path)! : 0)),
    files: Int32Array.from(all, ({ v }) => v.file),
    xy: new Float32Array(2 * n),
    spans: new Float32Array(2 * n),
    closed: Int32Array.from(all, ({ v }) => (v.file < 0 && !v.open ? v.count : 0)),
    box: { x0: 0, y0: 0, x1: 0, y1: 0 },
    find: (path) => index.get(path) ?? -1,
    look: {
      radii: new Float32Array(n),
      levels: Int8Array.from(all, ({ v, a0 }) => (a0 >= 0 && (v === top || inFocus(v, top)) ? v.level : -1)),
      counts: Int32Array.from(all, ({ v }) => v.count),
      distance: Float32Array.from(all, ({ v }) => ring(v.depth)),
      rings: Array.from({ length: deepest - f }, (_, i) => ring(f + 1 + i)),
      bundles,
    },
  }
  const { xy, spans, box, look } = layout
  /** From one ring to the next. */
  const between = ring(f + 1) - ring(f)
  all.forEach(({ v, a0, a1 }, i) => {
    spans[2 * i] = a0
    spans[2 * i + 1] = a1
    const d = look.distance[i]!
    const mid = (a0 + a1) / 2
    const x = (xy[2 * i] = d * Math.sin(mid))
    const y = (xy[2 * i + 1] = -d * Math.cos(mid))
    // Directories that are open are larger the higher up they are, and nothing is wider than its wedge.
    const level = look.levels[i]!
    const wanted = v.open ? (level < 0 ? 3 : Math.max(4, 10 - 2.5 * level)) : level < 0 ? 4 : wish(v) * plan.size
    const r = (look.radii[i] = Math.max(1.5, d ? Math.min(wanted, d * Math.sin(Math.min(Math.PI, a1 - a0) / 2) - 1, 0.46 * between) : Math.min(wanted, 0.5 * between)))
    box.x0 = Math.min(box.x0, x - r)
    box.x1 = Math.max(box.x1, x + r)
    box.y0 = Math.min(box.y0, y - r)
    box.y1 = Math.max(box.y1, y + r)
  })
  return layout
}

function inFocus(v: Shown, top: Shown) {
  for (let at: Shown | undefined = v; at; at = at.parent) if (at === top) return true
  return false
}
