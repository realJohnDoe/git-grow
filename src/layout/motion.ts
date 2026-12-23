import type { HistoryFileEntry } from '../history'
import type { Box, Layout, Position, Rule } from './index.ts'

/** The tween between two Commits' layouts, at most this long. */
export const TWEEN_MS = 350

const ease = (t: number) => t * (2 - t)
const positionIn = (xy: Float32Array, i: number): Position | undefined => (i < 0 ? undefined : { x: xy[2 * i]!, y: xy[2 * i + 1]! })
/** The Directories of `a` that are not Directories in `b`. */
const directoriesOnlyIn = (a: Layout, b: Layout) =>
  a.paths.slice(0, a.directories).filter((path) => {
    const i = b.find(path)
    return i < 0 || i >= b.directories
  })

/**
 * What is drawn between Commits: every Node tweens from where it is shown now to
 * its place in the new layout. A Move starts at the File's old place and a new
 * Node at its parent's start. The end state depends only on the last Commit shown.
 */
export class Motion {
  /** Where the tween ends: the layout of the last Commit shown, whose indices `at` uses. */
  layout: Layout
  /** The layout before that, and where its Nodes were shown when the tween started. */
  private before: { layout: Layout; xy: Float32Array }
  private from: Float32Array
  private fromBox: Box
  private shown = new Float32Array()
  private start = 0
  private duration = 1

  constructor(private readonly layoutAt: (files: readonly HistoryFileEntry[], rule?: Rule) => Layout) {
    this.layout = layoutAt([])
    this.from = this.layout.xy
    this.fromBox = this.layout.box
    this.before = { layout: this.layout, xy: this.from }
  }

  /** Starts the tween to the tree of `files`, `duration` ms from `now`. */
  go(files: readonly HistoryFileEntry[], now: number, duration = TWEEN_MS, rule?: Rule) {
    const before = (this.before = { layout: this.layout, xy: this.at(now) })
    this.fromBox = this.box(now)
    const to = this.layoutAt(files, rule)
    /** The index each File had before, by File id. */
    const was = new Int32Array(1 + Math.max(maxOf(before.layout.files), maxOf(to.files))).fill(-1)
    for (let i = before.layout.directories; i < before.layout.files.length; i++) was[before.layout.files[i]!] = i
    const from = new Float32Array(to.xy.length)
    // A parent comes before its children, so a new Node finds its parent's start.
    for (let i = 0; i < to.paths.length; i++) {
      let j = i < to.directories ? -1 : was[to.files[i]!]!
      if (j < 0) j = before.layout.find(to.paths[i]!)
      const xy = j < 0 ? from : before.xy
      if (j < 0) j = to.parents[i]!
      from[2 * i] = xy[2 * j]!
      from[2 * i + 1] = xy[2 * j + 1]!
    }
    this.layout = to
    this.from = from
    this.shown = new Float32Array(from.length)
    this.start = now
    this.duration = Math.max(1, duration)
  }

  /**
   * The Position of every living Node at time `now`, by its index in `layout`, as the
   * layout gives them. The array is reused: it is valid until the next call.
   */
  at(now: number): Float32Array {
    const k = this.eased(now)
    const { from, shown } = this
    const to = this.layout.xy
    if (k === 1) return to
    for (let i = 0; i < to.length; i++) shown[i] = from[i]! + (to[i]! - from[i]!) * k
    return shown
  }

  /**
   * A Box around every living Node at time `now`, which tweens as the Nodes do. The smallest Box
   * around them would jump whenever the outermost Node is deleted.
   */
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

  /** Where `path` started the current tween, if it is a Node of it. */
  origin(path: string): Position | undefined {
    return positionIn(this.from, this.layout.find(path))
  }

  /** Where `path` was shown just before the current tween, if it was a Node then. */
  last(path: string): Position | undefined {
    return positionIn(this.before.xy, this.before.layout.find(path))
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
