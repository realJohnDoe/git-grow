/** The only module that knows the History File format. */

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'moved'

export interface HistoryCommit {
  hash: string
  date: Date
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
  commits: { hash: string; date: string; changes: RawChange[] }[]
}

export interface History {
  /** The Commits, oldest first. */
  commits: HistoryCommit[]
  /** The Files that exist after the Commit at `index`. */
  filesAt(index: number): HistoryFileEntry[]
  /** `filesAt(i)` for every Commit in order, computed in one pass. */
  snapshots(): Generator<HistoryFileEntry[]>
}

export function loadHistory(json: unknown): History {
  const raw = json as RawHistory
  if (!Array.isArray(raw?.commits)) throw new Error('Not a History File')
  return {
    commits: raw.commits.map((c) => ({ hash: c.hash, date: new Date(c.date) })),
    filesAt(index) {
      let last: HistoryFileEntry[] = []
      let i = 0
      for (const files of this.snapshots()) {
        last = files
        if (i++ === index) break
      }
      return last
    },
    *snapshots() {
      const files = new Map<number, string>()
      for (const commit of raw.commits) {
        for (const ch of commit.changes) {
          if (ch.kind === 'deleted') files.delete(ch.file)
          else files.set(ch.file, ch.path)
        }
        yield [...files].map(([id, path]) => ({ id, path }))
      }
    },
  }
}
