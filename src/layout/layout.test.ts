import { describe, expect, it } from 'vitest'
import type { HistoryFileEntry } from '../history'
import { layoutAt, RING, type Layout } from './index.ts'
import { Motion } from './motion.ts'

const at = (...paths: string[]): HistoryFileEntry[] => paths.map((path, id) => ({ id, path }))
const A = at('src/a.ts', 'src/b.ts', 'docs/x.md', 'README.md')

/** The Position of `path` in `xy`, indexed as `layout` is. */
const pos = (layout: Layout, path: string, xy = layout.xy) => {
  const i = layout.paths.indexOf(path)
  expect(i).toBeGreaterThanOrEqual(0)
  return { x: xy[2 * i], y: xy[2 * i + 1] }
}

describe('layoutAt', () => {
  it('places the Root at the center and rings by depth', () => {
    const l = layoutAt(A)
    const r = (path: string) => Math.hypot(pos(l, path).x!, pos(l, path).y!)
    expect(pos(l, '')).toEqual({ x: 0, y: 0 })
    expect(r('src')).toBeCloseTo(RING)
    expect(r('src/a.ts')).toBeCloseTo(2 * RING)
  })

  it('gives every Node its wedge, a Directory the span of its children', () => {
    const l = layoutAt(A)
    const span = (path: string) => {
      const i = l.paths.indexOf(path)
      return [l.spans[2 * i]!, l.spans[2 * i + 1]!]
    }
    expect(span('')).toEqual([0, 2 * Math.PI].map(Math.fround))
    const [src, a, b] = [span('src'), span('src/a.ts'), span('src/b.ts')]
    expect(src[0]).toBeCloseTo(a[0]!)
    expect(src[1]).toBeCloseTo(b[1]!)
    expect(src[1]! - src[0]!).toBeCloseTo(Math.PI)
  })

  it('depends only on the Paths, not their order', () => {
    expect(layoutAt([...A].reverse())).toEqual(layoutAt(A))
  })

  it('gives a Directory a wedge by its share of Files', () => {
    const l = layoutAt(A)
    // Ordered by Path: README.md, docs, src, a quarter, a quarter and a half of the circle.
    const angle = (path: string) => (Math.atan2(pos(l, path).x!, -pos(l, path).y!) + 2 * Math.PI) % (2 * Math.PI)
    expect(angle('README.md')).toBeCloseTo(Math.PI / 4)
    expect(angle('docs')).toBeCloseTo((3 * Math.PI) / 4)
    expect(angle('src')).toBeCloseTo((3 * Math.PI) / 2)
  })

  it('omits what is not alive', () => {
    expect(layoutAt(at('src/a.ts')).paths).not.toContain('docs')
  })

  it('indexes Directories first, each after its parent, then Files', () => {
    const l = layoutAt(at('a/b/c/x.ts', 'y.ts', 'a/z.ts'))
    expect(l.paths.slice(0, l.directories)).toEqual(['', 'a', 'a/b', 'a/b/c'])
    expect(l.paths.slice(l.directories).sort()).toEqual(['a/b/c/x.ts', 'a/z.ts', 'y.ts'])
  })
})

describe('Motion', () => {
  const B = [...A, { id: 9, path: 'src/new.ts' }]
  /** Where every Node rests once the tween is over. */
  const settled = (m: Motion) => ({ ...m.layout, xy: m.at(1e9).slice() })
  /** Where `path` is shown at `now`. */
  const shown = (m: Motion, path: string, now: number) => pos(m.layout, path, m.at(now))

  it('shows a Commit the same way whichever Commit it came from', () => {
    const direct = new Motion()
    direct.go(A, 0)
    const detour = new Motion()
    detour.go(B, 0)
    detour.go(at('x/y'), 10)
    detour.go(A, 20)
    expect(settled(detour)).toEqual(settled(direct))
  })

  it('starts a new File at its parent and a Move at the old place', () => {
    const m = new Motion()
    m.go(A, 0)
    const before = settled(m)
    m.go(B, 1000)
    expect(shown(m, 'src/new.ts', 1000)).toEqual(pos(before, 'src'))
    const moved = A.map((f) => (f.id === 2 ? { id: 2, path: 'src/x.md' } : f))
    const old = pos(settled(m), 'docs/x.md')
    m.go(moved, 2000)
    expect(shown(m, 'src/x.md', 2000)).toEqual(old)
  })

  it('starts a new Directory, and the Files in it, at its parent', () => {
    const m = new Motion()
    m.go(A, 0)
    const root = pos(settled(m), '')
    const src = pos(settled(m), 'src')
    m.go([...A, { id: 7, path: 'lib/deep/z.ts' }, { id: 8, path: 'src/util/u.ts' }], 1000)
    for (const path of ['lib', 'lib/deep', 'lib/deep/z.ts']) expect(shown(m, path, 1000)).toEqual(root)
    for (const path of ['src/util', 'src/util/u.ts']) expect(shown(m, path, 1000)).toEqual(src)
  })

  it('starts a File moved into a new Directory at its old place', () => {
    const m = new Motion()
    m.go(A, 0)
    const old = pos(settled(m), 'src/a.ts')
    m.go(A.map((f) => (f.id === 0 ? { id: 0, path: 'lib/a.ts' } : f)), 1000)
    expect(shown(m, 'lib/a.ts', 1000)).toEqual(old)
  })

  it('tweens from where a Node is shown mid-tween', () => {
    const m = new Motion()
    m.go(A, 0)
    m.go(B, 1000)
    const mid = shown(m, 'src/a.ts', 1100)
    m.go(A, 1100)
    expect(shown(m, 'src/a.ts', 1100)).toEqual(mid)
  })

  it('reaches the new layout after the tween', () => {
    const m = new Motion()
    m.go(A, 0)
    m.go(B, 100)
    expect(m.moving(100)).toBe(true)
    expect(m.moving(1000)).toBe(false)
    expect(settled(m)).toEqual(layoutAt(B))
  })
})
