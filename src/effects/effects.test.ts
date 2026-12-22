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
  ['gone', { x: 1, y: 1 }],
  ['gone/b.txt', { x: 2, y: 2 }],
])
const places: Places = {
  origin: (path) => (path === 'moved.txt' ? { x: 5, y: 5 } : undefined),
  last: (path) => died.get(path),
  appeared: () => ['new'],
  vanished: () => ['gone'],
}

describe('Effects', () => {
  it('plays all four kinds of one Commit, on Files and on Directories', () => {
    const fx = new Effects()
    fx.start(changes, places, 0)
    const summary = fx.list.map((e) => `${e.kind}:${e.directory ? 'dir' : 'file'}:${e.path}`)
    expect(summary).toEqual([
      'added:file:new/a.txt',
      'modified:file:m.txt',
      'deleted:file:gone/b.txt',
      'moved:file:moved.txt',
      'added:dir:new',
      'deleted:dir:gone',
    ])
    expect(fx.list[2]!.at).toEqual({ x: 2, y: 2 })
    expect(fx.list[3]!.at).toEqual({ x: 5, y: 5 })
  })

  it('skips a deleted Node that was never shown, as after a jump', () => {
    const fx = new Effects()
    fx.start(changes, { ...places, last: () => undefined }, 0)
    expect(fx.list.map((e) => e.path)).not.toContain('gone/b.txt')
    expect(fx.list.map((e) => e.path)).not.toContain('gone')
  })

  it('drops each effect once its duration has passed', () => {
    const fx = new Effects()
    fx.start(changes, { ...places, appeared: () => [], vanished: () => [] }, 1000)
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
