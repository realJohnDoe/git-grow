/** Picking by pointer: what a tap hits, and pointer gestures. */

export interface Point {
  x: number
  y: number
}

/** How far from a Node's disc a tap still hits it, in CSS px. */
export const PICK_RADIUS = 24
/** A pointer that moves more than this many CSS px between down and up is not a tap. */
export const TAP_SLOP = 8
export const MIN_ZOOM = 0.2
/** The touch-sized tap area of a name, in CSS px. */
const MIN_TAP = 44
/** How far inside the canvas at least one point stays, in CSS px, when panning and zooming. */
const KEEP = 24

/** A Node on the canvas, in CSS px. */
export interface Spot {
  path: string
  x: number
  y: number
  /** The radius of its disc, if it has one to tap: an open Directory has none. */
  disc?: number
  /** The radius of the circle around what is in it, if it is a Directory. */
  circle?: number
}

/** A name on the canvas. */
export interface Label {
  path: string
  box: { x0: number; y0: number; x1: number; y1: number }
}

/** The Node whose disc is nearest to `at`, if one is within reach. */
export function nodeAt(at: Point, spots: readonly Spot[], reach = PICK_RADIUS): string | undefined {
  let best: string | undefined
  let near = reach
  for (const { path, x, y, disc } of spots) {
    if (disc === undefined) continue
    const d = Math.max(0, Math.hypot(x - at.x, y - at.y) - disc)
    if (d > near) continue
    near = d
    best = path
  }
  return best
}

/** The name at `at`, with each name's box made at least `min` wide and high; the nearest in height if several. */
function nameAt(at: Point, names: readonly Label[], min: number): string | undefined {
  let best: string | undefined
  let near = Infinity
  for (const { path, box } of names) {
    const [mx, my] = [Math.max(0, (min - (box.x1 - box.x0)) / 2), Math.max(0, (min - (box.y1 - box.y0)) / 2)]
    if (at.x < box.x0 - mx || at.x > box.x1 + mx || at.y < box.y0 - my || at.y > box.y1 + my) continue
    const d = Math.abs(at.y - (box.y0 + box.y1) / 2)
    if (d >= near) continue
    near = d
    best = path
  }
  return best
}

/** The Directory with the smallest circle around `at`. */
function circleAt(at: Point, spots: readonly Spot[]): string | undefined {
  let best: Spot | undefined
  for (const spot of spots) {
    const { x, y, circle } = spot
    if (circle === undefined || Math.hypot(x - at.x, y - at.y) > circle) continue
    if (!best || circle < best.circle!) best = spot
  }
  return best?.path
}

/**
 * The Path a tap hits: a name right on it, a Node within reach, a name's tap area, else the smallest
 * circle around the point. A name comes first, as small circles lie under it.
 */
export const targetAt = (at: Point, names: readonly Label[], spots: readonly Spot[]): string | undefined =>
  nameAt(at, names, 0) ?? nodeAt(at, spots) ?? nameAt(at, names, MIN_TAP) ?? circleAt(at, spots)

/** How the drawing is panned and zoomed: a screen point is `world * k + (x, y)`. */
export interface View {
  x: number
  y: number
  k: number
}

/** Zooms `view` by `factor`, up to `max`, keeping the world point under `at` fixed. */
function zoomAt(view: View, at: Point, factor: number, min: number, max: number) {
  const k = Math.min(max, Math.max(min, view.k * factor))
  const f = k / view.k
  view.x = at.x - (at.x - view.x) * f
  view.y = at.y - (at.y - view.y) * f
  view.k = k
}

/**
 * Turns pointer events into pan, pinch zoom and taps, changing `view` in place.
 * Only a pointer that went down and up without moving more than TAP_SLOP, and
 * never alongside another pointer, is a tap.
 */
export class Gestures {
  readonly view: View = { x: 0, y: 0, k: 1 }
  /** The largest zoom. How far a File is away depends on the size of the tree. */
  maxZoom = 20
  /** The smallest zoom, which a flight far in lowers. */
  minZoom = MIN_ZOOM
  private readonly pointers = new Map<number, Point>()
  private candidate: { id: number; at: Point } | undefined

  down(id: number, at: Point) {
    this.pointers.set(id, at)
    this.candidate = this.pointers.size === 1 ? { id, at } : undefined
  }

  /** Returns true when the view changed. */
  move(id: number, at: Point): boolean {
    const was = this.pointers.get(id)
    if (!was) return false
    const c = this.candidate
    if (c && Math.hypot(at.x - c.at.x, at.y - c.at.y) > TAP_SLOP) this.candidate = undefined
    let changed = false
    if (this.pointers.size === 1 && !this.candidate) {
      this.view.x += at.x - was.x
      this.view.y += at.y - was.y
      changed = true
    } else if (this.pointers.size === 2) {
      const other = [...this.pointers].find(([i]) => i !== id)![1]
      const d0 = Math.hypot(was.x - other.x, was.y - other.y)
      const d1 = Math.hypot(at.x - other.x, at.y - other.y)
      const m0 = { x: (was.x + other.x) / 2, y: (was.y + other.y) / 2 }
      const m1 = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 }
      if (d0 > 0) zoomAt(this.view, m0, d1 / d0, this.minZoom, this.maxZoom)
      this.view.x += m1.x - m0.x
      this.view.y += m1.y - m0.y
      changed = true
    }
    this.pointers.set(id, at)
    return changed
  }

  /** Returns where the tap was, if this pointer ending is a tap. */
  up(id: number): Point | undefined {
    const tap = this.candidate?.id === id ? this.candidate.at : undefined
    this.cancel(id)
    return tap
  }

  cancel(id: number) {
    this.pointers.delete(id)
    this.candidate = undefined
  }

  /** Mouse wheel zoom; `deltaY` is the wheel's. */
  wheel(at: Point, deltaY: number) {
    zoomAt(this.view, at, Math.exp(-deltaY / 300), this.minZoom, this.maxZoom)
  }

  /** Back to no pan and no zoom. */
  reset() {
    Object.assign(this.view, { x: 0, y: 0, k: 1 })
  }

  /**
   * Pans as little as it takes for one of `points` to be inside a `width` × `height` canvas.
   * `rest` is where the points are without pan and zoom.
   */
  keep(points: readonly Point[], width: number, height: number, rest: View = { x: 0, y: 0, k: 1 }) {
    const k = this.view.k * rest.k
    const [x, y] = [this.view.x + this.view.k * rest.x, this.view.y + this.view.k * rest.y]
    const [mx, my] = [Math.min(KEEP, width / 2), Math.min(KEEP, height / 2)]
    let [bestX, bestY] = [0, 0]
    let bestD = Infinity
    for (const p of points) {
      const sx = p.x * k + x
      const sy = p.y * k + y
      const dx = Math.max(mx - sx, 0) + Math.min(width - mx - sx, 0)
      const dy = Math.max(my - sy, 0) + Math.min(height - my - sy, 0)
      const d = dx * dx + dy * dy
      if (d >= bestD) continue
      if (d === 0) return
      bestD = d
      bestX = dx
      bestY = dy
    }
    this.view.x += bestX
    this.view.y += bestY
  }

  /** The point of the drawing under a screen point. */
  toWorld(at: Point): Point {
    return { x: (at.x - this.view.x) / this.view.k, y: (at.y - this.view.y) / this.view.k }
  }
}
