import { describe, expect, it } from 'vitest'
import { readLink, writeLink } from './index.ts'

describe('a link', () => {
  it('leaves out what is not selected', () => {
    expect(writeLink({})).toBe('')
    expect(writeLink({ repo: 'flask', path: '', author: undefined, until: undefined })).toBe('repo=flask')
  })

  it('keeps Paths and times readable', () => {
    expect(writeLink({ repo: 'flask', path: 'src/flask', until: Date.UTC(2020, 1, 3, 4, 5, 6, 789) })).toBe('repo=flask&path=src/flask&until=2020-02-03T04:05:06Z')
  })

  it('reads back what it wrote, whatever is in a Path or name', () => {
    const link = { repo: 'react', path: 'a b/100%/c#&=+?/%2F/ü.ts', author: 'Zoë O’Neil & "J" <+>', until: Date.UTC(2020, 1, 3) }
    expect(readLink(writeLink(link))).toEqual(link)
  })

  it('leaves out what it cannot read', () => {
    expect(readLink('until=soon&path=%E0%A4%A&other=1&author=')).toMatchObject({ repo: undefined, author: undefined, until: undefined })
    expect(readLink('')).toEqual({})
  })
})
