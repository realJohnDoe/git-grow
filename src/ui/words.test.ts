import { describe, expect, it } from 'vitest'
import { directoryOf, headlineText, matching, parentOf, periodText, personColor, namePieces, nameAndEmail, shortPath, slotLines, subText, tapSelect, touches } from './words.ts'

const author = (name: string) => ({ email: `${name}@x`, name })
const top = [author('a'), author('b'), author('c')]

describe('personColor', () => {
  const colors = new Map([['a@x', '#aaaa00'], ['b@x', '#bbbb00'], ['c@x', '#cccc00'], ['d@x', '#dddd00']])
  it('gives the top three their own colours, whatever their order and whoever is selected', () => {
    expect(top.map((a) => personColor(a.email, top, colors))).toEqual(['#aaaa00', '#bbbb00', '#cccc00'])
    expect(personColor('a@x', [author('d'), author('a')], colors)).toBe('#aaaa00')
    expect(personColor('a@x', top, colors, 'a@x')).toBe('#aaaa00')
  })
  it('gives everyone else grey, and white once selected', () => {
    expect(personColor('d@x', top, colors)).toBe('#8a99ab')
    expect(personColor('d@x', top, colors, 'd@x')).toBe('#f2f6fa')
  })
})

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

describe('taps', () => {
  it('a File in the tree stands for its Directory', () => {
    expect(directoryOf('docs/a/b.rst', true)).toBe('docs/a')
    expect(directoryOf('README', true)).toBe('')
    expect(directoryOf('docs/a', false)).toBe('docs/a')
  })

  const one = { path: 'docs/a.rst', file: true }
  const two = { path: 'docs/b.rst', file: true }

  it('keeps the Directory through taps on its Files in turn', () => {
    const first = tapSelect(one, undefined)
    expect(first).toEqual({ path: 'docs', last: 'docs/a.rst' })
    expect(tapSelect(two, first.last)).toEqual({ path: 'docs', last: 'docs/b.rst' })
  })
  it('clears on a second tap on the same Node, and on no Node', () => {
    expect(tapSelect(one, 'docs/a.rst')).toEqual({ path: '' })
    expect(tapSelect(undefined, 'docs/a.rst')).toEqual({ path: '' })
  })
  it('keeps a Directory picked in the lists on the first tap, when no Node is remembered', () => {
    expect(tapSelect(one, undefined).path).toBe('docs')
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

describe('touches', () => {
  it('flashes the row of a changed File, and of the Directories it is under, by whole segments', () => {
    const changed = ['src/flask/app.py', 'docs']
    expect(['src', 'src/flask', 'src/flask/app.py', 'docs'].filter((row) => touches(changed, row))).toHaveLength(4)
    expect(['sr', 'src/flask/app', 'tests', '..'].filter((row) => touches(changed, row))).toEqual([])
  })
})
