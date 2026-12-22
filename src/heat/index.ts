import type { Contribution, History } from '../history'

/** Heat halves every this long (ADR 0004). */
export const HALF_LIFE_MS = 90 * 86_400_000
/** The Heat at which the colour saturates: eight Contributions made just now. */
export const SATURATION = 8

/** The colour of a File nothing counted has touched. */
export const NONE_COLOR = 0x27303b
const GROUND = 0x0c0f13
const WHITE = 0xffffff

function mix(a: number, b: number, f: number) {
  let out = 0
  for (const shift of [16, 8, 0]) {
    const ca = (a >> shift) & 255
    const cb = (b >> shift) & 255
    out |= Math.round(ca + (cb - ca) * f) << shift
  }
  return out
}

/** The shades of a person's colour, older to recent, evenly spaced along log(1 + Heat). */
export const shades = (hue: number): number[] => [mix(GROUND, hue, 0.55), mix(GROUND, hue, 0.78), hue, mix(hue, WHITE, 0.6)]

/** The shades of each hue asked for, as every File's colour is worked out on every step. */
const stopsOf = new Map<number, number[]>()

/** The colour of a File with this Heat in this person's colour. It is never darker than the first shade. */
export function heatColor(hue: number, heat: number): number {
  let stops = stopsOf.get(hue)
  if (!stops) stopsOf.set(hue, (stops = shades(hue)))
  const x = Math.min(1, Math.log1p(heat) / Math.log1p(SATURATION)) * (stops.length - 1)
  const i = Math.min(stops.length - 2, Math.floor(x))
  return mix(stops[i]!, stops[i + 1]!, x - i)
}

/** The weight of a bump made at `time`, relative to one made at the first Commit. */
function weigher(history: History) {
  const t0 = history.commits[0]?.date.getTime() ?? 0
  return (time: number) => 2 ** ((time - t0) / HALF_LIFE_MS)
}

/** How many of the sorted `times` are at or before `t`. */
function countUpTo(times: number[], t: number) {
  let lo = 0
  let hi = times.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (times[mid]! <= t) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** The bump times of one File or Author, sorted, with running sums of their weights. */
interface Bumps {
  times: number[]
  /** sums[k] is the weight of the first k times. */
  sums: number[]
}

export interface Heat {
  /** The Heat of an Author at time `t` (ms): one bump per Commit by them up to then. */
  author(email: string, t: number): number
}

/**
 * Heat is computed from the bumps up to `t` each time it is asked, never decayed frame by
 * frame, so jumping backward gives the same colours as playing forward. Each bump adds
 * 2^(-(t - tᵢ)/T½), which is 2^(-(t - t0)/T½) * 2^((tᵢ - t0)/T½): the sum over the bumps up to
 * `t` is a binary search into the sorted times and one multiplication.
 */
export function buildHeat(history: History): Heat {
  const weight = weigher(history)
  const times = new Map<string, number[]>()
  for (const commit of history.commits) {
    const list = times.get(commit.email)
    if (list) list.push(commit.date.getTime())
    else times.set(commit.email, [commit.date.getTime()])
  }
  const authors = new Map(
    [...times].map(([email, list]): [string, Bumps] => {
      const sums = [0]
      for (const time of list.sort((a, b) => a - b)) sums.push(sums[sums.length - 1]! + weight(time))
      return [email, { times: list, sums }]
    }),
  )
  return {
    author(email, t) {
      const bumps = authors.get(email)
      return bumps ? bumps.sums[countUpTo(bumps.times, t)]! / weight(t) : 0
    },
  }
}

/** A File's counted Heat, and the Author with the largest share of it. */
export interface FileHeat {
  heat: number
  email: string
}

/**
 * The Heat of each File from the Contributions `work` visits, oldest first: one bump per
 * Contribution and File. Returns nothing for a File none of them has touched by time `t`.
 *
 * All bumps decay at the same rate, so the Author with the largest share only changes with a new
 * Contribution. Who leads after each one is worked out here, and asking is one binary search.
 */
export function buildFileHeat(
  history: History,
  work: (visit: (contribution: Contribution, file: number) => void) => void,
): (file: number, t: number) => FileHeat | undefined {
  const weight = weigher(history)
  /** `leaders[k]` leads after the first k + 1 bumps. */
  const files = new Map<number, Bumps & { leaders: string[] }>()
  const shares = new Map<number, Map<string, number>>()
  work(({ date, email }, id) => {
    let file = files.get(id)
    let by = shares.get(id)
    if (!file || !by) {
      files.set(id, (file = { times: [], sums: [0], leaders: [] }))
      shares.set(id, (by = new Map()))
    }
    const time = date.getTime()
    const bump = weight(time)
    const share = (by.get(email) ?? 0) + bump
    by.set(email, share)
    const leader = file.leaders[file.leaders.length - 1]
    file.times.push(time)
    file.sums.push(file.sums[file.sums.length - 1]! + bump)
    file.leaders.push(leader === undefined || share > by.get(leader)! ? email : leader)
  })
  return (id, t) => {
    const file = files.get(id)
    const n = file ? countUpTo(file.times, t) : 0
    return n ? { heat: file!.sums[n]! / weight(t), email: file!.leaders[n - 1]! } : undefined
  }
}
