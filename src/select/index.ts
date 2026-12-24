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
/** How far inside the canvas at least one point stays, in CSS px, when panning and zooming. */
const KEEP = 24

const all = () => true

/** Points bucketed in square cells, so the nearest to a spot is found without scanning them all. */
export class Grid {
  private readonly cells = new Map<string, number[]>()

  /**
   * `points[i]` is the Node with id `i`; only those that are `drawn` can be found. `cell` is the
   * cell size, which is also the largest radius.
   */
  constructor(
    private readonly points: readonly Point[],
    private readonly cell = PICK_RADIUS,
    drawn: (id: number) => boolean = all,
  ) {
    points.forEach((p, id) => {
      if (!drawn(id)) return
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

/** Zooms `view` by `factor`, up to `max`, keeping the world point under `at` fixed. */
function zoomAt(view: View, at: Point, factor: number, max: number) {
  const k = Math.min(max, Math.max(MIN_ZOOM, view.k * factor))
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
      if (d0 > 0) zoomAt(this.view, m0, d1 / d0, this.maxZoom)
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
    zoomAt(this.view, at, Math.exp(-deltaY / 300), this.maxZoom)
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
