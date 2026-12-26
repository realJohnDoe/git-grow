import { describe, expect, it } from 'vitest'
import { headlineText, keepOrder, matching, parentOf, periodText, namePieces, nameAndEmail, rowLabel, shortPath, slotLines, subText, touches } from './words.ts'

const author = (name: string) => ({ email: `${name}@x`, name })
const top = [author('a'), author('b'), author('c')]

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
    expect(shortPath('src/flask/json', 'src/flask')).toBe('json')
    expect(shortPath('docs', 'src')).toBe('docs')
  })
  it('names a period by the years it touches', () => {
    expect(periodText({ from: Date.UTC(2017, 0, 1), to: Date.UTC(2018, 0, 1) })).toBe('2017')
    expect(periodText({ from: Date.UTC(2017, 5, 1), to: Date.UTC(2019, 5, 1) })).toBe('2017 to 2019')
  })
})

describe('words', () => {
  const h = { contributions: 200, people: 2, top: [{ author: top[0]!, contributions: 150 }, { author: top[1]!, contributions: 50 }], place: 'src/flask', busiestYear: 2013 }
  it('says who made what where', () => {
    expect(headlineText(h, { path: '', repo: 'flask' })).toBe('2 people made 200 contributions in flask')
    expect(headlineText(h, { path: '', repo: 'flask', period: { from: 0, to: 1 } })).toBe('2 people made 200 contributions in flask, 1970')
    expect(headlineText({ ...h, contributions: 1 }, { author: top[0]!, path: 'docs', repo: 'flask' })).toBe('a made 1 contribution in docs')
  })
  it('names the top two with their shares', () => {
    expect(subText(h, { path: '' })).toBe('Most by a (75%), then b (25%).')
    expect(subText({ ...h, top: [h.top[0]!] }, { path: '' })).toBe('All by a.')
  })
  it('names the place and busiest year of one person', () => {
    expect(subText(h, { author: top[0]!, path: 'src' })).toBe('Most in flask. Busiest year: 2013.')
    expect(subText({ ...h, contributions: 0 }, { path: '' })).toMatch(/^Nothing here/)
  })
  it('fits three one-line slots, where only names may be cut', () => {
    const text = (parts: { text: string }[]) => parts.map((p) => p.text).join('')
    const [big, where, detail] = slotLines(h, { path: '', repo: 'flask', period: { from: 0, to: 1 } })
    expect([big, text(where), text(detail)]).toEqual(['200 contributions', '2 people · flask · 1970', 'a 75% · b 25%'])
    expect(detail.filter((p) => p.name).map((p) => p.text)).toEqual(['a', 'b'])
    const [, mine, place] = slotLines(h, { author: top[0]!, path: 'src', repo: 'flask' })
    expect([text(mine), text(place)]).toEqual(['a · src', 'Most in flask · Busiest 2013'])
    expect(text(slotLines({ ...h, contributions: 0 }, { path: '', repo: 'flask' })[2])).toMatch(/^Nothing here/)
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
})

describe('touches', () => {
  it('flashes the row of a changed File, and of the Directories it is under, by whole segments', () => {
    const changed = ['src/flask/app.py', 'docs']
    expect(['src', 'src/flask', 'src/flask/app.py', 'docs'].filter((row) => touches(changed, row))).toHaveLength(4)
    expect(['sr', 'src/flask/app', 'tests', '..'].filter((row) => touches(changed, row))).toEqual([])
  })
})
