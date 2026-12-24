import type { HistoryFileEntry } from '../history'
import type { Box, Layout } from './index.ts'

/** The tween between two Commits' layouts, at most this long. */
export const TWEEN_MS = 350

/** The circle of one Node. */
export interface Circle {
  x: number
  y: number
  r: number
}

/** Where the circles of all Nodes of a layout are, indexed as it is. */
export type Circles = Pick<Layout, 'xy' | 'radii'>

const ease = (t: number) => t * (2 - t)
const circleIn = ({ xy, radii }: Circles, i: number): Circle | undefined => (i < 0 ? undefined : { x: xy[2 * i]!, y: xy[2 * i + 1]!, r: radii[i]! })
/** The Directories of `a` that are not Directories in `b`. */
const directoriesOnlyIn = (a: Layout, b: Layout) =>
  a.paths.slice(0, a.directories).filter((path) => {
    const i = b.find(path)
    return i < 0 || i >= b.directories
  })
const tween = (out: Float32Array, from: Float32Array, to: Float32Array, k: number) => {
  for (let i = 0; i < to.length; i++) out[i] = from[i]! + (to[i]! - from[i]!) * k
}

/**
 * What is drawn between Commits: the circle of every Node tweens from where it is shown now to
 * its place in the new layout. A Move starts at the File's old place and a new
 * Node at its parent's start. The end state depends only on the last Commit shown.
 */
export class Motion {
  /** Where the tween ends: the layout of the last Commit shown, whose indices `at` uses. */
  layout: Layout
  /** The layout before that, and where its Nodes were shown when the tween started. */
  private before: { layout: Layout; circles: Circles }
  private from: Circles
  private fromBox: Box
  private shown: Circles
  private start = 0
  private duration = 1

  constructor(private readonly layoutAt: (files: readonly HistoryFileEntry[]) => Layout) {
    this.layout = this.from = this.shown = layoutAt([])
    this.fromBox = this.layout.box
    this.before = { layout: this.layout, circles: this.layout }
  }

  /** Starts the tween to the tree of `files`, `duration` ms from `now`. */
  go(files: readonly HistoryFileEntry[], now: number, duration = TWEEN_MS) {
    const before = (this.before = { layout: this.layout, circles: this.at(now) })
    this.fromBox = this.box(now)
    const to = this.layoutAt(files)
    /** The index each File had before, by File id. */
    const was = new Int32Array(1 + Math.max(maxOf(before.layout.files), maxOf(to.files))).fill(-1)
    for (let i = before.layout.directories; i < before.layout.files.length; i++) was[before.layout.files[i]!] = i
    const xy = new Float32Array(to.xy.length)
    // A new Node has its full size from the start; its effect is what makes it grow.
    const radii = to.radii.slice()
    // A parent comes before its children, so a new Node finds its parent's start.
    for (let i = 0; i < to.paths.length; i++) {
      let j = i < to.directories ? -1 : was[to.files[i]!]!
      if (j < 0) j = before.layout.find(to.paths[i]!)
      const start = j < 0 ? xy : before.circles.xy
      if (j >= 0) radii[i] = before.circles.radii[j]!
      else j = to.parents[i]!
      xy[2 * i] = start[2 * j]!
      xy[2 * i + 1] = start[2 * j + 1]!
    }
    this.layout = to
    this.from = { xy, radii }
    this.shown = { xy: new Float32Array(xy.length), radii: new Float32Array(radii.length) }
    this.start = now
    this.duration = Math.max(1, Math.min(duration, TWEEN_MS))
  }

  /**
   * The circle of every living Node at time `now`, by its index in `layout`, as the
   * layout gives them. The arrays are reused: they are valid until the next call.
   */
  at(now: number): Circles {
    const k = this.eased(now)
    if (k === 1) return { xy: this.layout.xy, radii: this.layout.radii }
    tween(this.shown.xy, this.from.xy, this.layout.xy, k)
    tween(this.shown.radii, this.from.radii, this.layout.radii, k)
    return this.shown
  }

  /** The Box around the Root's circle at time `now`, which tweens as the circle does. */
  box(now: number): Box {
    const k = this.eased(now)
    const { fromBox: from } = this
    const to = this.layout.box
    if (k === 1) return to
    const mix = (side: keyof Box) => from[side] + (to[side] - from[side]) * k
    return { x0: mix('x0'), y0: mix('y0'), x1: mix('x1'), y1: mix('y1') }
  }

  /** How far the tween is at time `now`, from 0 to 1. */
  private eased(now: number) {
    return ease(Math.min(1, Math.max(0, (now - this.start) / this.duration)))
  }

  /** The circle `path` started the current tween with, if it is a Node of it. */
  origin(path: string): Circle | undefined {
    return circleIn(this.from, this.layout.find(path))
  }

  /** The circle `path` ends the current tween with, if it is a Node of it. */
  end(path: string): Circle | undefined {
    return circleIn(this.layout, this.layout.find(path))
  }

  /** The circle `path` was shown with just before the current tween, if it was a Node then. */
  last(path: string): Circle | undefined {
    return circleIn(this.before.circles, this.before.layout.find(path))
  }

  /** The Directories that are new in the current tween's layout. */
  appeared(): string[] {
    return directoriesOnlyIn(this.layout, this.before.layout)
  }

  /** The Directories that are gone from it. */
  vanished(): string[] {
    return directoriesOnlyIn(this.before.layout, this.layout)
  }

  /** True while a tween is still moving. */
  moving(now: number) {
    return now - this.start < this.duration
  }
}

const maxOf = (ids: Int32Array) => {
  let max = -1
  for (const id of ids) if (id > max) max = id
  return max
}
