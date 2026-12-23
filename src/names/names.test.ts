import { describe, expect, it } from 'vitest'
import { buildLayouts, RING, type Box } from '../layout/index.ts'
import { spotsOf } from './index.ts'

const PATHS = ['a/1', 'a/2', 'a/3', 'b/1', 'b/2', 'b/3', 'c/1', 'c/2', 'c/3', 'd/1', 'd/deep/1', 'd/deep/2']
const layout = buildLayouts(PATHS)(PATHS.map((path, id) => ({ id, path })))

/** The spots of `path` with the Root at `(x, y)` on a 400 × 300 canvas. */
const spots = (path: string, x: number, y: number, scale: number, view: Box = { x0: 0, y0: 0, x1: 400, y1: 300 }) =>
  spotsOf(layout, layout.find(path), { root: { x, y }, scale, xy: layout.xy }, view)

// Each Directory has a quarter of the circle, clockwise from straight up: a is top right, b bottom right.
describe('spotsOf', () => {
  it('starts in the middle of a Directory that is wholly in view', () => {
    const [best] = spots('a', 200, 150, 1)
    const r = (2 * RING) / Math.SQRT2
    expect(best!.x).toBeCloseTo(200 + r)
    expect(best!.y).toBeCloseTo(150 - r)
  })

  it('stays in the canvas, on the Directory, where the Directory goes on past it', () => {
    // The Directory's own Node is in view, at about (116, 234), and all its Files are not.
    const all = spots('a', -450, 800, 20)
    expect(all).toHaveLength(3)
    for (const { x, y } of all) {
      expect(x).toBeGreaterThan(0)
      expect(x).toBeLessThanOrEqual(400)
      expect(y).toBeGreaterThanOrEqual(0)
      expect(y).toBeLessThanOrEqual(300)
      expect(x === 400 || y < 1e-6).toBe(true)
    }
  })

  it('has none for a Directory out of view', () => {
    // The canvas is up and to the right of the Root, so only a is in it.
    for (const path of ['b', 'c', 'd']) expect(spots(path, -100, 400, 5), path).toEqual([])
    expect(spots('a', -100, 400, 5)).not.toEqual([])
  })

  it('has none where only the empty part of the wedge is in view', () => {
    expect(spots('a', -20, 320, 20, { x0: 0, y0: 200, x1: 60, y1: 300 })).toEqual([])
  })

  it('finds a Directory in a view that crosses straight up', () => {
    expect(spots('a', 200, 400, 4)).not.toEqual([])
    expect(spots('d', 200, 400, 4)).not.toEqual([])
    expect(spots('b', 200, 400, 4)).toEqual([])
  })

  it('counts a Node whose middle is just out of view', () => {
    const i = layout.find('b/2')
    const at = { x: 20 * layout.xy[2 * i]!, y: 20 * layout.xy[2 * i + 1]! }
    // The Node, 100 px in radius, has its middle 30 px left of the canvas.
    expect(spots('b', -30 - at.x, 150 - at.y, 20)).toContainEqual({ x: 0, y: expect.closeTo(150), node: true })
  })
})
