import { describe, expect, it } from 'vitest'
import { buildHeat } from '../heat/index.ts'
import { loadHistory } from '../history/index.ts'
import { authorColor, lastCommits, placeAuthors } from './index.ts'

const DAY = 86_400_000
const t0 = Date.UTC(2024, 0, 1)
const commit = (days: number, email: string, path: string) => ({
  hash: `c${days}`,
  date: new Date(t0 + days * DAY).toISOString(),
  email,
  name: email.split('@')[0]!,
  changes: [{ file: days, kind: 'added', path }],
})
const history = loadHistory({
  commits: [commit(0, 'a@x.org', 'right/a.ts'), commit(1, 'b@x.org', 'left/b.ts'), commit(2, 'a@x.org', 'right/c.ts')],
})
const heat = buildHeat(history)
const shown = new Map([
  ['right/a.ts', { x: 80, y: 0 }],
  ['right/c.ts', { x: 80, y: 10 }],
  ['left/b.ts', { x: -80, y: 0 }],
])

describe('authorColor', () => {
  it('is the same for the same email and differs between emails', () => {
    expect(authorColor('a@x.org')).toBe(authorColor('a@x.org'))
    expect(authorColor('a@x.org')).not.toBe(authorColor('b@x.org'))
  })
})

describe('lastCommits', () => {
  it('finds each Author\'s latest Commit up to an index', () => {
    expect([...lastCommits(history, 2)]).toEqual([['a@x.org', 2], ['b@x.org', 1]])
    expect([...lastCommits(history, 1)]).toEqual([['a@x.org', 0], ['b@x.org', 1]])
  })
})

describe('placeAuthors', () => {
  const marks = (time: number, index = 2) => placeAuthors(history, heat, lastCommits(history, index), shown, time)

  it('puts each Author outside the tree, on the side of the Files they changed', () => {
    const [a, b] = ['a@x.org', 'b@x.org'].map((e) => marks(t0 + 2 * DAY).find((m) => m.email === e)!)
    expect(a!.x).toBeGreaterThan(80)
    expect(b!.x).toBeLessThan(-80)
  })

  it('fades an Author out as they go cold', () => {
    const early = marks(t0 + 2 * DAY).find((m) => m.email === 'b@x.org')!
    const late = marks(t0 + 200 * DAY).find((m) => m.email === 'b@x.org')!
    expect(late.alpha).toBeLessThan(early.alpha)
    expect(marks(t0 + 2000 * DAY)).toEqual([])
  })

  it('keeps Authors facing the same way apart', () => {
    const same = new Map([['right/a.ts', { x: 80, y: 0 }], ['right/c.ts', { x: 80, y: 0 }], ['left/b.ts', { x: 80, y: 0 }]])
    const [p, q] = placeAuthors(history, heat, lastCommits(history, 2), same, t0 + 2 * DAY)
    expect(Math.hypot(p!.x - q!.x, p!.y - q!.y)).toBeGreaterThan(10)
  })
})
