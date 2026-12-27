import { describe, expect, it } from 'vitest'
import { advance, buildTimeline, lastStretch, INTRO_MS, INTRO_SPAN_MS, MAX_GAP_MS, PLAY_MS, barEnd, barMonths, barOf, barStart } from './index.ts'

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
  /** A Commit every 10, from 0 to 1000: gaps of 600 ms of playing. */
  const regular = Array.from({ length: 101 }, (_, i) => i * 10)

  it('plays a Timeline without long gaps in PLAY_MS and stops at the end', () => {
    const t = buildTimeline(regular)
    expect(advance(t, 0, PLAY_MS / 2)).toBeCloseTo(500)
    expect(advance(t, 0, PLAY_MS - 1)).toBeLessThan(1000)
    expect(advance(t, 900, PLAY_MS)).toBe(1000)
  })

  it('crosses a long gap in MAX_GAP_MS', () => {
    const t = buildTimeline([...regular, 9000])
    expect(advance(t, 1000, MAX_GAP_MS / 2)).toBeCloseTo(5000)
    expect(advance(t, 1000, MAX_GAP_MS - 1)).toBeLessThan(9000)
    expect(advance(t, 1000, MAX_GAP_MS)).toBe(9000)
  })

  it('lands on the same time in one large step as in many small ones', () => {
    // A long gap and regular Commits, with one dated before its predecessor.
    const t = buildTimeline([0, 10, 5, 20, 9000, ...regular.map((d) => d + 9010)])
    let time = 0
    for (let i = 0; i < 500; i++) time = advance(t, time, 16)
    expect(advance(t, 0, 500 * 16)).toBeCloseTo(time)
    expect(time).toBeGreaterThan(9000)
  })
})

describe('bars', () => {
  it('are months under three years, else quarters', () => {
    const start = Date.UTC(2020, 0, 1)
    expect(barMonths({ start, end: Date.UTC(2022, 11, 1) })).toBe(1)
    expect(barMonths({ start, end: Date.UTC(2023, 1, 1) })).toBe(3)
  })

  it('start at the first moment of their month or quarter', () => {
    expect(barStart(barOf(Date.UTC(2019, 11, 9), 1), 1)).toBe(Date.UTC(2019, 11, 1))
    expect(barStart(barOf(Date.UTC(2020, 1, 3), 3), 3)).toBe(Date.UTC(2020, 0, 1))
  })
})

describe('barEnd', () => {
  const feb = Date.UTC(2024, 2, 1) - 1
  const mar = Date.UTC(2024, 3, 1) - 1

  it('goes to the end of the bar, then to the next one', () => {
    expect(barEnd(Date.UTC(2024, 1, 10), 1, 1)).toBe(feb)
    expect(barEnd(feb, 1, 1)).toBe(mar)
  })

  it('goes back to the end of the bar before', () => {
    expect(barEnd(mar, 1, -1)).toBe(feb)
    expect(barEnd(Date.UTC(2024, 2, 1), 1, -1)).toBe(feb)
  })

  it('steps by quarters', () => {
    expect(barEnd(feb, 3, 1)).toBe(mar)
    expect(barEnd(mar, 3, -1)).toBe(Date.UTC(2024, 0, 1) - 1)
  })
})

describe('lastStretch', () => {
  const DAY = 86_400_000

  it('plays the last 90 days in INTRO_MS', () => {
    const t = buildTimeline([0, ...Array.from({ length: 101 }, (_, i) => (300 + i) * DAY)])
    const { from, speed } = lastStretch(t)!
    expect(from).toBe(t.end - INTRO_SPAN_MS)
    expect(advance(t, from, INTRO_MS - 1, speed)).toBeLessThan(t.end)
    expect(advance(t, from, INTRO_MS + 1, speed)).toBe(t.end)
  })

  it('plays all of a younger repository, and nothing of one without a length', () => {
    expect(lastStretch({ start: 0, end: 10 * DAY })).toEqual({ from: 0, speed: (10 * DAY) / INTRO_MS })
    expect(lastStretch({ start: 5, end: 5 })).toBeUndefined()
  })
})
