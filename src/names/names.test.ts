import { describe, expect, it } from 'vitest'
import { buildLayouts } from '../layout'
import { placeNames, type Canvas, type Name } from './index.ts'

/** A layout of the given circles, as `[path, x, y, r, largest child]`, the Directories first. */
function tree(directories: [string, number, number, number, number][], files: [string, number, number, number][] = []) {
  const all = [['', 0, 0, 1000, 500] as const, ...directories, ...files]
  return [
    { paths: all.map((n) => n[0]), directories: 1 + directories.length, largest: Float32Array.from([500, ...directories.map((d) => d[4])]) },
    { xy: Float32Array.from(all.flatMap((n) => [n[1], n[2]])), radii: Float32Array.from(all, (n) => n[3]) },
  ] as const
}

const canvas: Canvas = { width: 400, height: 400, bottom: 400, taken: [] }
const measure = (text: string) => 8 * text.length
const place = (t: ReturnType<typeof tree>, over: Partial<Canvas> = {}, scale = 1) => placeNames(...t, { x: 0, y: 0 }, scale, { ...canvas, ...over }, measure)
const paths = (names: Name[]) => names.map((n) => n.path)
const overlap = (a: Name, b: Name) => a.box.x0 < b.box.x1 && b.box.x0 < a.box.x1 && a.box.y0 < b.box.y1 && b.box.y0 < a.box.y1

describe('placeNames', () => {
  it('lets no two names overlap', () => {
    const files = Array.from({ length: 600 }, (_, id) => ({ id, path: `dir${id % 7}/sub${id % 3}/file-with-a-name-${id}.ts` }))
    const layout = buildLayouts(files.map((f) => f.path))(files)
    let placed = 0
    for (const scale of [0.5, 1, 3, 8]) {
      const names = placeNames(layout, layout, { x: 200, y: 200 }, scale, canvas, measure)
      placed += names.length
      for (const [i, a] of names.entries()) for (const b of names.slice(i + 1)) expect(overlap(a, b)).toBe(false)
    }
    expect(placed).toBeGreaterThan(10)
  })

  it('gives the larger of two places that would share a spot the name', () => {
    expect(paths(place(tree([['small', 100, 100, 20, 0], ['large', 105, 100, 40, 0]])))).toEqual(['large'])
  })

  it('names an open circle at its top edge, inside it, and a closed one in the middle', () => {
    const [open, closed] = place(tree([['open', 100, 200, 90, 30], ['closed', 300, 200, 40, 1]]))
    expect(open!.box.y0).toBe(112)
    expect((closed!.box.y0 + closed!.box.y1) / 2).toBe(200)
  })

  it('has no name for an open circle whose top is out of view', () => {
    expect(place(tree([['in', 200, 100, 150, 30]]))).toEqual([])
    // A closed one with its middle in view keeps it.
    expect(paths(place(tree([['in', 200, 100, 150, 1]])))).toEqual(['in'])
  })

  it('sizes a name by the diameter next to the shorter side', () => {
    const names = place(tree([['a', 100, 200, 91, 30], ['b', 300, 100, 41, 30], ['c', 300, 300, 40, 30]]), { height: 400, width: 900 })
    expect(names.map((n) => n.size)).toEqual(['large', 'medium', 'small'])
  })

  it('names a Directory from 24 px across and a File from 34 px, if the name is not much wider', () => {
    const t = tree(
      [['d', 40, 40, 12, 0], ['e', 100, 40, 11.9, 0]],
      [['f.ts', 40, 100, 17], ['g.ts', 100, 100, 16.9], ['src/a-name-far-too-wide.ts', 200, 200, 17]],
    )
    expect(paths(place(t))).toEqual(['f.ts', 'd'])
  })

  it('keeps names off what is taken and above the bottom, and inside the sides', () => {
    const t = tree([['under-button', 350, 20, 15, 0], ['under-panel', 100, 395, 15, 0], ['at-the-side', 2, 200, 15, 0]])
    const names = place(t, { taken: [{ x0: 300, y0: 0, x1: 400, y1: 50 }], bottom: 390 })
    expect(paths(names)).toEqual(['at-the-side'])
    expect(names[0]!.box.x0).toBeGreaterThan(0)
  })
})
