import { describe, expect, it } from 'vitest'
import { loadHistory } from '../history/index.ts'
import { buildHeat } from '../heat'
import { buildContributions } from './index.ts'

type Change = [file: number, kind: 'added' | 'modified' | 'deleted' | 'moved', path: string]
const commit = (date: string, who: string, changes: Change[]) => ({
  hash: date + who,
  date: `${date}T00:00:00Z`,
  email: `${who}@x.org`,
  name: who,
  changes: changes.map(([file, kind, path]) => ({ file, kind, path })),
})

const history = loadHistory({
  commits: [
    commit('2010-01-05', 'ann', [[0, 'added', 'flask/app.py'], [1, 'added', 'flaskr/x.py'], [2, 'added', 'README']]),
    commit('2010-05-05', 'bob', [[0, 'modified', 'flask/app.py'], [3, 'added', 'docs/api/a.rst']]),
    commit('2011-02-01', 'ann', [[0, 'moved', 'src/flask/app.py']]),
    {
      ...commit('2012-03-01', 'eve', [[4, 'added', 'src/flask/cli.py']]),
      merged: [{ hash: 'm', date: '2010-07-01T00:00:00Z', email: 'cat@x.org', name: 'cat', files: [4] }],
    },
    commit('2012-04-01', 'ann', [[3, 'modified', 'docs/api/a.rst']]),
    commit('2012-05-01', 'dan', [[2, 'modified', 'README']]),
  ],
})
const q = buildContributions(history)
const year = (y: number) => ({ from: Date.UTC(y, 0, 1), to: Date.UTC(y + 1, 0, 1) })
const names = (list: { author: { name: string } }[]) => list.map((p) => p.author.name)
const places = (s: Parameters<typeof q.query>[0]) => q.query(s).places.map((p) => [p.path, p.contributions, p.people, p.top.name])

describe('everything', () => {
  const all = q.query({})

  it('lists people by Heat with their counts, dates and main place', () => {
    // Dan has one Contribution and Ann three, but his is the last one.
    expect(names(all.people)).toEqual(['dan', 'ann', 'cat', 'bob'])
    expect(all.people[0]!.heat).toBeCloseTo(1)
    const ann = all.people[1]
    expect([ann!.contributions, ann!.first.getUTCFullYear(), ann!.last.getUTCFullYear(), ann!.place]).toEqual([3, 2010, 2012, 'src/flask'])
  })

  it('lists places, with a chain of lone Directories as one', () => {
    expect(places({})).toEqual([
      ['README', 2, 2, 'ann'],
      ['docs/api', 2, 2, 'ann'],
      ['src/flask', 4, 3, 'ann'],
      ['flaskr', 1, 1, 'ann'],
    ])
    expect(all.places[2]).toMatchObject({ kind: 'directory', files: 2 })
    expect(places({ path: 'src/flask' })).toEqual([
      ['src/flask/app.py', 3, 2, 'ann'],
      ['src/flask/cli.py', 1, 1, 'cat'],
    ])
  })

  it('gives a File the Heat it has in the tree, at the end of the period', () => {
    const heatOf = buildHeat(history, q)
    for (const author of [undefined, 'ann@x.org']) for (const period of [undefined, { from: Date.UTC(2010, 0, 5), to: Date.UTC(2012, 3, 15) }]) {
      const readme = q.query({ author, period }).places.find((p) => p.path === 'README')!
      const inTree = heatOf({ author, period })(2, period ? period.to - 1 : Date.UTC(2012, 4, 1))!
      expect(readme.heat).toBeCloseTo(inTree.heat, 6)
    }
  })

  it('splits every month of a young repository by the top three Authors and everyone else', () => {
    expect(all.top.map((a) => a.name)).toEqual(['dan', 'ann', 'cat'])
    expect(all.bars).toHaveLength(29)
    expect(all.bars[4]).toEqual({ from: Date.UTC(2010, 4, 1), to: Date.UTC(2010, 5, 1), counts: [0, 0, 0, 1], total: 1 })
    expect(all.bars[28]).toMatchObject({ from: Date.UTC(2012, 4, 1), counts: [1, 0, 0, 0] })
  })

  it('takes the top three from the top of the list, for the period and Directory, whichever Author is selected', () => {
    const top = (...args: Parameters<typeof q.query>) => q.query(...args).top.map((a) => a.name)
    expect(top({ path: 'src/flask', author: 'eve@x.org' })).toEqual(['ann', 'cat', 'bob'])
    expect(top({ period: year(2012) })).toEqual(['dan', 'ann'])
    expect(top({ period: year(1999) })).toEqual([])
  })

  it('orders the Authors for their colours by the top three of all time, then who is ever in it, then by Contributions', () => {
    // Of equal counts, the latest is hottest. Zoe is in it for the first Commits only, and Dan has more Contributions than her but never makes it.
    const days = ['zoe', 'ann', 'bob', 'cat', 'ann', 'bob', 'cat', 'ann', 'bob', 'cat', 'dan', 'dan']
    const history = loadHistory({ commits: days.map((who, i) => commit(`2010-01-${10 + i}`, who, [[i, 'added', `f${i}`]])) })
    expect(buildContributions(history).colorOrder).toEqual(['cat@x.org', 'bob@x.org', 'ann@x.org', 'zoe@x.org', 'dan@x.org'])
  })

  it('splits by quarter from three years on', () => {
    const old = loadHistory({ commits: [commit('2010-02-05', 'ann', [[0, 'added', 'a']]), commit('2013-06-01', 'ann', [[0, 'modified', 'a']])] })
    const { bars } = buildContributions(old).query({})
    expect(bars).toHaveLength(14)
    expect(bars[13]).toMatchObject({ from: Date.UTC(2013, 3, 1), to: Date.UTC(2013, 6, 1), total: 1 })
  })

  it('counts the headline', () => {
    expect(all.headline).toMatchObject({ contributions: 6, people: 4, place: 'src/flask', busiestYear: 2010 })
    expect(all.headline.top.map((t) => [t.author.name, t.contributions])).toEqual([['ann', 3], ['bob', 1]])
  })
})

