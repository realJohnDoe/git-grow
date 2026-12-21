import { describe, expect, it } from 'vitest'
import { Gestures, Grid } from './index.ts'

describe('Grid', () => {
  const grid = new Grid([
    { x: 0, y: 0 },
    { x: 30, y: 0 },
    { x: -100, y: 200 },
  ])

  it('picks the nearest Node within the radius', () => {
    expect(grid.nearest({ x: 20, y: 0 })).toBe(1)
    expect(grid.nearest({ x: 10, y: 0 })).toBe(0)
    expect(grid.nearest({ x: -95, y: 195 })).toBe(2)
  })

  it('picks nothing on empty space, and never beyond the radius', () => {
    expect(grid.nearest({ x: 500, y: 500 })).toBe(-1)
    expect(grid.nearest({ x: 0, y: 25 })).toBe(-1)
  })
})

describe('Gestures', () => {
  it('reports a tap for a pointer that barely moves', () => {
    const g = new Gestures()
    g.down(1, { x: 10, y: 10 })
    g.move(1, { x: 13, y: 12 })
    expect(g.up(1)).toEqual({ x: 10, y: 10 })
    expect(g.view).toEqual({ x: 0, y: 0, k: 1 })
  })

  it('pans, and does not select, when the pointer moves far', () => {
    const g = new Gestures()
    g.down(1, { x: 10, y: 10 })
    g.move(1, { x: 40, y: 10 })
    g.move(1, { x: 50, y: 10 })
    expect(g.up(1)).toBeUndefined()
    expect(g.view.x).toBe(40)
  })

  it('does not select when a pan ends back where it began', () => {
    const g = new Gestures()
    g.down(1, { x: 10, y: 10 })
    g.move(1, { x: 60, y: 10 })
    g.move(1, { x: 10, y: 10 })
    expect(g.up(1)).toBeUndefined()
  })

  it('pinches about the midpoint and never taps', () => {
    const g = new Gestures()
    g.down(1, { x: 90, y: 100 })
    g.down(2, { x: 110, y: 100 })
    g.move(2, { x: 130, y: 100 })
    expect(g.view.k).toBe(2)
    expect(g.up(2)).toBeUndefined()
    expect(g.up(1)).toBeUndefined()
  })

  it('zooms with the wheel around the cursor', () => {
    const g = new Gestures()
    g.wheel({ x: 50, y: 50 }, -300)
    expect(g.view.k).toBeGreaterThan(1)
    const w = g.toWorld({ x: 50, y: 50 })
    expect(w.x).toBeCloseTo(50)
    expect(w.y).toBeCloseTo(50)
  })
})
