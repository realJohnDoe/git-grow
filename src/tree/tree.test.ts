import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildHistory, serialize } from '../../cli/history.ts'
import { loadHistory } from '../history/index.ts'
import { buildTree, RING, type Tree } from './index.ts'

let tmp: string
let tree: Tree
beforeAll(() => {
  tmp = mkdtempSync(join(tmpdir(), 'git-grow-tree-'))
  const repo = join(tmp, 'fixture')
  execFileSync('scripts/make-fixture.sh', [repo])
  tree = buildTree(loadHistory(JSON.parse(serialize(buildHistory(repo)))))
})
afterAll(() => rmSync(tmp, { recursive: true, force: true }))

describe('buildTree', () => {
  it('gives a Directory several stretches when it empties and refills', () => {
    expect(tree.directories.get('tmp')!.lifespan).toEqual([
      { start: 0, end: 1 },
      { start: 7, end: 9 },
    ])
  })

  it('empties a Directory by a Move, without any delete', () => {
    // src/b.txt moves to lib/ at Commit 4 and src/a.txt was deleted at 2.
    expect(tree.directories.get('src')!.lifespan).toEqual([{ start: 0, end: 3 }])
    expect(tree.directories.get('lib')!.lifespan).toEqual([{ start: 4, end: 9 }])
    expect(tree.directories.get('docs')!.lifespan).toEqual([{ start: 0, end: 9 }])
  })

  it('keeps the Root alive throughout', () => {
    expect(tree.directories.get('')!.lifespan).toEqual([{ start: 0, end: 9 }])
  })

  it('gives a File one stretch, and a re-added Path a new File', () => {
    expect(tree.files.get(0)!.lifespan).toEqual([{ start: 0, end: 7 }])
    expect(tree.files.get(11)!.lifespan).toEqual([{ start: 9, end: 9 }])
  })

  it('changes a moved File parent from the Move Commit on', () => {
    const has = (i: number, parent: string, child: string) =>
      tree.edgesAt(i).some((e) => e.parent === parent && e.child === child)
    expect(has(3, 'src', 'src/b.txt')).toBe(true)
    expect(has(3, 'lib', 'lib/b.txt')).toBe(false)
    expect(has(4, 'src', 'src/b.txt')).toBe(false)
    expect(has(4, 'lib', 'lib/b.txt')).toBe(true)
    expect(has(3, 'docs', 'docs/manual.md')).toBe(true)
    expect(has(2, 'docs', 'docs/manual.md')).toBe(false)
  })

  it('has no edges for an emptied Directory', () => {
    expect(tree.directoriesAt(2)).not.toContain('tmp')
    expect(tree.edgesAt(2).some((e) => e.parent === 'tmp' || e.child === 'tmp')).toBe(false)
    expect(tree.directoriesAt(7)).toContain('tmp')
  })

  it('places the Root at the center and rings by depth', () => {
    expect(tree.positions.get('')).toEqual({ x: 0, y: 0 })
    const r = (p: string) => Math.hypot(tree.positions.get(p)!.x, tree.positions.get(p)!.y)
    expect(r('lib')).toBeCloseTo(RING)
    expect(r('lib/b.txt')).toBeCloseTo(2 * RING)
  })
})
