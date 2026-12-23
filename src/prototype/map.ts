/**
 * PROTOTYPE for issue #118: layouts to zoom into like a map. Where a Node is depends on the Files alone.
 * Every Node knows how much room it has; what is drawn follows from that room on the screen.
 */
import { packEnclose, packSiblings } from 'd3-hierarchy'
import type { HistoryFileEntry } from '../history'
import { RING, type Layout } from '../layout'
import type { Variant } from './state.svelte.ts'

/** What the drawing needs besides the Layout, in the layout's units. */
export interface Room {
  kind: Variant
  /** The diameter of the room each Node has, never more than its Directory's. */
  room: Float32Array
  /** The room of the largest child of each Directory: once that is large enough, the Directory is open. */
  child: Float32Array
  /** The middle of each Directory's circle, relative to its Node. */
  offset: Float32Array
  counts: Int32Array
}
export type MapLayout = Layout & Room
export const roomOf = (layout: Layout | undefined) => (layout && 'room' in layout ? (layout as MapLayout) : undefined)

/** On the screen, in CSS px: a Node starts to show when it has this much room, and is all there at 1.6 times that. */
export const SHOW = 4.5
export const ramp = (px: number) => {
  const t = Math.min(1, Math.max(0, (px / SHOW - 1) / 0.6))
  return t * t * (3 - 2 * t)
}

const LEAF = 5
const HUB = 6
/** Kept free towards the parent, for the branch, in radians. */
const GATE = 0.5

interface Tree {
  path: string
  file: number
  count: number
  kids: Map<string, Tree>
  /** Its circle, and where that is: in Tree seen from the parent's Node, in Circles from the parent's middle. */
  r: number
  x: number
  y: number
  /** Tree: the middle of its circle seen from its own Node, and how far it is turned against its parent. */
  cx: number
  cy: number
  turn: number
}

function treeOf(files: readonly HistoryFileEntry[]): Tree {
  const make = (path: string, file: number): Tree => ({ path, file, count: 0, kids: new Map(), r: LEAF, x: 0, y: 0, cx: 0, cy: 0, turn: 0 })
  const root = make('', -1)
  for (const { id, path } of files) {
    let at = root
    at.count++
    for (let i = 0; i <= path.length; ) {
      let end = path.indexOf('/', i)
      if (end < 0) end = path.length
      const name = path.slice(i, end)
      let next = at.kids.get(name)
      if (!next) at.kids.set(name, (next = make(path.slice(0, end), end === path.length ? id : -1)))
      next.count++
      at = next
      i = end + 1
    }
  }
  return root
}

const byPath = (a: Tree, b: Tree) => Number(a.file >= 0) - Number(b.file >= 0) || (a.path < b.path ? -1 : 1)

/** Circles in circles. By Path and not by size, so that a growing Directory does not swap places. */
function pack(t: Tree) {
  if (t.file >= 0) return
  const kids = [...t.kids.values()].sort(byPath)
  for (const k of kids) pack(k)
  const circles = packSiblings(kids.map((k) => ({ r: k.file >= 0 ? k.r + 1 : k.r * 1.04 + 1.5, x: 0, y: 0 })))
  circles.forEach((c, i) => Object.assign(kids[i]!, { x: c.x, y: c.y }))
  t.r = (circles.length ? packEnclose(circles).r : LEAF) + 2
}

/** The large Directories around the Node of theirs, and one bunch of its Files and small Directories. */
function grow(t: Tree, root = false) {
  if (t.file >= 0) return
  const kids = [...t.kids.values()].sort(byPath)
  for (const k of kids) grow(k)
  const dirs = kids.filter((k) => k.file < 0).sort((a, b) => b.count - a.count || (a.path < b.path ? -1 : 1))
  const large = new Set(dirs.filter((k, i) => i < 12 && k.r > 0.2 * dirs[0]!.r))
  const bunch = kids.filter((k) => !large.has(k))
  const bunched = packSiblings(bunch.map((k) => ({ r: k.r * 1.04 + 1, x: 0, y: 0 })))
  const items: { r: number; tree?: Tree }[] = kids.filter((k) => large.has(k)).map((tree) => ({ r: tree.r * 1.03 + 1, tree }))
  if (bunch.length) items.push({ r: packEnclose(bunched).r })

  // As close to the Node as they can be, side by side.
  const gate = root ? 0 : GATE
  const away = (r: number, ring: number) => Math.max(r * 1.1 + HUB, ring)
  const angle = (r: number, ring: number) => 2 * Math.asin(r / away(r, ring))
  const sum = (ring: number) => items.reduce((n, { r }) => n + angle(r, ring), 0)
  const circle = 2 * Math.PI - gate
  let [lo, hi] = [0, 0]
  if (sum(0) > circle) {
    hi = items.reduce((n, { r }) => n + r, HUB)
    for (let i = 0; i < 20; i++) {
      const mid = (lo + hi) / 2
      if (sum(mid) > circle) lo = mid
      else hi = mid
    }
  }
  const spare = (circle - sum(hi)) / Math.max(1, items.length)
  const circles = [{ x: 0, y: 0, r: HUB }]
  let a = gate / 2
  for (const { r, tree } of items) {
    const wide = angle(r, hi) + spare
    const mid = a + wide / 2
    a += wide
    const [x, y] = [away(r, hi) * Math.cos(mid), away(r, hi) * Math.sin(mid)]
    circles.push({ x, y, r })
    if (tree) Object.assign(tree, { x, y, turn: mid + Math.PI })
    else bunched.forEach((c, i) => Object.assign(bunch[i]!, { x: x + c.x, y: y + c.y, turn: mid + Math.PI }))
  }
  const around = packEnclose(circles)
  t.r = around.r
  t.cx = around.x
  t.cy = around.y
}

