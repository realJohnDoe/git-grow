import { describe, expect, it } from 'vitest'
import type { HistoryFileEntry } from '../history/index.ts'
import { buildLayouts, type Layout } from './index.ts'
import { Motion } from './motion.ts'

const at = (...paths: string[]): HistoryFileEntry[] => paths.map((path, id) => ({ id, path }))
const A = at('src/a.ts', 'src/b.ts', 'docs/x.md', 'README.md')

/** The layout of `files` made from nothing. */
const layoutAt = (files: HistoryFileEntry[]) => buildLayouts(files.map((f) => f.path))(files)

/** A layout without its lookup, to compare. */
const plain = ({ find, ...rest }: Layout) => ({ ...rest, found: rest.paths.map(find) })

/** The middle of the circle of `path` in `xy`, indexed as `layout` is. */
const pos = (layout: Pick<Layout, 'paths' | 'xy'>, path: string, xy = layout.xy) => {
  const i = layout.paths.indexOf(path)
  expect(i).toBeGreaterThanOrEqual(0)
  return { x: xy[2 * i], y: xy[2 * i + 1] }
}
const place = (layout: Layout, path: string) => ({ ...pos(layout, path), r: layout.radii[layout.find(path)] })

describe('Motion', () => {
  /** Every Path in these tests. */
  const PATHS = ['src/new.ts', 'src/x.md', 'lib/deep/z.ts', 'src/util/u.ts', 'lib/a.ts', 'x/y', ...Array.from({ length: 40 }, (_, i) => `src/util/${i}`), ...A.map((f) => f.path)]
  const motion = () => new Motion(buildLayouts(PATHS))
  const B = [...A, { id: 9, path: 'src/new.ts' }]
  /** Where every Node rests once the tween is over. */
  const settled = (m: Motion) => ({ ...plain(m.layout), xy: m.at(1e9).xy.slice(), radii: m.at(1e9).radii.slice() })
  /** Where `path` is shown at `now`. */
  const shown = (m: Motion, path: string, now: number) => pos(m.layout, path, m.at(now).xy)

  it('shows a Commit the same way whichever Commit it came from', () => {
    const direct = motion()
    direct.go(A, 0)
    const detour = motion()
    detour.go(B, 0)
    detour.go(at('x/y'), 10)
    detour.go(A, 20)
    expect(settled(detour)).toEqual(settled(direct))
  })

  it('starts a new File at its parent and a Move at the old place', () => {
    const m = motion()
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
    const m = motion()
    m.go(A, 0)
    const root = pos(settled(m), '')
    const src = pos(settled(m), 'src')
    m.go([...A, { id: 7, path: 'lib/deep/z.ts' }, { id: 8, path: 'src/util/u.ts' }], 1000)
    for (const path of ['lib', 'lib/deep', 'lib/deep/z.ts']) expect(shown(m, path, 1000)).toEqual(root)
    for (const path of ['src/util', 'src/util/u.ts']) expect(shown(m, path, 1000)).toEqual(src)
  })

  it('starts a File moved into a new Directory at its old place', () => {
    const m = motion()
    m.go(A, 0)
    const old = pos(settled(m), 'src/a.ts')
    m.go(A.map((f) => (f.id === 0 ? { id: 0, path: 'lib/a.ts' } : f)), 1000)
    expect(shown(m, 'lib/a.ts', 1000)).toEqual(old)
  })

  it('tells which Directories a Commit made and emptied, and where its Nodes were', () => {
    const m = motion()
    m.go(A, 0)
    const docs = place(m.layout, 'docs')
    const util = () => place(m.layout, 'src/util')
    m.go(at('src/a.ts', 'src/util/u.ts'), 1000)
    expect(m.appeared()).toEqual(['src/util'])
    expect(m.vanished()).toEqual(['docs'])
    expect(m.last('docs')).toEqual(docs)
    expect(m.last('src/util')).toBeUndefined()
    expect(m.end('src/util')).toEqual(util())
    expect(m.origin('docs')).toBeUndefined()
  })

  it('tweens from where a Node is shown mid-tween', () => {
    const m = motion()
    m.go(A, 0)
    m.go(B, 1000)
    const mid = shown(m, 'src/a.ts', 1100)
    m.go(A, 1100)
    expect(shown(m, 'src/a.ts', 1100)).toEqual(mid)
  })

  it('keeps every circle in that of its Directory while they glide and grow', () => {
    const m = motion()
    m.go(A, 0)
    m.go([...B, ...Array.from({ length: 40 }, (_, i) => ({ id: 10 + i, path: `src/util/${i}` }))], 1000)
    // Mid-tween, most of it is deleted again.
    const before = { box: { ...m.box(1100) }, src: m.last('src'), r: m.at(1100).radii[m.layout.find('src')] }
    m.go(at('src/a.ts', 'src/b.ts'), 1100)
    expect(m.box(1100)).toEqual(before.box)
    expect(m.at(1100).radii[m.layout.find('src')]).toBe(before.r)
    for (const now of [1100, 1150, 1300, 1450]) {
      const { xy, radii } = m.at(now)
      const { x0, x1, y0, y1 } = m.box(now)
      expect([x0, y0, x1, y1]).toEqual([-1, -1, 1, 1].map((side) => expect.closeTo(side * radii[0]!, 3)))
      for (let i = 1; i < radii.length; i++) {
        const p = m.layout.parents[i]!
        const d = Math.hypot(xy[2 * i]! - xy[2 * p]!, xy[2 * i + 1]! - xy[2 * p + 1]!)
        expect(d + radii[i]!).toBeLessThanOrEqual(radii[p]! + 0.01)
      }
    }
    expect(m.box(2000)).toEqual(m.layout.box)
  })

  it('has ended at once when it starts at -Infinity', () => {
    const m = motion()
    m.go(A, 0)
    m.go(B, -Infinity)
    expect(m.moving(10)).toBe(false)
    expect(m.at(10)).toEqual({ xy: layoutAt(B).xy, radii: layoutAt(B).radii })
  })

  it('reaches the new layout after the tween', () => {
    const m = motion()
    m.go(A, 0)
    m.go(B, 100)
    expect(m.moving(100)).toBe(true)
    expect(m.moving(1000)).toBe(false)
    expect(settled(m)).toEqual(plain(layoutAt(B)))
  })
})
