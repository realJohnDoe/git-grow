import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { loadHistory, type HistoryFileEntry } from '../history/index.ts'
import { buildLayouts, FILE_RADIUS, type Layout } from './index.ts'

const at = (...paths: string[]): HistoryFileEntry[] => paths.map((path, id) => ({ id, path }))
const many = (directory: string, n: number) => Array.from({ length: n }, (_, i) => `${directory}/f${i}`)

/** The layout of `files` made from nothing. */
const layoutAt = (files: HistoryFileEntry[]) => buildLayouts(files.map((f) => f.path))(files)
/** A layout without its lookup, to compare. */
const plain = ({ find, ...rest }: Layout) => ({ ...rest, found: rest.paths.map(find) })

const node = (l: Layout, i: number) => ({ x: l.xy[2 * i]!, y: l.xy[2 * i + 1]!, r: l.radii[i]! })
const nodeAt = (l: Layout, path: string) => node(l, l.find(path))

/** Positions are Float32. */
const EPSILON = 0.01

const trees = {
  'one File': at('a'),
  'a chain of lone Directories': at('a/b/c/d/e/f/g/h/x'),
  'hundreds of siblings': at(...many('src', 300), ...Array.from({ length: 200 }, (_, i) => `d${i}/x`), 'README.md'),
}

const historyOf = (name: string) => loadHistory(JSON.parse(readFileSync(`examples/${name}.history.json`, 'utf8')))

/** The last Commit of an Example Repo. */
const example = (name: string) => {
  const history = historyOf(name)
  return history.filesAt(history.commits.length - 1)
}

describe('layoutAt', () => {
  it.each(Object.entries({ ...trees, excalidraw: example('excalidraw'), flask: example('flask'), django: example('django') }))('nests %s: each circle inside its parent, no siblings overlapping', (_, files) => {
    const l = layoutAt(files)
    const siblings = new Map<number, number[]>()
    for (let i = 1; i < l.paths.length; i++) {
      const p = l.parents[i]!
      const [c, parent] = [node(l, i), node(l, p)]
      expect(Math.hypot(c.x - parent.x, c.y - parent.y) + c.r).toBeLessThanOrEqual(parent.r + EPSILON)
      for (const j of siblings.get(p) ?? []) {
        const s = node(l, j)
        expect(Math.hypot(c.x - s.x, c.y - s.y)).toBeGreaterThanOrEqual(c.r + s.r - EPSILON)
      }
      siblings.set(p, [...(siblings.get(p) ?? []), i])
    }
  })

  it.each(Object.entries(trees))('gives the same result for %s in any order', (_, files) => {
    expect(plain(layoutAt([...files].reverse()))).toEqual(plain(layoutAt(files)))
  })

  it('indexes Directories first, each after its parent, then Files', () => {
    const l = layoutAt(at('b/x', 'a/b/c/x', 'y', 'a/z'))
    expect(l.paths).toEqual(['', 'a', 'b', 'a/b', 'a/b/c', 'y', 'a/z', 'b/x', 'a/b/c/x'])
    expect(l.directories).toBe(5)
    expect([...l.parents]).toEqual([0, 0, 0, 1, 3, 0, 1, 2, 4])
    expect([...l.files]).toEqual([-1, -1, -1, -1, -1, 2, 3, 0, 1])
    expect(l.paths.map(l.find)).toEqual(l.paths.map((_, i) => i))
    expect(l.find('nowhere')).toBe(-1)
  })

  it('gives radii, and per Directory its Files and its largest child', () => {
    const l = layoutAt(at('a/x', 'b'))
    expect(nodeAt(l, 'b').r).toBe(FILE_RADIUS)
    // One File with 1 of padding, and 2 around it.
    expect(nodeAt(l, 'a').r).toBeCloseTo(FILE_RADIUS + 3)
    expect([...l.counts]).toEqual([2, 1])
    expect([...l.largest]).toEqual([nodeAt(l, 'a').r, FILE_RADIUS])
    const { r } = nodeAt(l, '')
    expect(nodeAt(l, '')).toMatchObject({ x: 0, y: 0 })
    expect(l.box.x1).toBeCloseTo(r)
    expect(l.box.y0).toBeCloseTo(-r)
  })

  it('has a Root when no File is alive', () => {
    const l = layoutAt([])
    expect(l.paths).toEqual([''])
    expect([...l.counts, ...l.largest]).toEqual([0, 0])
  })

  it('keeps the packing order when a Directory outgrows its sibling, Directories before Files', () => {
    // The first of two circles is packed to the left of the second.
    for (const [a, b] of [[1, 50], [50, 1]] as const) {
      const l = layoutAt(at(...many('a', a), ...many('b', b)))
      expect(nodeAt(l, 'a').x).toBeLessThan(nodeAt(l, 'b').x)
    }
    const l = layoutAt(at('a', 'z/x'))
    expect(nodeAt(l, 'z').x).toBeLessThan(nodeAt(l, 'a').x)
  })

  it('equals a layout made from nothing after a Directory grew, shrank, or swapped a Directory for Files', () => {
    const steps = [
      at('a/x', 'b/x', 'c'),
      at('a/x', 'b/x', 'b/y', 'c'),
      at('a/x', 'c'),
      // As many children in the Root as before, but not the same ones.
      at('a/x', 'b/x', 'c'),
      at('a', 'b/x', 'c'),
      at('a', 'b', 'c'),
      [],
      [{ id: 7, path: 'a/x' }],
      // The same Path as another File.
      [{ id: 8, path: 'a/x' }],
    ]
    const layouts = buildLayouts(steps.flat().map((f) => f.path))
    for (const files of [...steps, ...steps.toReversed()]) expect(plain(layouts(files))).toEqual(plain(layoutAt(files)))
  })

  it.each(['excalidraw', 'django'])('equals a layout made from nothing on Commits of %s, stepping and jumping', (name) => {
    const history = historyOf(name)
    const layouts = buildLayouts(history.paths())
    const last = history.commits.length - 1
    for (const from of [1, 0, 0.5, 0.2, 0.9, 0.35, 0.7].map((f) => Math.floor(f * last)))
      for (const i of [from, from - 1, from - 2, from + 1, from + 2]) {
        const files = history.filesAt(i)
        expect(plain(layouts(files)), `Commit ${i}`).toEqual(plain(layoutAt(files)))
      }
  })
})
