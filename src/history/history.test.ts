import { describe, expect, it } from 'vitest'
import { buildTree } from '../tree/index.ts'
import { loadHistory } from './index.ts'

/** A random History File of `n` Commits: Files are added, modified, moved and deleted. */
function randomHistory(n: number, seed = 1) {
  let state = seed
  const rand = (k: number) => {
    state = (state * 1664525 + 1013904223) % 2 ** 32
    return state % k
  }
  const living = new Map<number, string>()
  let next = 0
  const dirs = ['', 'a/', 'a/b/', 'c/', 'c/d/e/']
  const commits = Array.from({ length: n }, (_, i) => {
    const changes: { file: number; kind: string; path: string }[] = []
    const touched = new Set<number>()
    for (let k = rand(4); k >= 0; k--) {
      const ids = [...living.keys()].filter((id) => !touched.has(id))
      const id = ids[rand(ids.length)]
      const op = id === undefined ? 0 : rand(4)
      if (op === 0) {
        const path = `${dirs[rand(dirs.length)]}f${next}.txt`
        living.set(next, path)
        changes.push({ file: next++, kind: 'added', path })
      } else if (op === 1) {
        changes.push({ file: id!, kind: 'modified', path: living.get(id!)! })
        touched.add(id!)
      } else if (op === 2) {
        const path = `${dirs[rand(dirs.length)]}m${i}-${id}.txt`
        living.set(id!, path)
        changes.push({ file: id!, kind: 'moved', path })
        touched.add(id!)
      } else {
        living.delete(id!)
        changes.push({ file: id!, kind: 'deleted', path: '' })
        touched.add(id!)
      }
    }
    return { hash: String(i), date: '2024-01-01T00:00:00Z', changes }
  })
  return { json: { commits }, commits }
}

const replay = (commits: ReturnType<typeof randomHistory>['commits'], index: number) => {
  const files = new Map<number, string>()
  for (const c of commits.slice(0, index + 1))
    for (const ch of c.changes) {
      if (ch.kind === 'deleted') files.delete(ch.file)
      else files.set(ch.file, ch.path)
    }
  return [...files].map(([id, path]) => ({ id, path })).sort((a, b) => a.id - b.id)
}
const sorted = (files: { id: number; path: string }[]) => [...files].sort((a, b) => a.id - b.id)

describe('filesAt', () => {
  const { json, commits } = randomHistory(700)
  const history = loadHistory(json)

  it('matches a replay from the start, forwards, backwards, repeated and jumping', () => {
    const order = [0, 1, 2, 2, 255, 256, 257, 600, 599, 300, 300, 5, 699, 0, 511, 512, 513, 100]
    for (const i of order) expect(sorted(history.filesAt(i)), `Commit ${i}`).toEqual(replay(commits, i))
    for (let i = 0; i < 700; i += 7) expect(sorted(history.filesAt(i))).toEqual(replay(commits, i))
    for (let i = 699; i >= 0; i -= 11) expect(sorted(history.filesAt(i))).toEqual(replay(commits, i))
  })

  it('returns the same array for the same Commit', () => {
    expect(history.filesAt(42)).toBe(history.filesAt(42))
  })
})

describe('buildTree on a random history', () => {
  const { json } = randomHistory(700, 7)
  const history = loadHistory(json)
  const tree = buildTree(history)

  it('has every Directory alive exactly at the Commits in its lifespan, and the Root always', () => {
    const alive = (dir: string, i: number) => tree.directoriesAt(i).includes(dir)
    for (const [path, node] of tree.directories)
      for (let i = 0; i < 700; i += 3) {
        const inSpan = node.lifespan.some((s) => s.start <= i && i <= s.end)
        expect(alive(path, i), `${path || 'root'} at ${i}`).toBe(inSpan)
      }
  })

  it('has every File alive exactly at the Commits in its lifespan', () => {
    for (const [id, node] of tree.files)
      for (let i = 0; i < 700; i += 3) {
        const inSpan = node.lifespan.some((s) => s.start <= i && i <= s.end)
        expect(history.filesAt(i).some((f) => f.id === id), `file ${id} at ${i}`).toBe(inSpan)
      }
  })
})
