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

export interface Edge {
  parent: string
  child: string
}

export interface Tree {
  /** Every Directory that ever existed, by Path. */
  directories: Map<string, TreeNode>
  /** Every File, by id. */
  files: Map<number, TreeNode>
  /** The Paths of the Directories that exist after the Commit at `index`. */
  directoriesAt(index: number): string[]
  /** The parent-to-child edges of the Nodes alive after the Commit at `index`. */
  edgesAt(index: number): Edge[]
}

const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

function ancestors(path: string): string[] {
  const out = ['']
  for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) out.push(path.slice(0, i))
  return out
}

/** Builds the lifespans of every Path that ever existed, one pass over the Changes. */
export function buildTree(history: History): Tree {
  const end = history.commits.length - 1
  const directories = new Map<string, TreeNode>()
  const files = new Map<number, TreeNode>()
  // The stretch each living Node is in, which `end` closes when it is deleted or emptied.
  const openDirs = new Map<string, Stretch>()
  const openFiles = new Map<number, Stretch>()
  const pathOf = new Map<number, string>()
  /** Living Files under each Directory. */
  const under = new Map<string, number>()

  const open = (map: Map<string, Stretch>, nodes: Map<string, TreeNode>, path: string, index: number) => {
    let node = nodes.get(path)
    if (!node) nodes.set(path, (node = { kind: 'directory', path, lifespan: [] }))
    const stretch = { start: index, end }
    node.lifespan.push(stretch)
    map.set(path, stretch)
  }

  if (end >= 0) open(openDirs, directories, '', 0)
  else directories.set('', { kind: 'directory', path: '', lifespan: [] })

  for (let index = 0; index <= end; index++) {
    const touched = new Set<string>()
    const move = (path: string, by: number) => {
      for (const dir of ancestors(path)) {
        under.set(dir, (under.get(dir) ?? 0) + by)
        touched.add(dir)
      }
    }
    for (const ch of history.changesAt(index)) {
      const was = pathOf.get(ch.file)
      if (ch.kind === 'deleted') {
        if (was === undefined) continue
        move(was, -1)
        pathOf.delete(ch.file)
        openFiles.get(ch.file)!.end = index - 1
        openFiles.delete(ch.file)
        continue
      }
      // Most Changes modify a File in place, which no Directory notices.
      if (was === ch.path) continue
      if (was !== undefined) move(was, -1)
      else {
        let node = files.get(ch.file)
        if (!node) files.set(ch.file, (node = { kind: 'file', path: ch.path, lifespan: [] }))
        const stretch = { start: index, end }
        node.lifespan.push(stretch)
        openFiles.set(ch.file, stretch)
      }
      move(ch.path, 1)
      pathOf.set(ch.file, ch.path)
    }
    for (const dir of touched) {
      const alive = dir === '' || (under.get(dir) ?? 0) > 0
      const stretch = openDirs.get(dir)
      if (alive && !stretch) open(openDirs, directories, dir, index)
      else if (!alive && stretch) {
        stretch.end = index - 1
        openDirs.delete(dir)
      }
    }
  }

  // Directories and edges at one Commit are worked out from its Files, once per Commit.
  let memo: { index: number; dirs: string[]; edges: Edge[] } | undefined
  const at = (index: number) => {
    if (memo?.index === index) return memo
    const alive = history.filesAt(index)
    const dirs = new Set<string>([''])
    for (const f of alive) for (const dir of ancestors(f.path)) dirs.add(dir)
    memo = {
      index,
      dirs: [...dirs],
      edges: [
        ...[...dirs].filter((d) => d).map((d) => ({ parent: parentOf(d), child: d })),
        ...alive.map((f) => ({ parent: parentOf(f.path), child: f.path })),
      ],
    }
    return memo
  }

  return {
    directories,
    files,
    directoriesAt: (i) => (i >= 0 && i <= end ? at(i).dirs : []),
    edgesAt: (i) => (i >= 0 && i <= end ? at(i).edges : []),
  }
}
