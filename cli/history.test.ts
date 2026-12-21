import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildHistory, serialize, type Change } from './history.ts'
import { loadHistory } from '../src/history/index.ts'

let tmp: string
let repo: string
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'git-grow-'))
  repo = join(tmp, 'fixture')
  execFileSync('scripts/make-fixture.sh', [repo])
})
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

const byMessage = () => {
  const h = buildHistory(repo)
  return h.commits.map((c) => c.changes)
}
const summary = (cs: Change[]) => cs.map((c) => `${c.kind}:${c.file}:${c.path}`)

describe('buildHistory', () => {
  it('records repository, HEAD and oldest-first Commits with committer dates', () => {
    const h = buildHistory(repo)
    expect(h.repository).toBe('https://example.com/fixture.git')
    expect(h.commit).toBe(execFileSync('git', ['rev-parse', 'HEAD'], { cwd: repo, encoding: 'utf8' }).trim())
    expect(h.commits.map((c) => c.date.slice(0, 10))).toEqual([
      '2024-01-01', '2024-01-02', '2024-01-03', '2024-01-04', '2024-01-05',
      '2024-01-09', '2024-01-10', '2024-01-11', '2024-01-12', '2024-01-13', '2024-01-14',
    ])
  })

  it('handles add, modify, delete, Move and Move with edits', () => {
    const c = byMessage()
    expect(summary(c[0]!)).toContain('added:5:with space/file one.txt')
    expect(summary(c[0]!)).toContain('added:6:ünï/café.txt')
    expect(summary(c[1]!)).toEqual(['modified:0:README.md'])
    expect(summary(c[2]!)).toEqual(['deleted:2:src/a.txt', 'deleted:4:tmp/x.txt'])
    expect(summary(c[3]!)).toEqual(['moved:1:docs/manual.md'])
    expect(summary(c[4]!)).toEqual(['moved:3:lib/b.txt'])
  })

  it('records each Commit\'s Author after .mailmap', () => {
    const authors = buildHistory(repo).commits.map((c) => `${c.name} <${c.email}>`)
    expect(authors[1]).toBe('Fixture <fixture@example.com>') // authored as alias@example.com
    expect(authors[2]).toBe('Other <other@example.com>')
    expect(new Set(authors)).toEqual(new Set(['Fixture <fixture@example.com>', 'Other <other@example.com>']))
  })

  it('has a Commit with all four kinds of Change', () => {
    const last = byMessage().at(-1)!
    expect(new Set(last.map((c) => c.kind))).toEqual(new Set(['added', 'modified', 'deleted', 'moved']))
  })

  it('shows the files of a merged branch in the merge Commit', () => {
    expect(summary(byMessage()[6]!)).toEqual(['added:8:feature1.txt', 'added:9:feature2.txt'])
  })

  it('treats a file re-added at a deleted Path as a new File', () => {
    const c = byMessage()
    expect(summary(c[8]!)).toEqual(['deleted:0:README.md'])
    expect(summary(c[9]!)).toEqual(['added:11:README.md'])
  })

  it('lets a Directory refill after it emptied', () => {
    const h = loadHistory(JSON.parse(serialize(buildHistory(repo))))
    const tmpFiles = (i: number) => h.filesAt(i).filter((f) => f.path.startsWith('tmp/'))
    expect(tmpFiles(1)).toHaveLength(1)
    expect(tmpFiles(2)).toHaveLength(0)
    expect(tmpFiles(7)).toHaveLength(1)
  })

  it('drops excluded paths', () => {
    const h = buildHistory(repo, ['tmp', '**/*.md', 'src/**'])
    const paths = h.commits.flatMap((c) => c.changes.map((ch) => ch.path))
    expect(paths.some((p) => p.startsWith('tmp/') || p.endsWith('.md') || p.startsWith('src/'))).toBe(false)
    expect(paths).toContain('lib/b.txt')
  })

  it('is byte-identical across runs', () => {
    expect(serialize(buildHistory(repo))).toBe(serialize(buildHistory(repo)))
  })

  it('writes the same bytes through the CLI twice', () => {
    const run = (name: string) => {
      const out = join(tmp, name)
      execFileSync('pnpm', ['exec', 'tsx', 'cli/main.ts', '--repo', repo, '-o', out])
      return execFileSync('cat', [out], { encoding: 'utf8' })
    }
    expect(run('a.json')).toBe(run('b.json'))
  })
})
