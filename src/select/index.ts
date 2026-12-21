/** Picking a Node by pointer: a spatial grid for hit testing and pointer gestures. */

export interface Point {
  x: number
  y: number
}

/** The touch-sized pick radius, in CSS px. */
export const PICK_RADIUS = 24
/** A pointer that moves more than this many CSS px between down and up is not a tap. */
export const TAP_SLOP = 8
const MIN_ZOOM = 0.2
const MAX_ZOOM = 20

/** Points bucketed in square cells, so the nearest to a spot is found without scanning them all. */
export class Grid {
  private readonly cells = new Map<string, number[]>()

  /** `points[i]` is the Node with id `i`; `cell` is the cell size, which is also the largest radius. */
  constructor(
    private readonly points: readonly Point[],
    private readonly cell = PICK_RADIUS,
  ) {
    points.forEach((p, id) => {
      const key = `${Math.floor(p.x / cell)},${Math.floor(p.y / cell)}`
      const bucket = this.cells.get(key)
      if (bucket) bucket.push(id)
      else this.cells.set(key, [id])
    })
  }

  /** The id of the Point nearest to `at` within `radius` (at most the cell size), or -1. */
  nearest(at: Point, radius = this.cell): number {
    const r = Math.min(radius, this.cell)
    const cx = Math.floor(at.x / this.cell)
    const cy = Math.floor(at.y / this.cell)
    let best = -1
    let bestD = r * r
    for (let i = cx - 1; i <= cx + 1; i++) {
      for (let j = cy - 1; j <= cy + 1; j++) {
        for (const id of this.cells.get(`${i},${j}`) ?? []) {
          const p = this.points[id]!
          const d = (p.x - at.x) ** 2 + (p.y - at.y) ** 2
          if (d <= bestD) {
            bestD = d
            best = id
          }
        }
      }
    }
    return best
  }
}

/** How the drawing is panned and zoomed: a screen point is `world * k + (x, y)`. */
export interface View {
  x: number
  y: number
  k: number
}

/** Zooms `view` by `factor`, keeping the world point under `at` fixed. */
function zoomAt(view: View, at: Point, factor: number) {
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.k * factor))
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
      if (d0 > 0) zoomAt(this.view, m0, d1 / d0)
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
    zoomAt(this.view, at, Math.exp(-deltaY / 300))
  }

  /** The point of the drawing under a screen point. */
  toWorld(at: Point): Point {
    return { x: (at.x - this.view.x) / this.view.k, y: (at.y - this.view.y) / this.view.k }
  }
}
