import type { HistoryFileEntry } from '../history'
import { layoutAt, type Layout, type Position } from './index.ts'

/** The tween between two Commits' layouts, at most this long. */
export const TWEEN_MS = 350

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const ease = (t: number) => t * (2 - t)

/**
 * What is drawn between Commits: every Node tweens from where it is shown now to
 * its place in the new layout. A Move starts at the File's old place and a new
 * Node at its parent's start. The end state depends only on the last Commit shown.
 */
export class Motion {
  /** Where the tween ends: the layout of the last Commit shown, whose indices `at` uses. */
  layout: Layout = { paths: [], directories: 0, xy: new Float32Array(), spans: new Float32Array() }
  private from = new Float32Array()
  private shown = new Float32Array()
  /** The index of each Path in `layout`. */
  private index = new Map<string, number>()
  private paths = new Map<number, string>()
  private start = 0
  private duration = 1

  /** Starts the tween to the tree of `files`, `duration` ms from `now`. */
  go(files: HistoryFileEntry[], now: number, duration = TWEEN_MS) {
    const shown = this.at(now)
    const to = layoutAt(files)
    const index = new Map(to.paths.map((p, i) => [p, i]))
    const was = new Map(files.map((f) => [f.path, this.paths.get(f.id) ?? f.path]))
    const from = new Float32Array(to.xy.length)
    // A parent comes before its children, so a new Node finds its parent's start.
    to.paths.forEach((path, i) => {
      const before = this.index.get(was.get(path) ?? path)
      const parent = before === undefined && path ? index.get(parentOf(path)) : undefined
      const [xy, j] = before !== undefined ? [shown, before] : parent !== undefined ? [from, parent] : [to.xy, i]
      from[2 * i] = xy[2 * j]!
      from[2 * i + 1] = xy[2 * j + 1]!
    })
    this.layout = to
    this.index = index
    this.from = from
    this.shown = new Float32Array(from.length)
    this.paths = new Map(files.map((f) => [f.id, f.path]))
    this.start = now
    this.duration = Math.max(1, Math.min(duration, TWEEN_MS))
  }

  /**
   * The Position of every living Node at time `now`, by its index in `layout`, as
   * `layoutAt` gives them. The array is reused: it is valid until the next call.
   */
  at(now: number): Float32Array {
    const k = ease(Math.min(1, Math.max(0, (now - this.start) / this.duration)))
    const { from, shown } = this
    const to = this.layout.xy
    if (k === 1) return to
    for (let i = 0; i < to.length; i++) shown[i] = from[i]! + (to[i]! - from[i]!) * k
    return shown
  }

  /** Where `path` started the current tween, if it is a Node of it. */
  origin(path: string): Position | undefined {
    const i = this.index.get(path)
    return i === undefined ? undefined : { x: this.from[2 * i]!, y: this.from[2 * i + 1]! }
  }

  /** True while a tween is still moving. */
  moving(now: number) {
    return now - this.start < this.duration
  }
}
