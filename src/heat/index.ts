import type { History } from '../history'

/** Heat halves every this long (ADR 0004). */
export const HALF_LIFE_MS = 90 * 86_400_000
/** The Heat at which the colour saturates: eight Changes made just now. */
export const SATURATION = 8

/** Cold to hot, evenly spaced along log(1 + Heat). */
const STOPS = [0x34405a, 0x139e96, 0x4fe36a, 0xecfff0]

/** The colour of a Node with this Heat. Cold Nodes keep the first stop. */
export function heatColor(heat: number): number {
  const x = Math.min(1, Math.log1p(heat) / Math.log1p(SATURATION)) * (STOPS.length - 1)
  const i = Math.min(STOPS.length - 2, Math.floor(x))
  const f = x - i
  const a = STOPS[i]!
  const b = STOPS[i + 1]!
  let out = 0
  for (const shift of [16, 8, 0]) {
    const ca = (a >> shift) & 255
    const cb = (b >> shift) & 255
    out |= Math.round(ca + (cb - ca) * f) << shift
  }
  return out
}

/** The Change times of one Node, sorted, with running sums of their weights. */
interface Bumps {
  times: number[]
  /** sums[k] is the weight of the first k times. */
  sums: number[]
}

export interface Heat {
  /** The Heat of a File at time `t` (ms), from the Changes with a Commit Date at or before `t`. */
  file(id: number, t: number): number
  /** The Heat of a Directory: every Change to a File under it, at the Path the File had then. */
  directory(path: string, t: number): number
  /** The Heat of an Author: one bump per Commit by them. */
  author(email: string, t: number): number
}

/**
 * Heat is computed from the Changes up to `t` each time it is asked, never decayed frame by
 * frame, so jumping backward gives the same colours as playing forward. Each Change adds
 * 2^(-(t - tᵢ)/T½), which is 2^(-(t - t0)/T½) * 2^((tᵢ - t0)/T½): the sum over the Changes up to
 * `t` is a binary search into the sorted times and one multiplication.
 */
export function buildHeat(history: History): Heat {
  const t0 = history.commits[0]?.date.getTime() ?? 0
  const weight = (time: number) => 2 ** ((time - t0) / HALF_LIFE_MS)
  const collected = { files: new Map<number, number[]>(), directories: new Map<string, number[]>(), authors: new Map<string, number[]>() }
  const push = <K>(map: Map<K, number[]>, key: K, time: number) => {
    const list = map.get(key)
    if (list) list.push(time)
    else map.set(key, [time])
  }

  history.commits.forEach((commit, index) => {
    const time = commit.date.getTime()
    push(collected.authors, commit.email, time)
    for (const ch of history.changesAt(index)) {
      push(collected.files, ch.file, time)
      push(collected.directories, '', time)
      for (let i = ch.path.indexOf('/'); i >= 0; i = ch.path.indexOf('/', i + 1)) {
        push(collected.directories, ch.path.slice(0, i), time)
      }
    }
  })

  const finish = <K>(map: Map<K, number[]>) =>
    new Map(
      [...map].map(([key, list]): [K, Bumps] => {
        const times = list.sort((a, b) => a - b)
        const sums = [0]
        for (const time of times) sums.push(sums[sums.length - 1]! + weight(time))
        return [key, { times, sums }]
      }),
    )
  const files = finish(collected.files)
  const directories = finish(collected.directories)
  const authors = finish(collected.authors)

  const at = (bumps: Bumps | undefined, t: number) => {
    if (!bumps) return 0
    // The number of times at or before t.
    let lo = 0
    let hi = bumps.times.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (bumps.times[mid]! <= t) lo = mid + 1
      else hi = mid
    }
    return bumps.sums[lo]! / weight(t)
  }

  return { file: (id, t) => at(files.get(id), t), directory: (path, t) => at(directories.get(path), t), author: (email, t) => at(authors.get(email), t) }
}
