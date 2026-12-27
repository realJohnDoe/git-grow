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
  format: 1,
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
      ['README', 2, 2, 'dan'],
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
      expect(readme.heat).toBeCloseTo(inTree, 6)
    }
  })

  it('counts the Contributions of every month of a young repository', () => {
    expect(all.bars).toHaveLength(29)
    expect(all.bars[4]).toEqual({ from: Date.UTC(2010, 4, 1), to: Date.UTC(2010, 5, 1), count: 1 })
    expect(all.bars[28]).toMatchObject({ from: Date.UTC(2012, 4, 1), count: 1 })
  })

  it('splits by quarter from three years on', () => {
    const old = loadHistory({ format: 1, commits: [commit('2010-02-05', 'ann', [[0, 'added', 'a']]), commit('2013-06-01', 'ann', [[0, 'modified', 'a']])] })
    const { bars } = buildContributions(old).query({})
    expect(bars).toHaveLength(14)
    expect(bars[13]).toMatchObject({ from: Date.UTC(2013, 3, 1), to: Date.UTC(2013, 6, 1), count: 1 })
  })

  it('counts the headline', () => {
    expect(all.headline).toEqual({ contributions: 6, people: 4, bots: 0, busiestYear: 2010 })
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
    expect(got.headline).toEqual({ contributions: 1, people: 1, bots: 0, busiestYear: undefined })
    expect(names(got.people)).toEqual(['cat', 'bob', 'ann'])
    // src/flask did not exist yet at the end of 2010, so nothing is directly under it.
    expect(got.places).toEqual([])
    expect(places({ author: 'ann@x.org', period: year(2010) })[0]).toEqual(['README', 1, 1, 'ann'])
    expect(got.bars.map((b) => b.count).reduce((a, b) => a + b)).toBe(2)
  })
})

describe('a selection with no Contributions', () => {
  it('is empty, with every bar at zero', () => {
    const got = q.query({ author: 'dan@x.org', path: 'docs' })
    expect(got.headline).toEqual({ contributions: 0, people: 0, bots: 0, busiestYear: undefined })
    expect(got.places).toEqual([])
    expect(got.bars.every((b) => b.count === 0)).toBe(true)
    expect(q.query({ period: year(1999) }).people).toEqual([])
  })

  it('works on an empty History', () => {
    expect(buildContributions(loadHistory({ format: 1, commits: [] })).query({})).toMatchObject({ people: [], places: [], bars: [] })
  })
})

describe('finding by name', () => {
  const find = (text: string, s: Parameters<typeof q.find>[1] = {}) => q.find(text, s).map((f) => [f.path, f.contributions])

  it('finds Files and Directories at any depth by their own name, ignoring case, also in a chain of lone Directories', () => {
    expect(find('APP')).toEqual([['src/flask/app.py', 3]])
    expect(find('flask')).toEqual([['src/flask', 4], ['flaskr', 1]])
    expect(find('src')).toEqual([['src', 4]])
    expect(find('nothing')).toEqual([])
  })

  it('goes by the whole Path if the text has a slash', () => {
    expect(find('src/fl')).toEqual([['src/flask', 4], ['src/flask/app.py', 3], ['src/flask/cli.py', 1]])
    expect(find('api/')).toEqual([['docs/api', 2], ['docs/api/a.rst', 2]])
  })

  it('looks only below the Path, at what is there at the end of the period', () => {
    expect(find('a', { path: 'src/flask' })).toEqual([['src/flask/app.py', 3]])
    expect(find('flask', { path: 'src/flask' })).toEqual([])
    expect(find('app', { period: year(2010) })).toEqual([['flask/app.py', 2]])
    expect(find('cli', { period: year(2010) })).toEqual([])
  })

  it('also finds what the Author did nothing in, last', () => {
    expect(find('.py', { author: 'cat@x.org' })).toEqual([['src/flask/cli.py', 1], ['flaskr/x.py', 0], ['src/flask/app.py', 0]])
  })

  it('has the numbers and the order of the places', () => {
    const everywhere = { from: Date.UTC(2010, 0, 5), to: Date.UTC(2012, 3, 15) }
    for (const author of [undefined, 'ann@x.org']) for (const path of ['', 'docs/api', 'src/flask']) for (const period of [undefined, year(2010), everywhere]) {
      const { places } = q.query({ author, path, period })
      const listed = q.find('', { author, path, period }).filter((f) => places.some((p) => p.path === f.path))
      expect(listed.map((f) => [f.path, f.kind, f.contributions])).toEqual(places.map((p) => [p.path, p.kind, p.contributions]))
      listed.forEach((f, i) => expect(f.heat).toBeCloseTo(places[i]!.heat, 9))
    }
  })
})