/** The layout of the Tree or the Circles. */
export function mapLayout(files: readonly HistoryFileEntry[], kind: 'tree' | 'circles'): MapLayout {
  const root = treeOf(files)
  if (kind === 'tree') grow(root, true)
  else pack(root)
  const list: { t: Tree; parent: Tree; x: number; y: number; cx: number; cy: number }[] = []
  const place = (t: Tree, parent: Tree, x: number, y: number, turn: number) => {
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)]
    list.push({ t, parent, x, y, cx: t.cx * cos - t.cy * sin, cy: t.cx * sin + t.cy * cos })
    for (const k of t.kids.values()) {
      // The place given to a child is that of its circle; its Node is off the middle of that.
      const at = turn + k.turn
      const [mx, my] = [x + k.x * cos - k.y * sin, y + k.x * sin + k.y * cos]
      place(k, t, mx - (k.cx * Math.cos(at) - k.cy * Math.sin(at)), my - (k.cx * Math.sin(at) + k.cy * Math.cos(at)), at)
    }
  }
  // Upwards, as today: the Root's first Directory starts at the top.
  place(root, root, 0, 0, -Math.PI / 2)
  const dirs = list.filter(({ t }) => t.file < 0)
  const all = [...dirs, ...list.filter(({ t }) => t.file >= 0)]
  const n = all.length
  const index = new Map(all.map(({ t }, i) => [t.path, i]))
  const xy = new Float32Array(2 * n)
  const offset = new Float32Array(2 * n)
  const parents = new Int32Array(n)
  const room = new Float32Array(n)
  const child = new Float32Array(n)
  all.forEach(({ t, parent, x, y, cx, cy }, i) => {
    xy.set([x, y], 2 * i)
    offset.set([cx, cy], 2 * i)
    const p = (parents[i] = index.get(parent.path)!)
    room[i] = 2 * t.r
    if (i) child[p] = Math.max(child[p]!, 2 * t.r)
  })
  const [cx, cy] = [offset[0]!, offset[1]!]
  return {
    paths: all.map(({ t }) => t.path),
    directories: dirs.length,
    parents,
    files: Int32Array.from(all, ({ t }) => t.file),
    xy,
    spans: new Float32Array(2 * n),
    box: { x0: cx - root.r, y0: cy - root.r, x1: cx + root.r, y1: cy + root.r },
    find: (path) => index.get(path) ?? -1,
    kind, room, child, offset,
    counts: Int32Array.from(all, ({ t }) => t.count),
  }
}

/** Says of the layout of today how much room every Node has: its part of the ring. */
export function withRoom(layout: Layout): MapLayout {
  const { paths, parents, spans, xy, files, directories } = layout
  const n = paths.length
  const room = new Float32Array(n)
  const child = new Float32Array(n)
  const counts = new Int32Array(n)
  room[0] = 1e6
  for (let i = 1; i < n; i++) {
    const p = parents[i]!
    const d = Math.hypot(xy[2 * i]!, xy[2 * i + 1]!)
    room[i] = Math.min(room[p]!, i < directories ? 1e6 : RING, 2 * d * Math.sin(Math.min(Math.PI, spans[2 * i + 1]! - spans[2 * i]!) / 2))
    child[p] = Math.max(child[p]!, Math.min(room[i]!, RING))
  }
  for (let i = n - 1; i > 0; i--) {
    if (files[i]! >= 0) counts[i] = 1
    counts[parents[i]!]! += counts[i]!
  }
  return { ...layout, kind: 'rings', room, child, offset: new Float32Array(2 * n), counts }
}
