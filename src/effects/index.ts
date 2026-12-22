import type { ChangeKind, HistoryChange } from '../history'
import type { Position } from '../layout'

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
  at?: Position
}

/** How far through its effect is, from 0 to 1. */
export const progress = (e: Effect, now: number) => Math.min(1, Math.max(0, (now - e.start) / DURATION[e.kind]))

/** Eases 0 to 1, overshooting slightly on the way. */
export const easeOutBack = (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2

/** What the layout's move to the Commit did, as `Motion` tells it. */
export interface Places {
  /** Where the Node at `path` started, if it is there after the Commit. */
  origin(path: string): Position | undefined
  /** Where the Node at `path` was shown just before, if it was there. */
  last(path: string): Position | undefined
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

  /** Starts the effects of `changes`, once the layout has moved to their Commit. */
  start(changes: readonly HistoryChange[], places: Places, now: number) {
    const list: Effect[] = []
    for (const { kind, path } of changes) {
      if (kind === 'deleted') {
        const at = places.last(path)
        if (at) list.push({ kind, path, directory: false, start: now, at })
      } else list.push({ kind, path, directory: false, start: now, at: kind === 'moved' ? places.origin(path) : undefined })
    }
    for (const path of places.appeared()) list.push({ kind: 'added', path, directory: true, start: now })
    for (const path of places.vanished()) {
      const at = places.last(path)
      if (at) list.push({ kind: 'deleted', path, directory: true, start: now, at })
    }
    this.list = list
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
