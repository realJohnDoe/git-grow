import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadHistory } from '../src/history/index.ts'
import { buildHistory } from './history.ts'

let repo: string
let day: number
beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'git-grow-merged-'))
  day = 0
  git('init', '-q', '-b', 'main')
  git('config', 'commit.gpgsign', 'false')
})
afterEach(() => rmSync(repo, { recursive: true, force: true }))

function git(...args: string[]) {
  execFileSync('git', args, { cwd: repo, stdio: 'pipe', env: { ...process.env, ...identity('Merger') } })
}
function identity(author: string) {
  const date = `2024-01-${String(day).padStart(2, '0')}T12:00:00Z`
  return {
    GIT_AUTHOR_NAME: author, GIT_AUTHOR_EMAIL: `${author.toLowerCase()}@example.com`,
    GIT_COMMITTER_NAME: 'Merger', GIT_COMMITTER_EMAIL: 'merger@example.com',
    // An old author date, to tell it from the committer date.
    GIT_AUTHOR_DATE: '2020-01-01T12:00:00Z', GIT_COMMITTER_DATE: date,
  }
}
const text = (path: string, edit = '') => Array.from({ length: 20 }, (_, i) => `${path} ${i}\n`).join('') + edit
function write(path: string, content = text(path)) {
  mkdirSync(dirname(join(repo, path)), { recursive: true })
  writeFileSync(join(repo, path), content)
}
/** Commits everything, one day after the last commit. */
function commit(author: string) {
  day++
  git('add', '-A')
  execFileSync('git', ['commit', '-q', '-m', 'x'], { cwd: repo, env: { ...process.env, ...identity(author) } })
}
/** Merges, with `fix` applied to the working tree before the merge is committed. */
function merge(branch: string, fix?: () => void) {
  try {
    git('merge', '-q', '--no-ff', '--no-commit', branch)
  } catch (e) {
    if (!fix) throw e
  }
  fix?.()
  commit('Merger')
}

/** Every Contribution as "day Author: Files", each File by its last Path. */
function contributions(exclude: string[] = []) {
  const json = buildHistory(repo, exclude)
  const paths = new Map(json.commits.flatMap((c) => c.changes.map((ch) => [ch.file, ch.path] as const)))
  return loadHistory(json).contributions.map(
    (c) => `${c.date.getUTCDate()} ${c.name}: ${c.files.map((f) => paths.get(f)).sort().join(' ')}`.trim(),
  )
}

