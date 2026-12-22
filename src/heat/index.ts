import type { Contributions, Selection } from '../contributions'
import type { Contribution, History } from '../history'
import { latest } from '../latest.ts'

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

/** The bump times of one File, sorted, with running sums of their weights. */
interface Bumps {
  times: number[]
  /** sums[k] is the weight of the first k times. */
  sums: number[]
}

/** A File's counted Heat, and the Author with the largest share of it. */
export interface FileHeat {
  heat: number
  email: string
}

/** The Heat of a File at time `t`; nothing if no counted Contribution has touched it by then. */
export type HeatAt = (file: number, t: number) => FileHeat | undefined

/** How many Authors have a colour of their own. */
const TOP = 3

/**
 * The emails of the three Authors who lead the most of these Files at time `t`, so whose colours cover
 * most of the tree. Whoever was in `before` keeps their place, and with it their colour; the others
 * fill the free places, most Files first. A place is empty if fewer than three Authors lead a File.
 */
export function topLeaders(heat: HeatAt, files: readonly { id: number }[], t: number, before: readonly (string | undefined)[] = []): (string | undefined)[] {
  const led = new Map<string, number>()
  for (const { id } of files) {
    const email = heat(id, t)?.email
    if (email !== undefined) led.set(email, (led.get(email) ?? 0) + 1)
  }
  const top = [...led].sort(([a, m], [b, n]) => n - m || (a < b ? -1 : 1)).slice(0, TOP).map(([email]) => email)
  const added = top.filter((email) => !before.includes(email))
  return Array.from({ length: TOP }, (_, i) => (before[i] !== undefined && top.includes(before[i]) ? before[i] : added.shift()))
}

/**
 * The Heat of each File from the Contributions `work` visits, oldest first: one bump per
 * Contribution and File.
 *
 * All bumps decay at the same rate, so the Author with the largest share only changes with a new
 * Contribution. Who leads after each one is worked out here, and asking is one binary search.
 */
function buildFileHeat(history: History, work: (visit: (contribution: Contribution, file: number) => void) => void): HeatAt {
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

/**
 * The Heat of each File for a selection.
 *
 * Counting every Contribution takes long on a large history, and a drag of the Timeline asks for
 * a new period all the time, so everything the end of the period cannot change is kept. The end only
 * says which Files are in the Path. All the work on those counts, as with no Path selected; of the
 * others, only the work done while they were there does.
 */
export function buildHeat(history: History, contributions: Contributions): (selection: Selection) => HeatAt {
  /** Counts the work on the Files that `skip` does not name. */
  const count = (selection: Selection, skip: (file: number) => boolean) =>
    buildFileHeat(history, (visit) => contributions.work(selection, (c, file) => skip(file) || visit(c, file)))

  const everyone = count({}, () => false)
  /** Answers for one selection after another, keeping what the end of the period cannot change. */
  const build = (): ((selection: Selection) => HeatAt) => {
    const ofAuthor = latest((author: string | undefined) => (author === undefined ? everyone : count({ author }, () => false)))
    /** All the work from a time on. A period starts at the first Commit, so hardly any File has earlier work. */
    const since = latest((author: string | undefined, from: number): HeatAt => {
      const all = ofAuthor(author)
      const early = new Set<number>()
      for (const c of history.contributions) {
        if (c.date.getTime() >= from) break
        for (const file of c.files) early.add(file)
      }
      if (!early.size) return all
      const late = count({ author, period: { from, to: Infinity } }, (file) => !early.has(file))
      return (file, t) => (early.has(file) ? late : all)(file, t)
    })
    /** The work in a Path on Files that are not there at the last Commit. */
    const passing = latest((author: string | undefined, from: number | undefined, path: string) =>
      count({ author, path, period: from === undefined ? undefined : { from, to: Infinity } }, contributions.holds(path)),
    )

    return ({ author, path = '', period }) => {
      const all = period ? since(author, period.from) : ofAuthor(author)
      if (!path) return all
      const past = passing(author, period?.from, path)
      const whole = contributions.holds(path, period)
      return (file, t) => (whole(file) ? all : past)(file, t)
    }
  }
  // Kept apart, as with an Author selected everyone's Heat is still asked for, to find the top three.
  const [ofAll, ofOne] = [build(), build()]
  return (selection) => (selection.author === undefined ? ofAll : ofOne)(selection)
}
