import { describe, expect, it } from 'vitest'
import { Gestures, nodeAt, targetAt } from './index.ts'

describe('targetAt', () => {
  const spots = [
    { path: 'src', x: 100, y: 100, circle: 90 },
    { path: 'src/flask', x: 100, y: 100, circle: 60 },
    { path: 'src/flask/a.py', x: 100, y: 100, disc: 5 },
  ]
  const names = [{ path: 'src', box: { x0: 90, y0: 20, x1: 110, y1: 37 } }]

  it('takes a name, a Node within reach, a name’s tap area, then the smallest circle, in that order', () => {
    expect(targetAt({ x: 100, y: 100 }, [{ path: 'docs', box: names[0]!.box }, { path: 'src', box: { x0: 80, y0: 90, x1: 120, y1: 110 } }], spots)).toBe('src')
    expect(targetAt({ x: 120, y: 100 }, names, spots)).toBe('src/flask/a.py')
    expect(targetAt({ x: 80, y: 45 }, names, spots)).toBe('src')
    expect(targetAt({ x: 140, y: 100 }, names, spots)).toBe('src/flask')
    expect(targetAt({ x: 300, y: 300 }, names, spots)).toBeUndefined()
  })

  it('has no Node to hit beyond the reach of its disc', () => {
    expect(nodeAt({ x: 128, y: 100 }, spots)).toBe('src/flask/a.py')
    expect(nodeAt({ x: 130, y: 100 }, spots)).toBeUndefined()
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

  it('zooms no further than the largest zoom', () => {
    const g = new Gestures()
    g.maxZoom = 90
    g.wheel({ x: 50, y: 50 }, -3000)
    expect(g.view.k).toBe(90)
  })

  it('goes back to no pan and no zoom on reset', () => {
    const g = new Gestures()
    g.wheel({ x: 50, y: 50 }, -300)
    g.down(1, { x: 10, y: 10 })
    g.move(1, { x: 60, y: 40 })
    g.reset()
    expect(g.view).toEqual({ x: 0, y: 0, k: 1 })
  })

  it('leaves the view alone while a point is inside the canvas', () => {
    const g = new Gestures()
    g.down(1, { x: 0, y: 0 })
    g.move(1, { x: 100, y: 0 })
    g.keep([{ x: 100, y: 100 }], 400, 300)
    expect(g.view).toEqual({ x: 100, y: 0, k: 1 })
  })

  it('stops a drag before the last point leaves the canvas', () => {
    const g = new Gestures()
    const points = [{ x: 100, y: 100 }, { x: 300, y: 200 }]
    g.down(1, { x: 0, y: 0 })
    g.move(1, { x: 5000, y: -5000 })
    g.keep(points, 400, 300)
    // Dragged up and right, the point nearest the bottom left stays, just inside the top right corner.
    expect(g.view.x + 100).toBe(376)
    expect(g.view.y + 100).toBe(24)
  })

  it('takes into account where the points are at rest', () => {
    const g = new Gestures()
    g.down(1, { x: 0, y: 0 })
    g.move(1, { x: 5000, y: 0 })
    g.keep([{ x: 0, y: 0 }], 400, 300, { x: 200, y: 150, k: 0.1 })
    expect(g.view).toEqual({ x: 176, y: 0, k: 1 })
  })

  it('keeps a point in the canvas when zooming into empty space', () => {
    const g = new Gestures()
    const points = [{ x: 100, y: 100 }, { x: 300, y: 200 }]
    g.wheel({ x: 200, y: 150 }, -3000)
    g.keep(points, 400, 300)
    const inside = points.map((p) => ({ x: p.x * g.view.k + g.view.x, y: p.y * g.view.k + g.view.y })).filter((p) => p.x >= 23 && p.x <= 377 && p.y >= 23 && p.y <= 277)
    expect(inside).not.toHaveLength(0)
  })
})
