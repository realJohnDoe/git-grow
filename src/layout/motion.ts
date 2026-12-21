import type { HistoryFileEntry } from '../history'
import { layoutAt, type Position } from './index.ts'

/** The tween between two Commits' layouts, at most this long. */
export const TWEEN_MS = 350

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
const ease = (t: number) => t * (2 - t)

/**
 * What is drawn between Commits: every Node tweens from where it is shown now to
 * its place in the new layout. A Move starts at the File's old place and a new
 * Node near its parent. The end state depends only on the last Commit shown.
 */
export class Motion {
  private from = new Map<string, Position>()
  private to = new Map<string, Position>()
  private paths = new Map<number, string>()
  private start = 0
  private duration = 1

  /** Starts the tween to the tree of `files`, `duration` ms from `now`. */
  go(files: HistoryFileEntry[], now: number, duration = TWEEN_MS) {
    const shown = this.at(now)
    const to = layoutAt(files)
    const was = new Map(files.map((f) => [f.path, this.paths.get(f.id) ?? f.path]))
    const from = new Map<string, Position>()
    // Parents sort before their children, so a new Node finds its parent's start.
    for (const path of [...to.keys()].sort()) {
      const start = shown.get(was.get(path) ?? path) ?? from.get(parentOf(path))
      from.set(path, start ?? to.get(path)!)
    }
    this.from = from
    this.to = to
    this.paths = new Map(files.map((f) => [f.id, f.path]))
    this.start = now
    this.duration = Math.max(1, Math.min(duration, TWEEN_MS))
  }

  /** The Position of every living Node at time `now`. */
  at(now: number): Map<string, Position> {
    const k = ease(Math.min(1, Math.max(0, (now - this.start) / this.duration)))
    const out = new Map<string, Position>()
    for (const [path, b] of this.to) {
      const a = this.from.get(path) ?? b
      out.set(path, k === 1 ? b : { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k })
    }
    return out
  }

  /** Where `path` started the current tween, if it is a Node of it. */
  origin(path: string): Position | undefined {
    return this.from.get(path)
  }

  /** True while a tween is still moving. */
  moving(now: number) {
    return now - this.start < this.duration
  }
}