describe('a Path that was moved', () => {
  it('has the work from before the move, at the old Path too, and not that of a longer name', () => {
    expect(q.query({ path: 'src/flask' }).headline).toMatchObject({ contributions: 4, people: 3 })
    expect(q.query({ path: 'flask' }).headline.contributions).toBe(2)
    expect(q.query({ path: 'src/flas' }).headline.contributions).toBe(0)
  })

  it('has it in a period before the move, by the Path at the last Commit', () => {
    expect(names(q.query({ path: 'src/flask', period: year(2010) }).people)).toEqual(['cat', 'bob', 'ann'])
  })
})

describe('combined selections', () => {
  it('keeps the people and bars apart from the choice they switch', () => {
    const got = q.query({ author: 'ann@x.org', path: 'src/flask', period: year(2010) })
    expect(got.headline).toEqual({ contributions: 1, people: 1, top: [{ author: { email: 'ann@x.org', name: 'ann' }, contributions: 1 }], place: undefined, busiestYear: undefined })
    expect(names(got.people)).toEqual(['cat', 'bob', 'ann'])
    // src/flask did not exist yet at the end of 2010, so nothing is directly under it.
    expect(got.places).toEqual([])
    expect(places({ author: 'ann@x.org', period: year(2010) })[0]).toEqual(['README', 1, 1, 'ann'])
    expect(got.bars.map((b) => b.total).reduce((a, b) => a + b)).toBe(4)
  })
})

describe('a selection with no Contributions', () => {
  it('is empty, with every bar at zero', () => {
    const got = q.query({ author: 'dan@x.org', path: 'docs' })
    expect(got.headline).toEqual({ contributions: 0, people: 0, top: [], place: undefined, busiestYear: undefined })
    expect(got.places).toEqual([])
    expect(got.bars.flatMap((b) => b.counts).every((n) => n === 0)).toBe(true)
    expect(q.query({ period: year(1999) }).people).toEqual([])
  })

  it('works on an empty History', () => {
    expect(buildContributions(loadHistory({ commits: [] })).query({})).toMatchObject({ people: [], places: [], bars: [] })
  })
})

describe('two Authors who share a name', () => {
  const by = (date: string, email: string, name: string, file: number, path: string) => ({ ...commit(date, name, [[file, 'added', path]]), email })
  const twins = buildContributions(
    loadHistory({ commits: [by('2010-01-01', 'ann@x.org', 'Ann', 0, 'a/f'), by('2011-01-01', 'ann@y.org', 'Ann', 1, 'b/f'), by('2012-01-01', 'bob@x.org', 'Bob', 2, 'b/g')] }),
  )

  it('are told apart by their email, in every selection, and nobody else', () => {
    expect(names(twins.query({}).people)).toEqual(['Bob', 'Ann (ann@y.org)', 'Ann (ann@x.org)'])
    expect(names(twins.query({ path: 'a' }).people)).toEqual(['Ann (ann@x.org)'])
    expect(twins.author('ann@y.org').name).toBe('Ann (ann@y.org)')
  })
})
