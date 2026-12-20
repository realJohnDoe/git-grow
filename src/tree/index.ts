import type { History } from '../history'

/** Commit indices, both inclusive. */
export interface Stretch {
  start: number
  end: number
}

export interface TreeNode {
  kind: 'file' | 'directory'
  /** Paths are relative to the Root, which is `''`. A File's `path` is its first one. */
  path: string
  lifespan: Stretch[]
}

export interface Position {
  x: number
  y: number
}

export interface Edge {
  parent: string
  child: string
}

export interface Tree {
  /** Every Directory that ever existed, by Path. */
  directories: Map<string, TreeNode>
  /** Every File, by id. */
  files: Map<number, TreeNode>
  /** Where each Path that ever existed starts, with the Root at (0, 0). */
  positions: Map<string, Position>
  /** The Paths of the Directories that exist after the Commit at `index`. */
  directoriesAt(index: number): string[]
  /** The parent-to-child edges of the Nodes alive after the Commit at `index`. */
  edgesAt(index: number): Edge[]
}

export const RING = 90

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

function ancestors(path: string): string[] {
  const out = ['']
  for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) out.push(path.slice(0, i))
  return out
}

function extend(span: Stretch[], index: number) {
  const last = span[span.length - 1]
  if (last && last.end === index - 1) last.end = index
  else span.push({ start: index, end: index })
}

/** Builds the tree of every Path that ever existed, from the Files alive at each Commit. */
export function buildTree(history: History): Tree {
  const directories = new Map<string, TreeNode>([['', { kind: 'directory', path: '', lifespan: [] }]])
  const files = new Map<number, TreeNode>()
  const dirsByCommit: string[][] = []
  const filesByCommit: { id: number; path: string }[][] = []
  // Every Path that ever existed, with the Directory it hangs under.
  const paths = new Map<string, string>()

  let index = 0
  for (const snapshot of history.snapshots()) {
    const alive = new Set<string>([''])
    for (const f of snapshot) {
      let node = files.get(f.id)
      if (!node) files.set(f.id, (node = { kind: 'file', path: f.path, lifespan: [] }))
      extend(node.lifespan, index)
      paths.set(f.path, parentOf(f.path))
      for (const dir of ancestors(f.path)) {
        alive.add(dir)
        if (dir) paths.set(dir, parentOf(dir))
      }
    }
    for (const dir of alive) {
      let node = directories.get(dir)
      if (!node) directories.set(dir, (node = { kind: 'directory', path: dir, lifespan: [] }))
      extend(node.lifespan, index)
    }
    dirsByCommit.push([...alive])
    filesByCommit.push(snapshot)
    index++
  }

  return {
    directories,
    files,
    positions: layout(paths),
    directoriesAt: (i) => dirsByCommit[i] ?? [],
    edgesAt: (i) => [
      ...(dirsByCommit[i] ?? []).filter((d) => d).map((d) => ({ parent: parentOf(d), child: d })),
      ...(filesByCommit[i] ?? []).map((f) => ({ parent: parentOf(f.path), child: f.path })),
    ],
  }
}

/** Ring radius from depth; angle from the subtree's share (its Paths) among its siblings. */
function layout(paths: Map<string, string>): Map<string, Position> {
  const children = new Map<string, string[]>()
  for (const [path, parent] of paths) children.set(parent, [...(children.get(parent) ?? []), path])
  const weight = new Map<string, number>()
  const size = (path: string): number => {
    const w = 1 + (children.get(path) ?? []).reduce((n, c) => n + size(c), 0)
    weight.set(path, w)
    return w
  }
  size('')

  const positions = new Map<string, Position>([['', { x: 0, y: 0 }]])
  const place = (path: string, depth: number, from: number, to: number) => {
    const kids = (children.get(path) ?? []).sort()
    const total = kids.reduce((n, k) => n + (weight.get(k) ?? 0), 0)
    let start = from
    for (const kid of kids) {
      const end = start + ((to - from) * (weight.get(kid) ?? 0)) / total
      const angle = (start + end) / 2
      positions.set(kid, { x: RING * (depth + 1) * Math.cos(angle), y: RING * (depth + 1) * Math.sin(angle) })
      place(kid, depth + 1, start, end)
      start = end
    }
  }
  place('', 0, 0, 2 * Math.PI)
  return positions
}
