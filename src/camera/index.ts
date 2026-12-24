/** What of the tree is in view, and the flight to somewhere else. No DOM, no Pixi. */

/** The point of the tree in the middle of the canvas, and units of the tree per CSS px. */
export interface Camera {
  x: number
  y: number
  u: number
}

/** How long a flight takes. */
export const FLY_MS = 900
/** Kept free around what is in view, in CSS px. */
export const MARGIN = 10

/**
 * The Camera that shows all of a circle on a `width` × `height` canvas, above the `low` px at its bottom,
 * at no more than `max` CSS px per unit.
 */
export function frame({ x, y, r }: { x: number; y: number; r: number }, width: number, height: number, low: number, max: number): Camera {
  const scale = Math.min(max, Math.max(1, Math.min(width, height - low) - 2 * MARGIN) / (2 * r))
  return { x, y: y + low / 2 / scale, u: 1 / scale }
}

/**
 * The Camera at `t` of the way, from 0 to 1. The zoom changes by the same factor all the time, or a flight
 * far in would rush at the end; what it goes to or comes from moves in a straight line.
 */
export function between(from: Camera, to: Camera, t: number): Camera {
  const e = t * t * (3 - 2 * t)
  const u = from.u * (to.u / from.u) ** e
  const s = Math.abs(to.u / from.u - 1) > 0.05 ? (u - from.u) / (to.u - from.u) : e
  return { x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s, u }
}

export class Flight {
  /** What was last in view. */
  camera: Camera | undefined
  private from: Camera | undefined
  private start = 0

  /** Flies from what is in view, if anything is, to wherever `at` is given from now on. */
  go(now: number) {
    this.from = this.camera
    this.start = now
  }

  /** The Camera at `now` on the way to `to`, which may move meanwhile. */
  at(to: Camera, now: number): Camera {
    const t = (now - this.start) / FLY_MS
    if (t >= 1) this.from = undefined
    return (this.camera = this.from ? between(this.from, to, Math.max(0, t)) : to)
  }

  get flying() {
    return this.from !== undefined
  }
}
