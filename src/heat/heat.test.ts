import { describe, expect, it } from 'vitest'
import { loadHistory } from '../history/index.ts'
import { buildHeat, HALF_LIFE_MS, heatColor } from './index.ts'

const DAY = 86_400_000
const t0 = Date.UTC(2024, 0, 1)
const commit = (days: number, changes: { file: number; kind: string; path: string }[]) => ({
  hash: `c${days}`,
  date: new Date(t0 + days * DAY).toISOString(),
  email: days === 0 ? 'a@x.org' : 'b@x.org',
  name: '',
  changes,
})
const heat = buildHeat(
  loadHistory({
    commits: [
      commit(0, [{ file: 0, kind: 'added', path: 'a/x.ts' }, { file: 1, kind: 'added', path: 'b/y.ts' }]),
      commit(90, [{ file: 0, kind: 'moved', path: 'c/x.ts' }]),
    ],
  }),
)

describe('buildHeat', () => {
  it('is 1 for a Change made just now and halves every half-life', () => {
    expect(heat.file(1, t0)).toBeCloseTo(1)
    expect(heat.file(1, t0 + HALF_LIFE_MS)).toBeCloseTo(0.5)
  })

  it('ignores Changes after t', () => {
    expect(heat.file(0, t0 + 89 * DAY)).toBeCloseTo(2 ** (-89 / 90))
    expect(heat.file(0, t0 + 90 * DAY)).toBeCloseTo(0.5 + 1)
  })

  it('counts a Directory by the Path a File had at each Change', () => {
    expect(heat.directory('a', t0 + 90 * DAY)).toBeCloseTo(0.5)
    expect(heat.directory('c', t0 + 90 * DAY)).toBeCloseTo(1)
    expect(heat.directory('', t0 + 90 * DAY)).toBeCloseTo(0.5 + 0.5 + 1)
  })

  it('gives the same Heat at the same time however it is reached', () => {
    const t = t0 + 45 * DAY
    const first = heat.directory('', t)
    heat.directory('', t0 + 200 * DAY)
    heat.directory('', t0)
    expect(heat.directory('', t)).toBe(first)
  })

  it('gives an Author one bump per Commit, however many Files it changed', () => {
    expect(heat.author('a@x.org', t0)).toBeCloseTo(1)
    expect(heat.author('a@x.org', t0 + 90 * DAY)).toBeCloseTo(0.5)
    expect(heat.author('b@x.org', t0 + 90 * DAY)).toBeCloseTo(1)
    expect(heat.author('c@x.org', t0)).toBe(0)
  })

  it('is 0 for an unknown Node or before its first Change', () => {
    expect(heat.file(9, t0)).toBe(0)
    expect(heat.directory('c', t0)).toBe(0)
  })
})

describe('heatColor', () => {
  it('keeps cold Nodes at the first stop and saturates at the last', () => {
    expect(heatColor(0)).toBe(0x34405a)
    expect(heatColor(8)).toBe(0xecfff0)
    expect(heatColor(100)).toBe(0xecfff0)
  })

  it('warms with Heat', () => {
    expect(heatColor(1)).not.toBe(heatColor(0))
    expect(heatColor(2)).not.toBe(heatColor(1))
  })
})
