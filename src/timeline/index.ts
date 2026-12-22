/** Playing the whole Timeline takes about this long, at every History File's size. */
export const PLAY_MS = 60_000

/** A stretch of the Timeline in ms, `from` included and `to` not. */
export interface Period {
  from: number
  to: number
}

/** The calendar year, in UTC. */
export const yearPeriod = (year: number): Period => ({ from: Date.UTC(year, 0, 1), to: Date.UTC(year + 1, 0, 1) })

/** The first moment of the quarter `later` quarters after the one holding `time`, in UTC. */
function quarterStart(time: number, later: number): number {
  const date = new Date(time)
  return Date.UTC(date.getUTCFullYear(), (Math.floor(date.getUTCMonth() / 3) + later) * 3, 1)
}

/** The whole quarters, the Timeline's bars, from one time to another, in either order. */
export const quarters = (a: number, b: number): Period => ({ from: quarterStart(Math.min(a, b), 0), to: quarterStart(Math.max(a, b), 1) })

export interface Timeline {
  /** The first Commit's Commit Date, in ms. */
  start: number
  /** The latest Commit Date, in ms: the last Commit's, unless dates run backwards. */
  end: number
  /** The latest Commit not after `time`, or -1 before the first. */
  commitAt(time: number): number
  /** The time of Commit `index` on the Timeline: the latest Commit Date up to it. */
  timeOf(index: number): number
  /** Where Commit `index` sits on the Timeline, from 0 to 1. */
  fractionOf(index: number): number
}

/**
 * The Timeline of Commits with these Commit Dates (ms), oldest Commit first.
 * Committer dates are not strictly increasing, so the lookup runs on their running
 * maximum, which is sorted: a Commit dated before its predecessor never makes the
 * shown Commit jump back.
 */
export function buildTimeline(dates: number[]): Timeline {
  const upTo: number[] = []
  let max = -Infinity
  for (const d of dates) upTo.push((max = Math.max(max, d)))
  const start = dates[0] ?? 0
  const end = upTo[upTo.length - 1] ?? 0
  const span = end - start
  return {
    start,
    end,
    commitAt(time) {
      // The first index whose running maximum is after `time`, minus one.
      let lo = 0
      let hi = upTo.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (upTo[mid]! <= time) lo = mid + 1
        else hi = mid
      }
      return lo - 1
    },
    timeOf: (index) => upTo[index] ?? start,
    fractionOf: (index) => (span > 0 ? Math.min(1, Math.max(0, ((upTo[index] ?? start) - start) / span)) : 0),
  }
}

/** The time `ms` of wall clock after `time` when playing, capped at the end. */
export function advance(timeline: Timeline, time: number, ms: number): number {
  return Math.min(timeline.end, time + (ms * (timeline.end - timeline.start)) / PLAY_MS)
}
