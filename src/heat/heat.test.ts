import { describe, expect, it } from 'vitest'
import { loadHistory } from '../history/index.ts'
import { buildContributions } from '../contributions'
import { buildHeat, HALF_LIFE_MS, heatColor, shades } from './index.ts'

const DAY = 86_400_000
const t0 = Date.UTC(2024, 0, 1)
const commit = (days: number, changes: { file: number; kind: string; path: string }[]) => ({
  hash: `c${days}`,
  date: new Date(t0 + days * DAY).toISOString(),
  email: days === 0 ? 'a@x.org' : 'b@x.org',
  name: '',
  changes,
})
const history = loadHistory({
  commits: [
    commit(0, [{ file: 0, kind: 'added', path: 'a/x.ts' }, { file: 1, kind: 'added', path: 'b/y.ts' }]),
    commit(90, [{ file: 0, kind: 'moved', path: 'c/x.ts' }]),
  ],
})
const contributions = buildContributions(history)
const files = buildHeat(history, contributions)

describe('buildHeat', () => {
  const file = files({})

  it('is 1 for a Contribution made just now and halves every half-life', () => {
    expect(file(1, t0)?.heat).toBeCloseTo(1)
    expect(file(1, t0 + HALF_LIFE_MS)?.heat).toBeCloseTo(0.5)
  })

  it('gives the Author with the largest share of the Heat up to t, and the first of equals', () => {
    expect(file(0, t0 + 89 * DAY)?.email).toBe('a@x.org')
    expect(file(0, t0 + 90 * DAY)).toEqual({ heat: expect.closeTo(0.5 + 1), email: 'b@x.org' })
    const by = (who: string, days: number) => ({ ...commit(days, [{ file: 0, kind: days ? 'modified' : 'added', path: 'x.ts' }]), hash: who + days, email: who })
    const leader = (...commits: ReturnType<typeof by>[]) => {
      const more = loadHistory({ commits })
      return buildHeat(more, buildContributions(more))({})(0, t0 + 900 * DAY)?.email
    }
    // Two recent Contributions outweigh a newer one, but two old ones do not.
    expect(leader(by('a', 0), by('a', 898), by('a', 899), by('b', 900))).toBe('a')
    expect(leader(by('a', 0), by('a', 1), by('b', 900))).toBe('b')
    expect(leader(by('a', 0), by('b', 0))).toBe('a')
  })

  it('gives the same answer at the same time however it is reached', () => {
    const t = t0 + 45 * DAY
    const first = file(0, t)
    file(0, t0 + 200 * DAY)
    expect(file(0, t)).toEqual(first)
  })

  it('counts only the selected Author', () => {
    expect(files({ author: 'a@x.org' })(0, t0 + 90 * DAY)).toEqual({ heat: expect.closeTo(0.5), email: 'a@x.org' })
    expect(files({ author: 'b@x.org' })(1, t0 + 90 * DAY)).toBeUndefined()
  })

  it('counts only what is under the selected Directory, then or at the last Commit', () => {
    expect(files({ path: 'a' })(0, t0 + 90 * DAY)?.heat).toBeCloseTo(0.5)
    expect(files({ path: 'c' })(0, t0 + 90 * DAY)?.heat).toBeCloseTo(1.5)
    expect(files({ path: 'c' })(1, t0 + 90 * DAY)).toBeUndefined()
  })

  it('counts from the start of the selected period, up to t', () => {
    const file = files({ period: { from: t0 + DAY, to: t0 + 2 * DAY } })
    expect(file(0, t0 + 90 * DAY)?.heat).toBeCloseTo(1)
    expect(file(1, t0 + 90 * DAY)).toBeUndefined()
  })

  it('counts the same whatever was selected before', () => {
    const selections = [{}, { path: 'a' }, { author: 'a@x.org' }, { path: 'a', author: 'b@x.org' }, { path: 'c' }].flatMap((s) => [
      s,
      { ...s, period: { from: t0, to: t0 + DAY } },
      { ...s, period: { from: t0 + DAY, to: t0 + 91 * DAY } },
    ])
    const ask = (heat: typeof files, s: (typeof selections)[number]) => [0, 1].map((f) => heat(s)(f, t0 + 90 * DAY))
    for (const before of selections) for (const s of selections) {
      const heat = buildHeat(history, contributions)
      heat(before)
      expect(ask(heat, s)).toEqual(ask(buildHeat(history, contributions), s))
    }
  })

  it('has nothing for an unknown File or before its first Contribution', () => {
    expect(file(9, t0)).toBeUndefined()
    expect(file(0, t0 - DAY)).toBeUndefined()
  })
})

describe('heatColor', () => {
  it('goes from the first shade to the last, which it keeps', () => {
    expect(shades(0x338ced)).toEqual([0x21548b, 0x2a71bd, 0x338ced, 0xadd1f8])
    expect(heatColor(0x338ced, 0)).toBe(0x21548b)
    expect(heatColor(0x338ced, 8)).toBe(0xadd1f8)
    expect(heatColor(0x338ced, 100)).toBe(0xadd1f8)
  })

  it('interpolates between the shades', () => {
    expect(heatColor(0x338ced, 1)).not.toBe(heatColor(0x338ced, 0))
    expect(heatColor(0x338ced, 2)).not.toBe(heatColor(0x338ced, 1))
  })
})

describe('a File that was in a Directory for a while', () => {
  // File 0 goes a, b, c: b is where it is neither when it is added nor at the last Commit.
  const moving = loadHistory({
    commits: [
      commit(0, [{ file: 0, kind: 'added', path: 'a/x.ts' }]),
      commit(90, [{ file: 0, kind: 'moved', path: 'b/x.ts' }]),
      commit(180, [{ file: 0, kind: 'moved', path: 'c/x.ts' }]),
    ],
  })
  const heat = buildHeat(moving, buildContributions(moving))
  const at = t0 + 180 * DAY
  const until = (days: number) => ({ from: t0, to: t0 + days * DAY + 1 })

  it('counts only the work done there, once it has left', () => {
    expect(heat({ path: 'b' })(0, at)?.heat).toBeCloseTo(0.5)
  })

  it('counts all its work while it is there at the end of the period', () => {
    expect(heat({ path: 'b', period: until(100) })(0, at)?.heat).toBeCloseTo(1.75)
    expect(heat({ path: 'b', period: until(180) })(0, at)?.heat).toBeCloseTo(0.5)
  })

  it('counts all its work where it is at the last Commit, in any period', () => {
    expect(heat({ path: 'c', period: until(10) })(0, at)?.heat).toBeCloseTo(1.75)
  })
})
