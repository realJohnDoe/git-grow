import type { Commit, LogCommit, MergedCommit } from './history.ts'

/**
 * Which File a path in some commit is: a File id, or, for a file added on a branch
 * that has no id yet, a negative placeholder.
 */
type Identity = number

/**
 * Records on every main-line merge the commits it brought in, with the Files they
 * touched. `commits` are the Commits built from `mainLine`, in the same order.
 *
 * Files are followed by ancestry: a path in a branch commit is traced back through
 * the branch's renames, either to the main-line Commit the branch started from,
 * where it has a File id, or to the branch commit that added it. A file added on
 * the branch gets its id at the merge, from the Path it has there.
 */
export function creditMerges(log: LogCommit[], mainLine: LogCommit[], commits: Commit[]) {
  const byHash = new Map(log.map((c) => [c.hash, c]))
  const order = new Map(log.map((c, i) => [c.hash, i]))
  const mainIndex = new Map(mainLine.map((c, i) => [c.hash, i]))

  // Every File that lived at a Path, with the main-line index from which it did.
  const livedAt = new Map<string, { since: number; file: number | undefined }[]>()
  const setLive = (path: string, since: number, file: number | undefined) => {
    const entries = livedAt.get(path)
    if (entries) entries.push({ since, file })
    else livedAt.set(path, [{ since, file }])
  }
  const liveAt = (path: string, index: number) => livedAt.get(path)?.findLast((e) => e.since <= index)?.file

  const diffs = new Map<string, Map<string, { status: string; from: string }>>()
  const diffOf = (c: LogCommit) => {
    let diff = diffs.get(c.hash)
    if (!diff) {
      diff = new Map()
      for (const { status, from, path } of c.raw) {
        if (status === 'R') diff.set(from, { status: 'D', from })
        diff.set(path, { status, from })
      }
      diffs.set(c.hash, diff)
    }
    return diff
  }

  const placeholders = new Map<string, Identity>()
  const placeholder = (hash: string, path: string) => {
    const key = `${hash}\0${path}`
    const id = placeholders.get(key) ?? -1 - placeholders.size
    placeholders.set(key, id)
    return id
  }

  const atMerge = new Map<string, Set<Identity>>()
  /** What `path` is after the commit `hash`. More than one when a merge joined two files at one path. */
  function identify(hash: string | undefined, path: string): Set<Identity> {
    for (;;) {
      const c = byHash.get(hash ?? '')
      if (!c) return new Set()
      const index = mainIndex.get(c.hash)
      if (index !== undefined) {
        const file = liveAt(path, index)
        return new Set(file === undefined ? [] : [file])
      }
      const change = diffOf(c).get(path)
      if (change?.status === 'D') return new Set()
      if (c.parents.length > 1) {
        const key = `${c.hash}\0${path}`
        let found = atMerge.get(key)
        if (!found) {
          found = new Set(change?.status === 'A' ? [] : identify(c.parents[0], change?.from ?? path))
          // A changed path came from the other parents. An unchanged one can still have been
          // added on both sides, and then the other side's file is this one too.
          if (change || found.size)
            for (const parent of c.parents.slice(1))
              for (const id of identify(parent, path)) if (change || id < 0) found.add(id)
          if (change && !found.size) found.add(placeholder(c.hash, path)) // made in the merge itself
          atMerge.set(key, found)
        }
        return found
      }
      if (change?.status === 'A') return new Set([placeholder(c.hash, path)])
      if (change?.status === 'R') {
        const found = identify(c.parents[0], change.from)
        // Moved here from an excluded path: to the main line, it starts here.
        return found.size ? found : new Set([placeholder(c.hash, path)])
      }
      hash = c.parents[0]
    }
  }

  const visited = new Set<string>()
  const filesOf = new Map<Identity, Set<number>>()
  mainLine.forEach((merge, index) => {
    visited.add(merge.hash)
    const { changes } = commits[index]!
    // Changes hold only the Path after a Move, so the Path left behind comes from the diff.
    for (const { status, from } of merge.raw) if (status === 'R') setLive(from, index, undefined)
    for (const { kind, path } of changes) if (kind === 'deleted') setLive(path, index, undefined)
    for (const { kind, path, file } of changes) if (kind === 'added' || kind === 'moved') setLive(path, index, file)
    if (merge.parents.length < 2) return

    // The merge brings in what its other parents reach that no earlier Commit did.
    const others = merge.parents.slice(1)
    const brought: LogCommit[] = []
    const stack = [...others]
    for (let hash = stack.pop(); hash !== undefined; hash = stack.pop()) {
      const c = byHash.get(hash)
      if (!c || visited.has(hash)) continue
      visited.add(hash)
      brought.push(c)
      stack.push(...c.parents)
    }
    brought.sort((a, b) => order.get(a.hash)! - order.get(b.hash)!)

    // What the branch had at a Path is the File that lives at that Path after the merge.
    // This gives files added on the branch their id, and also covers a File whose Move
    // git sees in the branch's commits but not, as one Change, in the merge.
    const paths = new Set(brought.flatMap((c) => c.raw.map((r) => r.path)))
    for (const path of paths) {
      const file = liveAt(path, index)
      if (file === undefined) continue
      for (const parent of others)
        for (const id of identify(parent, path)) {
          if (id === file) continue
          const files = filesOf.get(id)
          if (files) files.add(file)
          else filesOf.set(id, new Set([file]))
        }
    }

    commits[index]!.merged = brought
      .filter((c) => c.parents.length < 2)
      .map(({ hash, parents, date, email, name, raw }): MergedCommit => {
        const files = new Set<number>()
        for (const { status, path } of raw)
          for (const id of identify(status === 'D' ? parents[0] : hash, path)) {
            if (id >= 0) files.add(id)
            for (const file of filesOf.get(id) ?? []) files.add(file)
          }
        return { hash, date, email, name, files: [...files].sort((a, b) => a - b) }
      })
    // A File id means the same in every branch, but only this merge joined it to another.
    for (const id of filesOf.keys()) if (id >= 0) filesOf.delete(id)
  })
}
