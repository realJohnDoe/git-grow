import { readFileSync } from 'node:fs'
import { hierarchy, partition } from 'd3-hierarchy'
import { describe, expect, it } from 'vitest'
import { loadHistory, type HistoryFileEntry } from '../history/index.ts'
import { buildLayouts, RING, type Layout } from './index.ts'
import { Motion } from './motion.ts'

const at = (...paths: string[]): HistoryFileEntry[] => paths.map((path, id) => ({ id, path }))
const A = at('src/a.ts', 'src/b.ts', 'docs/x.md', 'README.md')

/** The layout of `files` in a history that never had another Path. */
const layoutAt = (files: HistoryFileEntry[]) => buildLayouts(files.map((f) => f.path))(files)

interface Item {
  path: string
  file: boolean
  children: Item[]
}

/** The same layout worked out the plain way, by d3 from the tree of `files` alone. */
function referenceAt(files: HistoryFileEntry[]) {
  const items = new Map<string, Item>([['', { path: '', file: false, children: [] }]])
  const add = (path: string, file: boolean): Item => {
    let item = items.get(path)
    if (!item) {
      item = { path, file, children: [] }
      items.set(path, item)
      add(path.slice(0, Math.max(0, path.lastIndexOf('/'))), false).children.push(item)
    }
    return item
  }
  for (const f of files) add(f.path, true)

  const root = hierarchy(items.get('')!, (i) => i.children)
    .sum((i) => (i.file ? 1 : 0))
    .sort((a, b) => (a.data.path < b.data.path ? -1 : 1))
  const all = partition<Item>().size([2 * Math.PI, 1])(root).descendants()
  const directories = all.filter((n) => !n.data.file)
  const nodes = [...directories, ...all.filter((n) => n.data.file)]
  const ids = new Map(files.map((f) => [f.path, f.id]))
  const index = new Map(nodes.map((n, i) => [n, i]))
  return {
    paths: nodes.map((n) => n.data.path),
    directories: directories.length,
    parents: Int32Array.from(nodes, (n) => (n.parent ? index.get(n.parent)! : 0)),
    files: Int32Array.from(nodes, (n) => (n.data.file ? ids.get(n.data.path)! : -1)),
    xy: Float32Array.from(
      nodes.flatMap((n) => {
        const angle = (n.x0 + n.x1) / 2
        const r = RING * n.depth
        return [r * Math.sin(angle), -r * Math.cos(angle)]
      }),
    ),
    spans: Float32Array.from(nodes.flatMap((n) => [n.x0, n.x1])),
  }
}

/** A layout without its lookup, to compare. */
const plain = ({ paths, directories, parents, files, xy, spans }: Layout) => ({ paths, directories, parents, files, xy: xy.map((v) => v + 0), spans })

/** The Position of `path` in `xy`, indexed as `layout` is. */
const pos = (layout: Pick<Layout, 'paths' | 'xy'>, path: string, xy = layout.xy) => {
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
    expect(plain(layoutAt([...A].reverse()))).toEqual(plain(layoutAt(A)))
  })

  it('orders children by Path among their siblings, unlike a flat sort', () => {
    const files = at('a-b/x', 'a/x', 'a.ts', 'a/b-c/y', 'a/b/y', 'a/b.ts', 'B', 'ä/z')
    expect(plain(layoutAt(files))).toEqual(referenceAt(files))
    expect(layoutAt(files).paths.slice(0, 4)).toEqual(['', 'a', 'a-b', 'ä'])
  })

  it('takes a Path that is a File at one Commit and a Directory at another', () => {
    const [file, directory] = [at('a', 'b'), at('a/x', 'b')]
    const layouts = buildLayouts([...file, ...directory].map((f) => f.path))
    for (const files of [file, directory, file]) expect(plain(layouts(files))).toEqual(referenceAt(files))
  })

  it.each(['structra', 'django'])('equals the reference on Commits of %s, stepping and jumping', (name) => {
    const history = loadHistory(JSON.parse(readFileSync(`examples/${name}.history.json`, 'utf8')))
    const layouts = buildLayouts(history.paths())
    const last = history.commits.length - 1
    const jumps = [1, 0, 0.5, 0.2, 0.9, 0.35, 0.7].map((f) => Math.floor(f * last))
    for (const from of jumps)
      for (const i of [from, from - 1, from + 1]) {
        const files = history.filesAt(i)
        expect(plain(layouts(files)), `Commit ${i}`).toEqual(referenceAt(files))
      }
  })

  it('gives a Directory a wedge by its share of Files', () => {
    const l = layoutAt(A)
    // Ordered by Path: README.md, docs, src, a quarter, a quarter and a half of the circle.
    const angle = (path: string) => (Math.atan2(pos(l, path).x!, -pos(l, path).y!) + 2 * Math.PI) % (2 * Math.PI)
    expect(angle('README.md')).toBeCloseTo(Math.PI / 4)
    expect(angle('docs')).toBeCloseTo((3 * Math.PI) / 4)
    expect(angle('src')).toBeCloseTo((3 * Math.PI) / 2)
  })

  it('gives the smallest Box around the Nodes, the Root among them', () => {
    const { box, xy } = layoutAt(at('a/x', 'b'))
    // Two wedges of half the circle: `a` to the right, two rings out, and `b` to the left.
    expect(box.x1).toBeCloseTo(2 * RING)
    expect(box.x0).toBeCloseTo(-RING)
    expect(box.y0).toBeCloseTo(Math.min(...xy.filter((_, i) => i % 2 === 1)))
    expect(layoutAt([]).box).toEqual({ x0: 0, y0: 0, x1: 0, y1: 0 })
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
  const motion = () => new Motion(buildLayouts(['src/new.ts', 'src/x.md', 'lib/deep/z.ts', 'src/util/u.ts', 'lib/a.ts', 'x/y', ...A.map((f) => f.path)]))
  const B = [...A, { id: 9, path: 'src/new.ts' }]
  /** Where every Node rests once the tween is over. */
  const settled = (m: Motion) => ({ ...plain(m.layout), xy: m.at(1e9).slice() })
  /** Where `path` is shown at `now`. */
  const shown = (m: Motion, path: string, now: number) => pos(m.layout, path, m.at(now))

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
    const docs = pos(settled(m), 'docs')
    m.go(at('src/a.ts', 'src/util/u.ts'), 1000)
    expect(m.appeared()).toEqual(['src/util'])
    expect(m.vanished()).toEqual(['docs'])
    expect(m.last('docs')).toEqual(docs)
    expect(m.last('src/util')).toBeUndefined()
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

  it('keeps a Box around every Node, which glides to the new one', () => {
    const m = motion()
    m.go(A, 0)
    m.go([...B, { id: 7, path: 'lib/deep/z.ts' }], 1000)
    // Mid-tween, the outermost File is deleted.
    const before = m.box(1100)
    m.go(at('src/a.ts', 'src/b.ts'), 1100)
    expect(m.box(1100)).toEqual(before)
    for (const now of [1100, 1150, 1300, 1450]) {
      const { x0, y0, x1, y1 } = m.box(now)
      const xy = m.at(now)
      const xs = xy.filter((_, i) => i % 2 === 0)
      const ys = xy.filter((_, i) => i % 2 === 1)
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(x0 - 1e-4)
      expect(Math.max(...xs)).toBeLessThanOrEqual(x1 + 1e-4)
      expect(Math.min(...ys)).toBeGreaterThanOrEqual(y0 - 1e-4)
      expect(Math.max(...ys)).toBeLessThanOrEqual(y1 + 1e-4)
    }
    expect(m.box(2000)).toEqual(m.layout.box)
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
