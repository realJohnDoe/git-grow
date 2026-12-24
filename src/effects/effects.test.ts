import { describe, expect, it } from 'vitest'
import type { HistoryChange } from '../history'
import { DURATION, Effects, progress, type Places } from './index.ts'

const changes: HistoryChange[] = [
  { file: 1, kind: 'added', path: 'new/a.txt' },
  { file: 2, kind: 'modified', path: 'm.txt' },
  { file: 3, kind: 'deleted', path: 'gone/b.txt' },
  { file: 4, kind: 'moved', path: 'moved.txt' },
]
const died = new Map([
  ['gone', { x: 1, y: 1, r: 8 }],
  ['gone/b.txt', { x: 2, y: 2, r: 5 }],
])
/** The radius of every Node that is there after the Commit. */
const radii = new Map([['', 100], ['new', 8], ['new/a.txt', 5], ['m.txt', 5], ['moved.txt', 5]])
const circleOf = (radii: Map<string, number>) => (path: string) => (radii.has(path) ? { x: 0, y: 0, r: radii.get(path)! } : undefined)
const all = () => true
const places: Places = {
  origin: (path) => (path === 'moved.txt' ? { x: 5, y: 5, r: 5 } : undefined),
  end: circleOf(radii),
  last: (path) => died.get(path),
  appeared: () => ['new'],
  vanished: () => ['gone'],
}

describe('Effects', () => {
  it('plays all four kinds of one Commit, on Files and on Directories', () => {
    const fx = new Effects()
    fx.start(changes, places, 0, all)
    const summary = fx.list.map((e) => `${e.kind}:${e.directory ? 'dir' : 'file'}:${e.path}`)
    expect(summary).toEqual([
      'added:file:new/a.txt',
      'modified:file:m.txt',
      'deleted:file:gone/b.txt',
      'moved:file:moved.txt',
      'added:dir:new',
      'deleted:dir:gone',
    ])
    expect(fx.list[2]!.at).toEqual({ x: 2, y: 2, r: 5 })
    expect(fx.list[3]!.at).toEqual({ x: 5, y: 5, r: 5 })
  })

  it('skips a deleted Node that was never shown, as after a jump', () => {
    const fx = new Effects()
    fx.start(changes, { ...places, last: () => undefined }, 0, all)
    expect(fx.list.map((e) => e.path)).not.toContain('gone/b.txt')
    expect(fx.list.map((e) => e.path)).not.toContain('gone')
  })

  it('rings the smallest drawn Directory around Changes too small to see, once', () => {
    const fx = new Effects()
    const inside = circleOf(new Map([['', 1000], ['a', 300], ['a/b', 60], ['a/b/c', 10], ['a/b/c/x', 5], ['a/y', 5], ['z', 5], ['d', 60], ['d/e', 10], ['d/e/v', 5]]))
    fx.start(
      [
        { file: 1, kind: 'modified', path: 'a/b/c/x' },
        { file: 2, kind: 'added', path: 'a/b/c/w' },
        { file: 3, kind: 'moved', path: 'a/y' },
        { file: 4, kind: 'deleted', path: 'a/b/gone/v' },
        // In no Directory but the Root.
        { file: 5, kind: 'modified', path: 'z' },
        { file: 6, kind: 'added', path: 'd/e/v' },
      ],
      {
        origin: inside,
        end: (path) => (path === 'a/b/c/w' ? inside('a/b/c/x') : inside(path)),
        last: circleOf(new Map([['a/b/gone/v', 5], ['a/b/gone', 10]])),
        appeared: () => ['d', 'd/e'],
        vanished: () => ['a/b/gone'],
      },
      0,
      ({ r }) => r > 20,
    )
    expect(fx.list.map((e) => `${e.kind}:${e.path}`)).toEqual(['modified:a/b', 'modified:a', 'added:d'])
    expect(fx.list.every((e) => e.directory)).toBe(true)
    // The rows of Where flash for what changed, not for what could be drawn.
    expect(fx.changed).toEqual(['a/b/c/x', 'a/b/c/w', 'a/y', 'a/b/gone/v', 'z', 'd/e/v', 'd', 'd/e', 'a/b/gone'])
  })

  it('drops each effect once its duration has passed', () => {
    const fx = new Effects()
    fx.start(changes, { ...places, appeared: () => [], vanished: () => [] }, 1000, all)
    expect(fx.live(1000 + DURATION.added)).toHaveLength(3)
    expect(fx.live(1000 + DURATION.moved)).toHaveLength(0)
  })

  it('reports progress from 0 to 1', () => {
    const e = { kind: 'modified', path: 'x', directory: false, start: 100 } as const
    expect(progress(e, 0)).toBe(0)
    expect(progress(e, 100 + DURATION.modified / 2)).toBe(0.5)
    expect(progress(e, 10_000)).toBe(1)
  })
})
