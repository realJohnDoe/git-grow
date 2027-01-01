import { describe, expect, it } from 'vitest'
import { loadHistory } from '../history/index.ts'
import { buildContributions } from '../contributions'
import { buildDirHeat, buildHeat, HALF_LIFE_MS, heatColor, shades } from './index.ts'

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
  format: 1,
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
    expect(file(1, t0)).toBeCloseTo(1)
    expect(file(1, t0 + HALF_LIFE_MS)).toBeCloseTo(0.5)
  })

  it('adds the bumps up to t', () => {
    expect(file(0, t0 + 89 * DAY)).toBeCloseTo(2 ** (-89 / 90))
    expect(file(0, t0 + 90 * DAY)).toBeCloseTo(0.5 + 1)
  })

  it('gives the same answer at the same time however it is reached', () => {
    const t = t0 + 45 * DAY
    const first = file(0, t)
    file(0, t0 + 200 * DAY)
    expect(file(0, t)).toEqual(first)
  })

  it('counts only the selected Author', () => {
    expect(files({ author: 'a@x.org' })(0, t0 + 90 * DAY)).toBeCloseTo(0.5)
    expect(files({ author: 'b@x.org' })(1, t0 + 90 * DAY)).toBeUndefined()
  })

  it('counts only what is under the selected Directory, then or at the last Commit', () => {
    expect(files({ path: 'a' })(0, t0 + 90 * DAY)).toBeCloseTo(0.5)
    expect(files({ path: 'c' })(0, t0 + 90 * DAY)).toBeCloseTo(1.5)
    expect(files({ path: 'c' })(1, t0 + 90 * DAY)).toBeUndefined()
  })

  it('counts from the start of the selected period, up to t', () => {
    const file = files({ period: { from: t0 + DAY, to: t0 + 2 * DAY } })
    expect(file(0, t0 + 90 * DAY)).toBeCloseTo(1)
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
    expect(shades(0x338ced)).toEqual([0x25578f, 0x2c72bf, 0x338ced, 0xadd1f8])
    expect(heatColor(0x338ced, 0)).toBe(0x25578f)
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
    format: 1,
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
    expect(heat({ path: 'b' })(0, at)).toBeCloseTo(0.5)
  })

  it('counts all its work while it is there at the end of the period', () => {
    expect(heat({ path: 'b', period: until(100) })(0, at)).toBeCloseTo(1.75)
    expect(heat({ path: 'b', period: until(180) })(0, at)).toBeCloseTo(0.5)
  })

  it('counts all its work where it is at the last Commit, in any period', () => {
    expect(heat({ path: 'c', period: until(10) })(0, at)).toBeCloseTo(1.75)
  })
})

describe('buildDirHeat', () => {
  const by = (who: string, days: number, changes: [file: number, kind: string, path: string][]) => ({
    ...commit(days, changes.map(([file, kind, path]) => ({ file, kind, path }))),
    hash: who + days,
    email: who,
  })
  const history = loadHistory({
    format: 1,
    commits: [
      by('ann', 0, [[0, 'added', 'a/deep/x'], [1, 'added', 'a/deep/y'], [2, 'added', 'b/z'], [3, 'added', 'a/w']]),
      by('bob', 30, [[2, 'modified', 'b/z']]),
      by('bob', 90, [[0, 'moved', 'b/x']]),
      {
        ...by('eve', 180, [[4, 'added', 'a/deep/v'], [2, 'modified', 'b/z']]),
        merged: [{ hash: 'm', date: new Date(t0 + 60 * DAY).toISOString(), email: 'cat', name: '', files: [4, 2] }],
      },
      by('ann', 270, [[0, 'moved', 'c/x'], [1, 'modified', 'a/deep/y'], [3, 'modified', 'a/w']]),
      by('bob', 360, [[1, 'moved', 'b/y']]),
    ],
  })
  const contributions = buildContributions(history)
  const dirs = buildDirHeat(history, contributions)

  it('has the Heat of its row in Where', () => {
    const periods = [undefined, ...[1, 100, 200, 300].map((days) => ({ from: t0, to: t0 + days * DAY }))]
    let rows = 0
    for (const author of [undefined, 'ann', 'bob', 'cat']) for (const path of ['', 'a', 'b', 'c']) for (const period of periods) {
      const selection = { author, path, period }
      for (const row of contributions.query(selection).places) {
        if (row.kind !== 'directory') continue
        const got = dirs(selection)(row.path, period ? period.to - 1 : t0 + 360 * DAY)
        expect(got, `${row.path} for ${JSON.stringify(selection)}`).toBeCloseTo(row.heat, 6)
        rows++
      }
    }
    expect(rows).toBeGreaterThan(50)
  })

  it('counts a Contribution once, however many Files it touched', () => {
    expect(dirs({})('a/deep', t0)).toBeCloseTo(1)
  })

  it('counts only what is in the selected Path, for the Directories above it too', () => {
    expect(dirs({ path: 'a/deep' })('a', t0)).toBeCloseTo(1)
    expect(dirs({ path: 'b' })('a/deep', t0 + 30 * DAY)).toBeCloseTo(2 ** (-30 / 90))
  })

  it('has nothing for an unknown Directory or before its first Contribution', () => {
    expect(dirs({})('nope', t0)).toBeUndefined()
    expect(dirs({})('c', t0 - DAY)).toBeUndefined()
  })
})
