import { describe, expect, it } from 'vitest'
import { buildContributions } from '../contributions'
import { loadHistory, OtherVersionError } from '../history'
import { FileError, mergeHistories, SameNameError } from './index.ts'

const date = (day: number) => `2024-01-${String(day).padStart(2, '0')}T00:00:00Z`
const by = (hash: string, day: number, name = 'Ada') => ({ hash, date: date(day), email: `${name.toLowerCase()}@x.org`, name })
const change = (file: number, path: string, kind = 'added') => ({ file, kind, path })

/** `api`'s second Commit is dated before its first, and its third is a merge. */
const api = {
  format: 1,
  commits: [
    { ...by('a1', 10), changes: [change(0, 'old.ts'), change(1, 'src/b.ts')] },
    { ...by('a2', 2), changes: [change(0, 'new.ts', 'moved')] },
    { ...by('a3', 20), changes: [change(1, '', 'deleted'), change(2, 'c.ts')], merged: [{ ...by('m', 15, 'Bob'), files: [2] }] },
  ],
}
/** Its File ids are those of `api`, and its times lie between them. */
const web = {
  format: 1,
  commits: [
    { ...by('w1', 5), changes: [change(0, 'old.ts')] },
    { ...by('w2', 12, 'Bob'), changes: [change(1, 'd.ts')] },
    { ...by('w3', 25), changes: [change(0, 'old.ts', 'modified')] },
  ],
}
const files = [
  { name: 'web.json', json: web },
  { name: 'api.history.json', json: api },
]
const pathsAt = (history: ReturnType<typeof loadHistory>, index: number) => history.filesAt(index).map((f) => f.path).sort()

describe('mergeHistories', () => {
  const before = structuredClone(files)
  const project = loadHistory(mergeHistories(files))

  it('orders Commits by time, each repository in its own order', () => {
    // a2 is dated the 2nd, but stays behind a1.
    expect(project.commits.map((c) => c.hash)).toEqual(['w1', 'a1', 'a2', 'w2', 'a3', 'w3'])
    expect(files).toEqual(before)
  })

  it('has the same Files in each repository as that repository alone', () => {
    for (const [name, json] of [['api', api], ['web', web]] as const) {
      const alone = loadHistory(json)
      expect(pathsAt(project, 5).filter((p) => p.startsWith(`${name}/`))).toEqual(pathsAt(alone, 2).map((p) => `${name}/${p}`))
    }
    expect(new Set(project.filesAt(5).map((f) => f.id)).size).toBe(project.filesAt(5).length)
  })

  it('credits merged work to Files of its own repository', () => {
    const merged = project.contributions.find((c) => c.hash === 'm')!
    expect(merged.files.map((id) => project.filesAt(5).find((f) => f.id === id)!.path)).toEqual(['api/c.ts'])
  })

  it('is one Author for one email, with the Contributions of each repository as alone', () => {
    const answer = (path: string) => buildContributions(project).query({ path })
    expect(answer('').people.map((p) => [p.author.name, p.contributions])).toEqual([['Ada', 5], ['Bob', 2]])
    for (const [name, json] of [['api', api], ['web', web]] as const) {
      const alone = buildContributions(loadHistory(json)).query({})
      expect(answer(name).headline.contributions).toBe(alone.headline.contributions)
      expect(answer(name).places.map((p) => [p.path, p.contributions])).toEqual(alone.places.map((p) => [`${name}/${p.path}`, p.contributions]))
    }
  })

  it.each([
    [{}, Error],
    [{ format: 2, commits: [] }, OtherVersionError],
  ])('names the file that is %j', (json, cause) => {
    const merge = () => mergeHistories([...files, { name: 'bad.json', json }])
    expect(merge).toThrow(expect.objectContaining({ file: 'bad.json', cause: expect.any(cause) }))
    expect(merge).toThrow(FileError)
  })

  it('refuses two files that name a repository alike', () => {
    expect(() => mergeHistories([...files, { name: 'web.history.json', json: web }])).toThrow(new SameNameError('web'))
  })
})
