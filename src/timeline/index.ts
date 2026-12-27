/** Playing the whole Timeline takes at most about this long, at every History File's size. */
export const PLAY_MS = 60_000
/** A gap between two Commits takes at most this long to play. */
export const MAX_GAP_MS = 2000
/** The first load plays this last stretch of the Timeline, */
export const INTRO_SPAN_MS = 90 * 86_400_000
/** in about this long. */
export const INTRO_MS = 8000

/** A stretch of the Timeline in ms, `from` included and `to` not. */
export interface Period {
  from: number
  to: number
}

/** A Timeline shorter than this has a bar per month instead of per quarter. */
const MONTHLY_MS = 3 * 365.25 * 86_400_000

/** How many months a bar of the Timeline covers. */
export const barMonths = (timeline: Pick<Timeline, 'start' | 'end'>): number => (timeline.end - timeline.start < MONTHLY_MS ? 1 : 3)

/** The number of the bar that holds `time`, in UTC, for bars of `months` months. */
export function barOf(time: number, months: number): number {
  const date = new Date(time)
  return Math.floor(((date.getUTCFullYear() - 1970) * 12 + date.getUTCMonth()) / months)
}

/** The first moment of a bar. */
export const barStart = (bar: number, months: number): number => Date.UTC(1970, bar * months, 1)

/** The last millisecond of the first bar to end after `time` (`step` 1), or of the last to end before it (-1). */
export const barEnd = (time: number, months: number, step: 1 | -1): number => barStart(barOf(step > 0 ? time + 1 : time, months) + (step > 0 ? 1 : 0), months) - 1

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

/**
 * What the first load plays: from where, and at what speed, in ms of the Timeline per ms of wall clock. A
 * younger repository plays all of its history; one whose Timeline has no length plays nothing.
 */
export function lastStretch({ start, end }: Pick<Timeline, 'start' | 'end'>): { from: number; speed: number } | undefined {
  const from = Math.max(start, end - INTRO_SPAN_MS)
  return from < end ? { from, speed: (end - from) / INTRO_MS } : undefined
}

/**
 * The time `ms` of wall clock after `time` when playing, capped at the end. Unless given, the speed is the one
 * that plays the whole Timeline in PLAY_MS. It is faster across a gap that would take longer than MAX_GAP_MS.
 */
export function advance(timeline: Timeline, time: number, ms: number, speed = (timeline.end - timeline.start) / PLAY_MS): number {
  // One call can cross many gaps, so `ms` is spent gap by gap.
  while (time < timeline.end && ms > 0) {
    const index = timeline.commitAt(time)
    const next = timeline.timeOf(index + 1)
    const rate = Math.max(speed, (next - timeline.timeOf(index)) / MAX_GAP_MS)
    const needed = (next - time) / rate
    if (needed > ms) return time + ms * rate
    ms -= needed
    time = next
  }
  return Math.min(time, timeline.end)
}
