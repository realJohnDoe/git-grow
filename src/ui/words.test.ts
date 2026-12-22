import { describe, expect, it } from 'vitest'
import { afterPath, afterPeriod, afterPerson, directoryOf, headlineText, parentOf, periodText, personColor, shortPath, subText } from './words.ts'

const author = (name: string) => ({ email: `${name}@x`, name })
const top = [author('a'), author('b'), author('c')]

describe('personColor', () => {
  it('gives the top three their own colours', () => {
    expect(top.map((a) => personColor(a.email, top))).toEqual(['#338ced', '#d28e05', '#e24d8b'])
  })
  it('gives everyone else grey, and white once selected', () => {
    expect(personColor('d@x', top)).toBe('#8a99ab')
    expect(personColor('d@x', top, 'd@x')).toBe('#f2f6fa')
    expect(personColor('a@x', top, 'a@x')).toBe('#338ced')
  })
})

describe('taps', () => {
  it('a person opens Where, and again clears them', () => {
    expect(afterPerson({ path: '' }, 'a@x')).toEqual({ author: 'a@x', tab: 'where' })
    expect(afterPerson({ author: 'a@x', path: '' }, 'a@x')).toEqual({ tab: 'who' })
  })
  it('a Path opens Who, or Where when a person is selected', () => {
    expect(afterPath({ path: '' }, 'docs')).toEqual({ path: 'docs', tab: 'who' })
    expect(afterPath({ author: 'a@x', path: '' }, 'docs')).toEqual({ path: 'docs', tab: 'where' })
  })
  it('the same Path again, or the Root, clears it', () => {
    expect(afterPath({ path: 'docs' }, 'docs')).toEqual({ path: '', tab: 'where' })
    expect(afterPath({ path: 'docs' }, '')).toEqual({ path: '', tab: 'where' })
  })
  it('a File in the tree stands for its Directory', () => {
    expect(directoryOf('docs/a/b.rst', true)).toBe('docs/a')
    expect(directoryOf('README', true)).toBe('')
    expect(directoryOf('docs/a', false)).toBe('docs/a')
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
  it('a period opens Who or Where, and clearing it opens When', () => {
    const period = { from: 0, to: 1 }
    expect(afterPeriod({ path: '' }, period)).toBe('who')
    expect(afterPeriod({ author: 'a@x', path: '' }, period)).toBe('where')
    expect(afterPeriod({ path: '' }, undefined)).toBe('when')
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
})
