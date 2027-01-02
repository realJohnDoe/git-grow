import { describe, expect, it } from 'vitest'
import { heightsFor, landing } from './index.ts'

const PHONE = { screen: 784, stage: 434, when: 131, bar: 76 }

describe('heightsFor', () => {
  it('shows only the bar while down', () => {
    expect(heightsFor(PHONE).down).toBe(76)
  })

  it('keeps two fifths of the tree in view at the half height, and none at the full one', () => {
    const { half, full } = heightsFor(PHONE)
    expect(PHONE.stage - (half - 76)).toBeCloseTo(0.42 * 434)
    expect(full - 76).toBe(434)
  })

  it('leaves room for the buttons and the panel of a small tree at the half height', () => {
    expect(heightsFor({ ...PHONE, screen: 600, stage: 250 }).half).toBe(76 + 130)
  })

  it('covers no more than a small tree at the full height, so not the Timeline above it', () => {
    expect(heightsFor({ ...PHONE, screen: 568, stage: 190 }).full).toBe(76 + 190)
  })

  it('leaves the Timeline on a screen too low for everything', () => {
    const { down, half, full } = heightsFor({ screen: 360, stage: 220, when: 131, bar: 76 })
    expect(full).toBe(360 - 131)
    expect(half).toBeLessThan(full)
    expect(down).toBeLessThan(half)
  })
})

describe('landing', () => {
  const heights = { down: 76, half: 330, full: 510 }
  /** A finger that goes up by `by` px in `ms`, then lets go. */
  const drag = (by: number, ms: number) => [
    { y: 700, t: 1000 },
    { y: 700 - by, t: 1000 + ms },
  ]

  it('goes to the nearest height after a slow drag', () => {
    expect(landing(heights, 190, drag(20, 90), 1090)).toBe('down')
    expect(landing(heights, 220, drag(20, 90), 1090)).toBe('half')
    expect(landing(heights, 430, drag(-20, 90), 1090)).toBe('full')
  })

  it('goes to the next height after a flick, however short', () => {
    expect(landing(heights, 106, drag(30, 40), 1040)).toBe('half')
    expect(landing(heights, 360, drag(30, 40), 1040)).toBe('full')
    expect(landing(heights, 480, drag(-30, 40), 1040)).toBe('half')
    expect(landing(heights, 300, drag(-30, 40), 1040)).toBe('down')
  })

  it('stays at the last height after a flick past it', () => {
    expect(landing(heights, 510, drag(80, 40), 1040)).toBe('full')
    expect(landing(heights, 76, drag(-80, 40), 1040)).toBe('down')
  })

  it('takes no flick from a finger that stopped before it let go', () => {
    expect(landing(heights, 106, drag(30, 40), 1300)).toBe('down')
  })
})
