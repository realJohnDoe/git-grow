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

/** Where Nodes sit and where a moved File started, as `Motion` tells it. */
export interface Places {
  origin(path: string): Position | undefined
}

/**
 * The effects of the Commit the Timeline last landed on. Only that Commit's Changes
 * play, however many Commits were skipped to reach it, so a jump never replays history.
 */
export class Effects {
  list: Effect[] = []

  /**
   * Starts the effects of `changes`. `before` is where Nodes were shown just before the
   * layout moved to this Commit, `places` the layout after, and `dirsBefore`/`dirsAfter`
   * the Directories that exist before and after the Commit.
   */
  start(
    changes: readonly HistoryChange[],
    dirsBefore: string[],
    dirsAfter: string[],
    before: Map<string, Position>,
    places: Places,
    now: number,
  ) {
    const list: Effect[] = []
    for (const { kind, path } of changes) {
      if (kind === 'deleted') {
        const at = before.get(path)
        if (at) list.push({ kind, path, directory: false, start: now, at })
      } else list.push({ kind, path, directory: false, start: now, at: kind === 'moved' ? places.origin(path) : undefined })
    }
    const was = new Set(dirsBefore)
    const is = new Set(dirsAfter)
    for (const path of dirsAfter) if (!was.has(path)) list.push({ kind: 'added', path, directory: true, start: now })
    for (const path of dirsBefore) {
      const at = before.get(path)
      if (!is.has(path) && at) list.push({ kind: 'deleted', path, directory: true, start: now, at })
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
