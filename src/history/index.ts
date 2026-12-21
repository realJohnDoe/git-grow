/** The only module that knows the History File format. */

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'moved'

export interface HistoryCommit {
  hash: string
  date: Date
  /** The Author's email (their identity) and name, after `.mailmap`. */
  email: string
  name: string
}

export interface HistoryFileEntry {
  id: number
  path: string
}

interface RawChange {
  file: number
  kind: ChangeKind
  path: string
}

interface RawHistory {
  commits: { hash: string; date: string; email: string; name: string; changes: RawChange[] }[]
}

/** What one Commit does to one File (a Change). */
export type HistoryChange = RawChange

export interface History {
  /** The Commits, oldest first. */
  commits: HistoryCommit[]
  /** The Changes of the Commit at `index`. */
  changesAt(index: number): readonly HistoryChange[]
  /**
   * The Files that exist after the Commit at `index`. Cheap to call again for the
   * same or a nearby Commit, so callers may call it every frame. The array is
   * shared between calls with the same `index`: do not modify it.
   */
  filesAt(index: number): HistoryFileEntry[]
}

/** A copy of the living Files is kept before every this many Commits. */
const CHECKPOINT_EVERY = 256

function apply(files: Map<number, string>, changes: RawChange[]) {
  for (const ch of changes) {
    if (ch.kind === 'deleted') files.delete(ch.file)
    else files.set(ch.file, ch.path)
  }
}

export function loadHistory(json: unknown): History {
  const raw = json as RawHistory
  if (!Array.isArray(raw?.commits)) throw new Error('Not a History File')

  // checkpoints[j] is the Files before Commit j * CHECKPOINT_EVERY, so any Commit is
  // at most CHECKPOINT_EVERY Commits of Changes away from one. Kept as two arrays,
  // which are several times cheaper to copy than a Map.
  const checkpoints: { ids: number[]; paths: string[] }[] = []
  const running = new Map<number, string>()
  raw.commits.forEach((c, i) => {
    if (i % CHECKPOINT_EVERY === 0) checkpoints.push({ ids: [...running.keys()], paths: [...running.values()] })
    apply(running, c.changes)
  })

  // The Files after Commit `at`, moved forward as the app steps through the Commits.
  let cursor = new Map<number, string>()
  let at = -1
  let last: { index: number; files: HistoryFileEntry[] } | undefined

  return {
    commits: raw.commits.map((c) => ({ hash: c.hash, date: new Date(c.date), email: c.email, name: c.name })),
    changesAt: (index) => raw.commits[index]?.changes ?? [],
    filesAt(index) {
      if (last?.index === index) return last.files
      const target = Math.min(Math.max(index, -1), raw.commits.length - 1)
      const base = Math.floor(Math.max(target, 0) / CHECKPOINT_EVERY) * CHECKPOINT_EVERY
      if (at > target || at < base - 1) {
        const { ids, paths } = checkpoints[base / CHECKPOINT_EVERY]!
        cursor = new Map(ids.map((id, i) => [id, paths[i]!]))
        at = base - 1
      }
      for (; at < target; at++) apply(cursor, raw.commits[at + 1]!.changes)
      const files = [...cursor].map(([id, path]) => ({ id, path }))
      last = { index, files }
      return files
    },
  }
}
