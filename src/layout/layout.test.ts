import { describe, expect, it } from 'vitest'
import type { HistoryFileEntry } from '../history'
import { layoutAt, RING } from './index.ts'
import { Motion } from './motion.ts'

const at = (...paths: string[]): HistoryFileEntry[] => paths.map((path, id) => ({ id, path }))
const A = at('src/a.ts', 'src/b.ts', 'docs/x.md', 'README.md')

describe('layoutAt', () => {
  it('places the Root at the center and rings by depth', () => {
    const p = layoutAt(A)
    const r = (path: string) => Math.hypot(p.get(path)!.x, p.get(path)!.y)
    expect(p.get('')).toEqual({ x: 0, y: 0 })
    expect(r('src')).toBeCloseTo(RING)
    expect(r('src/a.ts')).toBeCloseTo(2 * RING)
  })

  it('depends only on the Paths, not their order', () => {
    expect(layoutAt([...A].reverse())).toEqual(layoutAt(A))
  })

  it('gives a Directory a wedge by its share of Files', () => {
    const p = layoutAt(A)
    // Ordered by Path: README.md, docs, src, a quarter, a quarter and a half of the circle.
    const angle = (path: string) => (Math.atan2(p.get(path)!.x, -p.get(path)!.y) + 2 * Math.PI) % (2 * Math.PI)
    expect(angle('README.md')).toBeCloseTo(Math.PI / 4)
    expect(angle('docs')).toBeCloseTo((3 * Math.PI) / 4)
    expect(angle('src')).toBeCloseTo((3 * Math.PI) / 2)
  })

  it('omits what is not alive', () => {
    expect(layoutAt(at('src/a.ts')).has('docs')).toBe(false)
  })
})

describe('Motion', () => {
  const B = [...A, { id: 9, path: 'src/new.ts' }]
  const settled = (m: Motion) => m.at(1e9)

  it('shows a Commit the same way whichever Commit it came from', () => {
    const direct = new Motion()
    direct.go(A, 0)
    const detour = new Motion()
    detour.go(B, 0)
    detour.go(at('x/y'), 10)
    detour.go(A, 20)
    expect(settled(detour)).toEqual(settled(direct))
  })

  it('starts a new Node at its parent and a Move at the old place', () => {
    const m = new Motion()
    m.go(A, 0)
    const before = settled(m)
    m.go(B, 1000)
    expect(m.at(1000).get('src/new.ts')).toEqual(before.get('src'))
    const moved = A.map((f) => (f.id === 2 ? { id: 2, path: 'src/x.md' } : f))
    const old = settled(m).get('docs/x.md')
    m.go(moved, 2000)
    expect(m.at(2000).get('src/x.md')).toEqual(old)
  })

  it('reaches the new layout after the tween', () => {
    const m = new Motion()
    m.go(A, 0)
    m.go(B, 100)
    expect(m.moving(100)).toBe(true)
    expect(m.moving(1000)).toBe(false)
    expect(m.at(1000)).toEqual(layoutAt(B))
  })
})
