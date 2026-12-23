/** Where a Directory's name can go while the tree is zoomed or moved. */
import type { Box, Layout, Position } from '../layout'

/** The radius of a File's Node, in the drawing's units. */
export const NODE_RADIUS = 5

/** How the tree is on screen: the Root's place, and the scale of the layout's Positions around it. */
export interface Placed {
  root: Position
  scale: number
  xy: Float32Array
}

/** A point on screen where a Directory is in view: at a Node of it, or at where the edge to one leaves the view. */
export interface Spot extends Position {
  node: boolean
}

/** How many of a Directory's Files are looked at, spread evenly over the part of its wedge that is in view. */
const SAMPLES = 64
const TURN = 2 * Math.PI

/** The index of each File of `layout` by its place around the Root, as every File has the same share of the circle. */
let around: { layout: Layout; files: Int32Array } | undefined

function filesAround(layout: Layout) {
  if (around?.layout === layout) return around.files
  const files = new Int32Array(layout.paths.length - layout.directories)
  for (let i = layout.directories; i < layout.paths.length; i++) files[Math.round((layout.spans[2 * i]! / TURN) * files.length)] = i
  around = { layout, files }
  return files
}

/** How far along the line from `a` to `b` its last point within `view` is, from 0 to 1, or -1 if it has none. */
function lastWithin(a: Position, b: Position, view: Box) {
  let [from, to] = [0, 1]
  const clip = (start: number, d: number, min: number, max: number) => {
    if (d === 0) return start >= min && start <= max
    const [t0, t1] = [(min - start) / d, (max - start) / d]
    from = Math.max(from, Math.min(t0, t1))
    to = Math.min(to, Math.max(t0, t1))
    return from <= to
  }
  return clip(a.x, b.x - a.x, view.x0, view.x1) && clip(a.y, b.y - a.y, view.y0, view.y1) ? to : -1
}

/** The angles from `root` that `view` covers, clockwise from straight up. */
function anglesOf(view: Box, root: Position): [number, number] {
  if (root.x >= view.x0 && root.x <= view.x1 && root.y >= view.y0 && root.y <= view.y1) return [0, TURN]
  const angle = (x: number, y: number) => Math.atan2(x - root.x, root.y - y)
  const middle = angle((view.x0 + view.x1) / 2, (view.y0 + view.y1) / 2)
  const corners = [view.x0, view.x1].flatMap((x) => [view.y0, view.y1].map((y) => angle(x, y) - middle))
  // From outside, a rectangle covers less than half the circle, so no corner is further than that from its middle.
  const off = corners.map((d) => d - TURN * Math.round(d / TURN))
  return [middle + Math.min(...off), middle + Math.max(...off)]
}

/**
 * Where the Directory with index `id` is in `view`, the best for its name first; none if
 * no part of it is. Each is the last point in view on the way from the Directory to one of its Files. The
 * best is in the middle of those, so a Directory wholly in view has its name in the middle of its wedge.
 */
export function spotsOf(layout: Layout, id: number, { root, scale, xy }: Placed, view: Box): Spot[] {
  const files = filesAround(layout)
  const slot = files.length / TURN
  const [first, end] = [Math.round(layout.spans[2 * id]! * slot), Math.round(layout.spans[2 * id + 1]! * slot)]
  // Zoomed in, much of a Node can be in view while its middle is not.
  const grow = (NODE_RADIUS * scale) / 2
  const grown = { x0: view.x0 - grow, y0: view.y0 - grow, x1: view.x1 + grow, y1: view.y1 + grow }
  const [a0, a1] = anglesOf(grown, root)
  // The Files of the Directory that are in the view's direction. A view that crosses "straight up" can
  // have some at both ends of the circle: the end with more of them counts.
  let [from, to] = [0, 0]
  for (const turn of [-files.length, 0, files.length]) {
    const [lo, hi] = [Math.max(first, Math.floor(a0 * slot) + turn), Math.min(end, Math.ceil(a1 * slot) + turn)]
    if (hi - lo > to - from) [from, to] = [lo, hi]
  }
  const at = (i: number): Position => ({ x: root.x + scale * xy[2 * i]!, y: root.y + scale * xy[2 * i + 1]! })
  /** The last point in view of Node `i`, or of the edge to it from its Directory. */
  const lastOf = (i: number): Spot | undefined => {
    const b = at(i)
    if (b.x >= grown.x0 && b.x <= grown.x1 && b.y >= grown.y0 && b.y <= grown.y1)
      return { x: Math.min(view.x1, Math.max(view.x0, b.x)), y: Math.min(view.y1, Math.max(view.y0, b.y)), node: true }
    if (i === id) return
    const a = at(layout.parents[i]!)
    const t = lastWithin(a, b, view)
    return t < 0 ? undefined : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, node: false }
  }
  const spots: Spot[] = []
  const count = Math.min(SAMPLES, to - from)
  for (let s = 0; s < count; s++) {
    let node = files[from + Math.floor(((s + 0.5) * (to - from)) / count)]!
    let spot = lastOf(node)
    while (!spot && node !== id) spot = lastOf((node = layout.parents[node]!))
    if (spot) spots.push(spot)
  }
  const middle = (spots.length - 1) / 2
  return spots.map((spot, i) => ({ spot, off: Math.abs(i - middle) })).sort((a, b) => a.off - b.off).map(({ spot }) => spot)
}
