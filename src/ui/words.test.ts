import { describe, expect, it } from 'vitest'
import { buildContributions, type Answer } from '../contributions'
import { loadHistory } from '../history'
import { headlineText, keepOrder, lastPart, matching, parentOf, periodText, namePieces, nameAndEmail, rowLabel, shortName, shortPath, slotLines, subText, touches } from './words.ts'

describe('namePieces', () => {
  it('keeps the domain of a shared name apart, and leaves other names whole', () => {
    expect(namePieces('Ann (ann@x.org)')).toEqual(['Ann', ' (ann', '@x.org)'])
    expect(namePieces('Ann (Smith)')).toEqual(['Ann (Smith)'])
  })
})

describe('nameAndEmail', () => {
  it('splits a shared name from its email, and leaves other names whole', () => {
    expect(nameAndEmail('Ann (ann@x.org)')).toEqual({ name: 'Ann', email: 'ann@x.org' })
    expect(nameAndEmail('Ann (Smith)')).toEqual({ name: 'Ann (Smith)' })
  })
})

describe('rowLabel', () => {
  it('gives the Contributions with the word, and a Directory without its slash', () => {
    expect(rowLabel('packages/', 3042, '210 people, lately Ann (ann@x.org)')).toBe('packages, 3,042 contributions, 210 people, lately Ann (ann@x.org)')
    expect(rowLabel('Ann', 1, 'ann@x.org')).toBe('Ann, 1 contribution, ann@x.org')
  })
})

describe('paths and dates', () => {
  it('finds parents and short names', () => {
    expect(parentOf('src/flask')).toBe('src')
    expect(parentOf('src')).toBe('')
    expect([lastPart('src/flask'), lastPart('src'), lastPart('')]).toEqual(['flask', 'src', ''])
    expect(shortPath('src/flask/json', 'src/flask')).toBe('json')
    expect(shortPath('docs', 'src')).toBe('docs')
  })
  it('names a period by the years it touches', () => {
    expect(periodText({ from: Date.UTC(2017, 0, 1), to: Date.UTC(2018, 0, 1) })).toBe('2017')
    expect(periodText({ from: Date.UTC(2017, 5, 1), to: Date.UTC(2019, 5, 1) })).toBe('2017 to 2019')
  })
})