describe('Contributions', () => {
  it('credits a merged branch to its two Authors at the time of their commits', () => {
    write('a.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'topic')
    write('b.txt')
    commit('Bob')
    write('a.txt', text('a.txt', 'more\n'))
    write('c.txt')
    commit('Cy')
    git('checkout', '-q', 'main')
    write('m.txt')
    commit('Ann')
    merge('topic')
    expect(contributions()).toEqual(['1 Ann: a.txt', '2 Bob: b.txt', '3 Cy: a.txt c.txt', '4 Ann: m.txt'])
  })

  it('merges the addresses of merged commits with .mailmap', () => {
    write('.mailmap', 'Bob <bob@example.com> <bobby@example.com>\n')
    commit('Ann')
    git('checkout', '-q', '-b', 'topic')
    write('b.txt')
    commit('Bobby')
    git('checkout', '-q', 'main')
    merge('topic')
    expect(loadHistory(buildHistory(repo)).contributions.map((c) => `${c.name} ${c.email}`)).toEqual([
      'Ann ann@example.com', 'Bob bob@example.com',
    ])
  })

  it('follows renames inside the branch, of old and of new Files', () => {
    write('old.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'topic')
    write('old.txt', text('old.txt', 'more\n'))
    write('new.txt')
    commit('Bob')
    git('mv', 'old.txt', 'old2.txt')
    git('mv', 'new.txt', 'new2.txt')
    commit('Cy')
    git('mv', 'new2.txt', 'new3.txt')
    commit('Dee')
    git('checkout', '-q', 'main')
    merge('topic')
    expect(contributions()).toEqual(['1 Ann: old2.txt', '2 Bob: new3.txt old2.txt', '3 Cy: new3.txt old2.txt', '4 Dee: new3.txt'])
  })

  it('credits both Files when the merge shows a rename on the branch as delete and add', () => {
    write('old.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'topic')
    git('mv', 'old.txt', 'new.txt')
    commit('Bob')
    write('new.txt', 'rewritten\n')
    commit('Cy')
    git('checkout', '-q', 'main')
    merge('topic')
    expect(buildHistory(repo).commits.at(-1)!.changes.map((c) => c.kind).sort()).toEqual(['added', 'deleted'])
    expect(contributions()).toEqual(['1 Ann: old.txt', '2 Bob: new.txt old.txt', '3 Cy: new.txt old.txt'])
  })

  it('follows a File the main line moved while the branch changed it', () => {
    write('a.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'topic')
    write('a.txt', text('a.txt', 'more\n'))
    commit('Bob')
    git('checkout', '-q', 'main')
    git('mv', 'a.txt', 'moved.txt')
    commit('Ann')
    merge('topic')
    expect(contributions()).toEqual(['1 Ann: moved.txt', '2 Bob: moved.txt', '3 Ann: moved.txt'])
  })

  it('counts a commit whose file never reached the main line', () => {
    write('a.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'topic')
    write('tmp.txt')
    commit('Bob')
    git('rm', '-q', 'tmp.txt')
    git('rm', '-q', 'a.txt')
    write('b.txt', 'b\n')
    commit('Cy')
    git('checkout', '-q', 'main')
    merge('topic')
    expect(contributions()).toEqual(['1 Ann: a.txt', '2 Bob:', '3 Cy: a.txt b.txt'])
  })

  it('credits a nested merge once, to the first main-line merge that reaches it', () => {
    write('a.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'outer')
    write('outer.txt')
    commit('Bob')
    git('checkout', '-q', '-b', 'inner')
    write('inner.txt')
    commit('Cy')
    git('mv', 'inner.txt', 'inner2.txt')
    commit('Dee')
    git('checkout', '-q', 'outer')
    write('outer2.txt')
    commit('Bob')
    merge('inner') // day 6, on the branch
    write('inner2.txt', text('inner.txt', 'more\n'))
    commit('Eve')
    git('checkout', '-q', 'main')
    write('m.txt')
    commit('Ann')
    git('checkout', '-q', 'outer')
    merge('main') // day 9, brings main-line work to the branch
    write('m.txt', text('m.txt', 'more\n'))
    commit('Eve')
    git('checkout', '-q', 'main')
    merge('outer')
    expect(contributions()).toEqual([
      '1 Ann: a.txt', '2 Bob: outer.txt', '3 Cy: inner2.txt', '4 Dee: inner2.txt', '5 Bob: outer2.txt',
      '7 Eve: inner2.txt', '8 Ann: m.txt', '10 Eve: m.txt',
    ])
  })

  it('credits both Authors when both sides of a nested merge added the same file', () => {
    write('a.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'outer')
    git('branch', 'inner')
    write('same.txt')
    commit('Bob')
    git('checkout', '-q', 'inner')
    write('same.txt')
    commit('Cy')
    git('checkout', '-q', 'outer')
    merge('inner')
    git('checkout', '-q', 'main')
    merge('outer')
    expect(contributions()).toEqual(['1 Ann: a.txt', '2 Bob: same.txt', '3 Cy: same.txt'])
  })

  it('credits the merger only with Files no merged commit touched', () => {
    write('a.txt')
    write('caller.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'topic')
    write('a.txt', text('a.txt', 'topic\n'))
    commit('Bob')
    git('checkout', '-q', 'main')
    write('a.txt', text('a.txt', 'main\n'))
    commit('Ann')
    merge('topic', () => {
      write('a.txt', text('a.txt', 'main\ntopic\n'))
      write('caller.txt', text('caller.txt', 'fixed\n'))
    })
    expect(contributions()).toEqual(['1 Ann: a.txt caller.txt', '2 Bob: a.txt', '3 Ann: a.txt', '4 Merger: caller.txt'])
  })

  it('keeps a squash merge as one Contribution by its Author', () => {
    write('a.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'topic')
    write('b.txt')
    commit('Bob')
    write('c.txt')
    commit('Cy')
    git('checkout', '-q', 'main')
    git('merge', '-q', '--squash', 'topic')
    commit('Bob')
    expect(buildHistory(repo).commits.every((c) => c.merged === undefined)).toBe(true)
    expect(contributions()).toEqual(['1 Ann: a.txt', '4 Bob: b.txt c.txt'])
  })

  it('leaves out excluded paths, and counts from where a file leaves them', () => {
    write('a.txt')
    write('skip/b.txt')
    commit('Ann')
    git('checkout', '-q', '-b', 'topic')
    write('skip/b.txt', text('skip/b.txt', 'more\n'))
    write('a.txt', text('a.txt', 'more\n'))
    commit('Bob')
    git('mv', 'skip/b.txt', 'b.txt')
    commit('Cy')
    git('checkout', '-q', 'main')
    merge('topic')
    expect(contributions(['skip'])).toEqual(['1 Ann: a.txt', '2 Bob: a.txt', '3 Cy: b.txt'])
  })
})
