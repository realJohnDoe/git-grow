import { describe, expect, it } from 'vitest'
import { isDrawn, shows } from './index.ts'

describe('shows', () => {
  it('fades a circle in between 2.8 and 4.5 px of diameter on screen', () => {
    expect(shows(1.4, 1)).toBe(0)
    expect(shows(5, 0.27)).toBe(0)
    expect(shows(3.65, 0.5)).toBeCloseTo(0.5)
    expect(shows(2.25, 1)).toBe(1)
    expect(shows(1000, 8)).toBe(1)
  })

  it('never shows a circle more than a larger one', () => {
    for (let r = 1; r < 3; r += 0.1) expect(shows(r, 1)).toBeLessThanOrEqual(shows(r + 0.1, 1))
  })

  it('counts a circle as drawn about half way', () => {
    expect(isDrawn(shows(1.5, 1))).toBe(false)
    expect(isDrawn(shows(2, 1))).toBe(true)
  })
})
