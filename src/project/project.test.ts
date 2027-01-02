import { describe, expect, it } from 'vitest'
import { buildContributions } from '../contributions'
import { loadHistory, OtherVersionError } from '../history'
import { buildTimeline } from '../timeline'
import { addRepos, FileError, isProjectFile, mergeHistories, movedPath, projectFile, readProjectFile, repoRow, SameNameError } from './index.ts'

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

describe('an End Date', () => {
  const ended = (end: string, extra = files) => loadHistory(mergeHistories(extra.map((f) => (f.name === 'web.json' ? { ...f, end } : f))))
  const project = loadHistory(mergeHistories(files))
  const shape = (c: (typeof project.contributions)[number]) => [c.hash, c.email, c.files]
  const webAt = (history: typeof project, time: string) => {
    const index = buildTimeline(history.commits.map((c) => c.date.getTime())).commitAt(Date.parse(time))
    return pathsAt(history, index).filter((p) => p.startsWith('web/'))
  }

  it('keeps the repository on that day and deletes it as the day ends', () => {
    const history = ended('2024-01-12')
    expect(webAt(history, '2024-01-12T23:59:59.999Z')).toEqual(['web/d.ts', 'web/old.ts'])
    expect(webAt(history, '2024-01-13T00:00:00Z')).toEqual([])
  })

  it('leaves Contributions up to then as they were, adds none, and leaves out later Commits', () => {
    const history = ended('2024-01-12')
    expect(history.contributions.map(shape)).toEqual(project.contributions.filter((c) => c.hash !== 'w3').map(shape))
    expect(history.commits.filter((c) => !c.left).map((c) => c.hash)).toEqual(['w1', 'a1', 'a2', 'w2', 'a3'])
    expect(buildContributions(history).query({}).places.map((p) => p.path)).toEqual(['api'])
  })

  it('works after the last Commit of all repositories', () => {
    const history = ended('2024-03-01')
    expect(history.contributions.map(shape)).toEqual(project.contributions.map(shape))
    expect(history.commits.at(-1)).toMatchObject({ left: true, date: new Date('2024-03-02T00:00:00Z') })
    expect(webAt(history, '2024-03-01T12:00:00Z')).toHaveLength(2)
    expect(webAt(history, '2024-03-02T00:00:00Z')).toEqual([])
  })

  it('also ends a repository alone', () => {
    const history = ended('2024-01-12', [files[0]!])
    expect(history.filesAt(history.commits.length - 1)).toEqual([])
    expect(history.contributions).toHaveLength(2)
  })
})

describe('changing the repositories', () => {
  it('is the History File itself when one is left', () => {
    expect(mergeHistories([files[0]!])).toEqual(web)
  })

  it('replaces one of the same name and keeps its End Date', () => {
    const repos = [{ name: 'api', v: 1 }, { name: 'web', v: 1, end: '2024-01-12' }]
    expect(addRepos(repos, [{ name: 'web', v: 2 }])).toEqual([{ name: 'api', v: 1 }, { name: 'web', v: 2, end: '2024-01-12' }])
  })

  it.each([
    ['src/a.ts', ['api'], ['api', 'web'], 'api/src/a.ts'],
    ['api/src/a.ts', ['api', 'web'], ['api'], 'src/a.ts'],
    ['api', ['api', 'web'], ['api'], ''],
    ['web/d.ts', ['api', 'web'], ['api'], ''],
    ['web/d.ts', ['api', 'web'], ['web', 'x'], 'web/d.ts'],
    ['', ['api'], ['api', 'web'], ''],
  ])('moves the Path %s from %j to %j', (path, before, after, to) => {
    expect(movedPath(path, before, after)).toBe(to)
  })

  it('lists a repository by its History File', () => {
    expect(repoRow('api.history.json', api)).toEqual({ name: 'api', files: 2, first: '2024-01-02', last: '2024-01-20' })
  })
})

describe('Project file', () => {
  const repos = [
    { name: 'api', end: '2024-01-12', history: api },
    { name: 'web', history: web },
  ]
  const saved = () => JSON.parse(JSON.stringify(projectFile('Shop', repos))) as ReturnType<typeof projectFile>
  const merged = (list: typeof repos | ReturnType<typeof readProjectFile>['repos']) =>
    mergeHistories(list.map(({ name, end, history }) => ({ name, end, json: history })))

  it('loads what was saved, with and without an End Date', () => {
    const loaded = readProjectFile(saved())
    expect(loaded.name).toBe('Shop')
    expect(loaded.repos).toStrictEqual([repos[0], { name: 'web', history: web }])
    expect(merged(loaded.repos)).toEqual(merged(repos))
  })

  it('is told apart from a History File by what is in it', () => {
    expect(isProjectFile(saved())).toBe(true)
    expect(isProjectFile({ format: 1, repos: 3 })).toBe(true)
    for (const json of [web, {}, null, undefined, 'text']) expect(isProjectFile(json)).toBe(false)
  })

  it('refuses one of another version', () => {
    expect(() => readProjectFile({ ...saved(), format: 0 })).toThrow(OtherVersionError)
    const old = [{ name: 'web', history: { ...web, format: 0 } }]
    expect(() => readProjectFile(projectFile('Shop', old))).toThrow(OtherVersionError)
  })

  it('refuses a damaged one', () => {
    const [one] = saved().repos
    for (const damage of [
      { format: undefined },
      { project: undefined },
      { repos: [] },
      { repos: [null] },
      { repos: [one, one] },
      { repos: [{ ...one, name: '' }] },
      { repos: [{ ...one, end: 'soon' }] },
      { repos: [{ ...one, history: {} }] },
    ]) {
      expect(() => readProjectFile({ ...saved(), ...damage })).toThrow()
    }
  })
})