describe('words', () => {
  const [ann, bob, cat] = [{ name: 'Ann' }, { name: 'Bob (bob@x.org)', tag: 'bob' }, { name: 'Cat' }].map((a) => ({ email: a.name, bot: false, ...a }))
  // Highest Heat first, which is not the order of the Contributions.
  const answer = {
    headline: { contributions: 200, people: 3, bots: 0, busiestYear: 2013 },
    people: [ann, bob, cat].map((author) => ({ author })),
    places: [{ path: 'src/flask' }, { path: 'docs' }],
  } as Answer
  const none = { ...answer, headline: { contributions: 0, people: 0, bots: 0 }, places: [] }
  const all = { path: '', repo: 'flask' }
  const period = { from: Date.UTC(2020, 5, 1), to: Date.UTC(2021, 3, 1) }
  const lines = (...asked: Parameters<typeof slotLines>) => slotLines(...asked).map((parts) => parts.map((p) => p.text).join(''))

  it('names the first people and the first place of the lists, then the totals', () => {
    expect(headlineText(answer, all)).toBe('Last active: Ann and Bob (bob@x.org). Last active place: src/flask.')
    expect(headlineText({ ...answer, people: answer.people.slice(0, 1) }, { ...all, path: 'src' })).toBe('Last active: Ann. Last active place: flask.')
    expect(headlineText({ ...answer, places: [] }, { ...all, path: 'README' })).toBe('Last active: Ann and Bob (bob@x.org).')
    expect(subText(answer, all)).toBe('3 people made 200 contributions in flask.')
  })
  it('says when a period ends, by its last moment', () => {
    expect(headlineText(answer, { ...all, period })).toBe('Last active up to Mar 2021: Ann and Bob (bob@x.org). Last active place: src/flask.')
    expect(headlineText(answer, { ...all, author: cat, period })).toBe('Up to Mar 2021, Cat was last active in src/flask')
    expect(subText(answer, { ...all, period })).toBe('3 people made 200 contributions in flask, 2020 to 2021.')
  })
  it('says where one person was last active, then their total and busiest year', () => {
    expect(headlineText(answer, { ...all, author: cat, path: 'src' })).toBe('Cat was last active in flask')
    expect(headlineText({ ...answer, places: [] }, { ...all, author: cat })).toBe('Cat was last active in flask')
    expect(subText(answer, { ...all, author: cat, path: 'src' })).toBe('200 contributions in src. Busiest year: 2013.')
  })
  it('names people only, and counts bots apart', () => {
    const bot = { author: { email: 'b', name: 'x[bot]', bot: true } } as Answer['people'][number]
    const mixed = { ...answer, headline: { ...answer.headline, people: 1, bots: 2 }, people: [...answer.people.slice(0, 1), bot] }
    expect(headlineText(mixed, all)).toBe('Last active: Ann. Last active place: src/flask.')
    expect(subText(mixed, all)).toBe('1 person and 2 bots made 200 contributions in flask.')
    expect(lines(mixed, all)).toEqual(['Ann', 'Last active · src/flask', '1 person · 2 bots · 200 contributions'])
    const only = { ...answer, headline: { ...answer.headline, people: 0, bots: 1 }, people: [bot] }
    expect(headlineText(only, { ...all, period })).toBe('Only bots were active up to Mar 2021. Last active place: src/flask.')
    expect(subText(only, all)).toBe('1 bot made 200 contributions in flask.')
    expect(lines(only, all)[0]).toBe('Only bots')
  })
  it("says how much of the selected Author's work was with an agent", () => {
    const helped = { ...answer, people: answer.people.map((p) => ({ ...p, agents: [{ name: 'Claude', contributions: 1916 }] })) }
    expect(subText(helped, { ...all, author: cat })).toBe('200 contributions in flask, 1,916 with Claude. Busiest year: 2013.')
    expect(lines(helped, { ...all, author: cat })[2]).toBe('200 contributions, 1,916 with Claude · Busiest 2013')
    expect(subText(helped, all)).not.toContain('Claude')
  })
  it('says when there is nothing', () => {
    expect(headlineText(none, all)).toBe('0 people made 0 contributions in flask')
    expect(headlineText(none, { ...all, author: cat })).toBe('Cat made 0 contributions in flask')
    expect(subText(none, all)).toMatch(/^Nothing here/)
    expect(lines(none, { ...all, author: cat })).toEqual(['Cat', 'Nothing here. Clear a choice to see more.', '0 contributions'])
    expect(lines(none, { ...all, path: 'src' })).toEqual(['Nobody', 'src', 'Nothing here. Clear a choice to see more.'])
  })
  it('tells a shared name apart on a phone by what differs in the email, as one piece', () => {
    const twins = buildContributions(
      loadHistory({ format: 1, commits: ['david@x.org', '42+luzar.david@x.org', 'david@y.org'].map((email, i) => ({ hash: email, date: `201${i}-01-01T00:00:00Z`, email, name: 'David', changes: [{ file: i, kind: 'added' as const, path: `f${i}` }] })) }),
    )
    const [x, local, y] = ['david@x.org', '42+luzar.david@x.org', 'david@y.org'].map(twins.author)
    expect([x, local, y].map((a) => shortName(a!))).toEqual([
      { name: 'David', tag: 'x.org' },
      { name: 'David', tag: 'luzar.david' },
      { name: 'David', tag: 'y.org' },
    ])
    expect(lines({ ...answer, people: [{ author: local }, { author: y }] } as Answer, all)[0]).toBe('David (luzar.david) and David (y.org)')
    expect(lines(none, { ...all, author: local })[0]).toBe('David (luzar.david)')
  })
  it('fits three one-line slots, where only names may be cut', () => {
    expect(lines(answer, all)).toEqual(['Ann and Bob (bob)', 'Last active · src/flask', '3 people · 200 contributions'])
    expect(lines(answer, { ...all, period })[1]).toBe('Last active up to Mar 2021 · src/flask')
    expect(lines(answer, { ...all, author: cat })).toEqual(['Cat', 'Last active · src/flask', '200 contributions · Busiest 2013'])
    expect(slotLines(answer, all).flat().filter((p) => p.name).map((p) => p.text)).toEqual(['Ann', 'Bob (bob)', 'src/flask'])
  })
  it('has the selected Path and its last Change in those slots', () => {
    expect(lines(answer, { ...all, path: 'src', period, changed: '2021-03-01' })).toEqual(['Ann and Bob (bob)', 'src', 'Changed 2021-03-01 · 200 contributions'])
    expect(lines(answer, { ...all, path: 'src', author: cat })).toEqual(['Cat', 'src', '200 contributions'])
  })
})

describe('matching', () => {
  const rows = [{ name: 'Up to everything', up: true }, { name: 'Ada Lovelace' }, { name: 'src/' }]
  it('keeps the names containing the text, ignoring case, and the row that leads up', () => {
    expect(matching(rows, 'LOVE')).toEqual(rows.slice(0, 2))
    expect(matching(rows, 'nobody')).toEqual(rows.slice(0, 1))
    expect(matching(rows, '')).toBe(rows)
  })
})

describe('keepOrder', () => {
  const row = (key: string, n = 1) => ({ key, n, pick: () => key })
  it('keeps the places with new numbers, keeps a row that is gone unpickable, and adds new ones at the end', () => {
    const next = keepOrder([row('a'), row('b'), row('c')], [row('d'), row('c', 2), row('a', 2)])
    expect(next.map((r) => [r.key, r.n, r.gone ?? false])).toEqual([['a', 2, false], ['b', 1, true], ['c', 2, false], ['d', 1, false]])
    expect(next[1]!.pick()).toBeUndefined()
    expect(keepOrder(next, [row('b', 3)])[1]!.gone).toBeUndefined()
  })
  it('adds a new person before the bots', () => {
    const bot = { ...row('x'), bot: true }
    expect(keepOrder([row('a'), bot], [row('b'), row('a'), bot]).map((r) => r.key)).toEqual(['a', 'b', 'x'])
  })
})

describe('touches', () => {
  it('flashes the row of a changed File, and of the Directories it is under, by whole segments', () => {
    const changed = ['src/flask/app.py', 'docs']
    expect(['src', 'src/flask', 'src/flask/app.py', 'docs'].filter((row) => touches(changed, row))).toHaveLength(4)
    expect(['sr', 'src/flask/app', 'tests', '..'].filter((row) => touches(changed, row))).toEqual([])
  })
})
