import { describe, expect, it } from 'vitest'
import { between, Flight, FLY_MS, frame } from './index.ts'

describe('frame', () => {
  it('shows a circle above the bottom that is kept free, at most so large', () => {
    expect(frame({ x: 5, y: 5, r: 50 }, 400, 360, 40, 10)).toEqual({ x: 5, y: 5 + 20 / 3, u: 1 / 3 })
    expect(frame({ x: 0, y: 0, r: 1 }, 400, 300, 0, 3).u).toBeCloseTo(1 / 3)
  })
})

describe('Flight', () => {
  const a = { x: 0, y: 0, u: 1 }
  const b = { x: 90, y: 0, u: 0.01 }

  it('zooms by the same factor all the time', () => {
    expect(between(a, b, 0.5).u).toBeCloseTo(0.1)
    expect(between(a, b, 1)).toEqual(b)
  })

  it('jumps on the first show, then flies from what is in view', () => {
    const flight = new Flight()
    flight.go(0)
    expect(flight.at(a, 0)).toEqual(a)
    flight.go(100)
    expect(flight.at(b, 100)).toEqual(a)
    expect(flight.flying).toBe(true)
    expect(flight.at(b, 100 + FLY_MS)).toEqual(b)
    expect(flight.flying).toBe(false)
  })
})
