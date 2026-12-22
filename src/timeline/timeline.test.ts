import { describe, expect, it } from 'vitest'
import { advance, buildTimeline, PLAY_MS, quarters, yearPeriod } from './index.ts'

describe('buildTimeline', () => {
  const t = buildTimeline([100, 200, 150, 400])

  it('spans the first to the latest Commit Date', () => {
    expect([t.start, t.end]).toEqual([100, 400])
  })

  it('finds the latest Commit not after the time', () => {
    expect(t.commitAt(99)).toBe(-1)
    expect(t.commitAt(100)).toBe(0)
    expect(t.commitAt(199)).toBe(0)
    expect(t.commitAt(400)).toBe(3)
  })

  it('does not jump back for a Commit dated before its predecessor', () => {
    // Commit 2 is dated 150 but Commit 1 (200) is already shown from 200 on.
    expect(t.commitAt(150)).toBe(0)
    expect(t.commitAt(200)).toBe(2)
    expect(t.commitAt(399)).toBe(2)
  })

  it('gives each Commit the time it is shown from', () => {
    expect([0, 1, 2, 3].map(t.timeOf)).toEqual([100, 200, 200, 400])
  })

  it('places ticks as fractions of the span', () => {
    expect([0, 1, 2, 3].map(t.fractionOf)).toEqual([0, 1 / 3, 1 / 3, 1])
  })

  it('copes with one Commit and with none', () => {
    expect(buildTimeline([5]).fractionOf(0)).toBe(0)
    expect(buildTimeline([]).commitAt(0)).toBe(-1)
  })
})

describe('advance', () => {
  it('plays the whole Timeline in PLAY_MS and stops at the end', () => {
    const t = buildTimeline([0, 1000])
    expect(advance(t, 0, PLAY_MS / 2)).toBe(500)
    expect(advance(t, 900, PLAY_MS)).toBe(1000)
  })
})

describe('periods', () => {
  it('spans a calendar year', () => {
    expect(yearPeriod(2017)).toEqual({ from: Date.UTC(2017, 0, 1), to: Date.UTC(2018, 0, 1) })
  })

  it('takes whole quarters, in either order', () => {
    expect(quarters(Date.UTC(2019, 10, 5), Date.UTC(2017, 1, 3))).toEqual({ from: Date.UTC(2017, 0, 1), to: Date.UTC(2020, 0, 1) })
  })
})