describe('two Authors who share a name', () => {
  const by = (date: string, email: string, name: string, file: number, path: string) => ({ ...commit(date, name, [[file, 'added', path]]), email })
  const twins = buildContributions(
    loadHistory({ format: 1, commits: [by('2010-01-01', 'ann@x.org', 'Ann', 0, 'a/f'), by('2011-01-01', 'ann@y.org', 'Ann', 1, 'b/f'), by('2012-01-01', 'bob@x.org', 'Bob', 2, 'b/g')] }),
  )

  it('are told apart by their email, in every selection, and nobody else', () => {
    expect(names(twins.query({}).people)).toEqual(['Bob', 'Ann (ann@y.org)', 'Ann (ann@x.org)'])
    expect(names(twins.query({ path: 'a' }).people)).toEqual(['Ann (ann@x.org)'])
    expect(twins.author('ann@y.org').name).toBe('Ann (ann@y.org)')
  })

  it('are in a link by their email, and nobody else', () => {
    expect(['ann@x.org', 'ann@y.org', 'bob@x.org'].map(twins.linkName)).toEqual(['ann@x.org', 'ann@y.org', 'Bob'])
    for (const email of ['ann@x.org', 'ann@y.org', 'bob@x.org']) expect(twins.linked(twins.linkName(email))?.email).toBe(email)
    // An old link by a name that has become ambiguous must not open one of them.
    expect(twins.linked('Ann')).toBeUndefined()
    expect(twins.linked('Eve')).toBeUndefined()
  })
})

describe('agents and bots', () => {
  const by = (day: string, email: string, name: string, files: number[]) => ({ hash: day, date: `2020-01-${day}T00:00:00Z`, email, name, files })
  const onMain = (day: string, email: string, name: string, files: number[], merged?: ReturnType<typeof by>[]) => ({
    ...by(day, email, name, files),
    changes: files.map((file) => ({ file, kind: 'added', path: `d${file}/f` })),
    merged,
  })
  const claude = ['noreply@anthropic.com', 'Claude'] as const
  const bot = ['bot@x.org', 'dependabot[bot]'] as const
  const mixed = loadHistory({
    format: 1,
    commits: [
      onMain('01', 'bob@x.org', 'Bob', [0]),
      // Claude with Bob's address, which must not become Bob's work or name.
      onMain('10', 'bob@x.org', 'Claude', [1]),
      // Ann only merges, and once fixes a File in the merge.
      onMain('12', 'ann@x.org', 'Ann', [2, 3, 4], [by('11', ...claude, [2]), by('09', 'bob@x.org', 'Claude', [3])]),
      onMain('14', 'eve@x.org', 'Eve', [5, 6], [by('13', ...claude, [5]), by('08', ...bot, [6]), by('07', 'paroz@x.org', 'Claude Paroz', [6])]),
      onMain('16', ...claude, [7], [by('15', ...claude, [7])]),
      onMain('18', ...bot, [8], [by('17', ...claude, [8])]),
      onMain('20', ...bot, [6]),
    ],
  })
  const m = buildContributions(mixed)
  const { headline, people, places } = m.query({})

  it("count an agent's work for the person who merged it, on its own date", () => {
    expect(mixed.contributions.filter((c) => c.agent).map((c) => [c.name, c.agent, c.date.getUTCDate(), c.files])).toEqual([
      ['Ann', 'Claude', 9, [3]],
      ['Ann', 'Claude', 11, [2]],
      ['Eve', 'Claude', 13, [5]],
    ])
    const ann = people.find((p) => p.author.name === 'Ann')!
    expect([ann.author.email, ann.contributions, ann.agents]).toEqual(['ann@x.org', 3, [{ name: 'Claude', contributions: 2 }]])
    // Only a merger, but an Author like any other.
    expect(m.linked('Eve')?.email).toBe('eve@x.org')
  })

  it('leave it under the agent when no person merged it, whatever its address', () => {
    expect(people.map((p) => [p.author.name, p.author.bot, p.contributions])).toEqual([
      ['Ann', false, 3],
      ['Eve', false, 1],
      ['Claude Paroz', false, 1],
      ['Bob', false, 1],
      ['Claude', true, 3],
      ['dependabot[bot]', true, 2],
    ])
    expect(people.reduce((n, p) => n + p.contributions, 0)).toBe(mixed.contributions.length)
  })

  it('counts bots apart from people, and names one for a place only without a person', () => {
    expect(headline).toMatchObject({ contributions: 11, people: 4, bots: 2 })
    expect(places.find((p) => p.path === 'd6')).toMatchObject({ people: 1, bots: 1, top: { name: 'Claude Paroz' } })
    expect(places.find((p) => p.path === 'd7')).toMatchObject({ people: 0, bots: 1, top: { name: 'Claude' } })
  })
})
