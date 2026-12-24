import type { ChangeKind, HistoryChange } from '../history'
import { parentOf } from '../layout'
import type { Circle } from '../layout/motion.ts'

/** How long each kind of Change's effect runs, in ms (ADR 0004). */
export const DURATION: Record<ChangeKind, number> = { added: 225, deleted: 325, modified: 350, moved: 500 }

/** One running effect: a Change of the Commit landed on, shown on a File or Directory. */
export interface Effect {
  kind: ChangeKind
  /** The Node it decorates; for `deleted`, the Path it died at. */
  path: string
  directory: boolean
  start: number
  /** Where a deleted Node died, or where a moved File came from. */
  at?: Circle
}

/** How far through its effect is, from 0 to 1. */
export const progress = (e: Effect, now: number) => Math.min(1, Math.max(0, (now - e.start) / DURATION[e.kind]))

/** Eases 0 to 1, overshooting slightly on the way. */
export const easeOutBack = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2

/** What the layout's move to the Commit did, as `Motion` tells it. */
export interface Places {
  /** Where the Node at `path` started, if it is there after the Commit. */
  origin(path: string): Circle | undefined
  /** Where the Node at `path` ends up, if it is there after the Commit. */
  end(path: string): Circle | undefined
  /** Where the Node at `path` was shown just before, if it was there. */
  last(path: string): Circle | undefined
  /** The Directories the Commit made, and those it emptied. */
  appeared(): string[]
  vanished(): string[]
}

/**
 * The effects of the Commit the Timeline last landed on. Only that Commit's Changes
 * play, however many Commits were skipped to reach it, so a jump never replays history.
 */
export class Effects {
  list: Effect[] = []
  /** The Paths of all that the Commit changed, also of what is too small to have an effect of its own. */
  changed: string[] = []

  /**
   * Starts the effects of `changes`, once the layout has moved to their Commit. A Change to a File that
   * is not `drawn`, as it is too small at this zoom, rings the smallest drawn Directory it is in instead,
   * once per Directory. The Root is not ringed: that would say nothing about where the Change is.
   */
  start(changes: readonly HistoryChange[], places: Places, now: number, drawn: (circle: Circle) => boolean) {
    const list: Effect[] = []
    const [appeared, vanished] = [places.appeared(), places.vanished()]
    /** The Directories that have an effect already. */
    const shown = new Set(appeared)
    const ringAround = (path: string) => {
      let dir = parentOf(path)
      for (let circle = places.end(dir); dir && !(circle && drawn(circle)); circle = places.end(dir)) dir = parentOf(dir)
      if (!dir || shown.has(dir)) return
      shown.add(dir)
      list.push({ kind: 'modified', path: dir, directory: true, start: now })
    }
    for (const { kind, path } of changes) {
      const circle = kind === 'deleted' ? places.last(path) : places.end(path)
      if (!circle) continue
      if (!drawn(circle)) ringAround(path)
      else list.push({ kind, path, directory: false, start: now, at: kind === 'deleted' ? circle : kind === 'moved' ? places.origin(path) : undefined })
    }
    for (const path of appeared) if (drawn(places.end(path)!)) list.push({ kind: 'added', path, directory: true, start: now })
    for (const path of vanished) {
      const at = places.last(path)
      if (at && drawn(at)) list.push({ kind: 'deleted', path, directory: true, start: now, at })
    }
    this.list = list
    this.changed = [...changes.map((c) => c.path), ...appeared, ...vanished]
  }

  clear() {
    this.list = []
  }

  /** The effects still running at `now`; finished ones are dropped. */
  live(now: number): Effect[] {
    if (this.list.some((e) => progress(e, now) === 1)) this.list = this.list.filter((e) => progress(e, now) < 1)
    return this.list
  }
}
