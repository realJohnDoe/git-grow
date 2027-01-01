/** Reads the History File format, which besides this module only `src/project/` knows. */

import { isAgent, isPerson } from '../authors'
import { FORMAT } from './format.ts'

export type ChangeKind = 'added' | 'modified' | 'deleted' | 'moved'

export interface HistoryCommit {
  hash: string
  date: Date
  /** The Author's email (their identity) and name, after `.mailmap`. */
  email: string
  name: string
  /** Not a commit but where a repository left the Project at its End Date: its Changes are nobody's work. */
  left?: true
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

interface RawCommit {
  hash: string
  date: string
  email: string
  name: string
}

export interface RawHistory {
  format: number
  /** `merged` is there on merges only. */
  commits: (RawCommit & { left?: true; changes: RawChange[]; merged?: (RawCommit & { files: number[] })[] })[]
}

/** What one Commit does to one File (a Change). */
export type HistoryChange = RawChange

/** One Author's work on some Files at one time. */
export interface Contribution {
  /** The commit it was made in, which is not a Commit of the main line if a merge brought it in. */
  hash: string
  date: Date
  /** The Author's email and name. An agent's are those of whoever merged its work, or its name for both if no person did. */
  email: string
  name: string
  /** The name of the agent that did the work, if a person merged it. */
  agent?: string
  /** The index of the Commit that brought it to the main line. */
  commit: number
  /** The ids of the Files. Empty when the work never reached the main line. */
  files: readonly number[]
}

export interface History {
  /** The Commits, oldest first. */
  commits: HistoryCommit[]
  /** The Contributions, by date, oldest first. */
  contributions: readonly Contribution[]
  /** The Changes of the Commit at `index`. */
  changesAt(index: number): readonly HistoryChange[]
  /**
   * The Files that exist after the Commit at `index`. Cheap to call again for the
   * same or a nearby Commit, so callers may call it every frame. The array is
   * shared between calls with the same `index`, and the entries between all calls: do not modify them.
   */
  filesAt(index: number): HistoryFileEntry[]
  /** Every Path a File ever had. */
  paths(): Set<string>
}

/** A copy of the living Files is kept before every this many Commits. */
const CHECKPOINT_EVERY = 256

function apply(files: Map<number, HistoryFileEntry>, changes: RawChange[]) {
  for (const ch of changes) {
    if (ch.kind === 'deleted') files.delete(ch.file)
    else if (files.get(ch.file)?.path !== ch.path) files.set(ch.file, { id: ch.file, path: ch.path })
  }
}

function contributionsOf(commits: RawHistory['commits']): Contribution[] {
  const all: Contribution[] = []
  const add = ({ hash, date, email, name }: RawCommit, commit: number, files: number[], merger?: RawCommit) => {
    const work = { hash, date: new Date(date), commit, files }
    if (!isAgent(name)) all.push({ ...work, email, name })
    else if (merger && isPerson(merger.name)) all.push({ ...work, email: merger.email, name: merger.name, agent: name })
    // Not by its address, which can be that of a person who has work of their own.
    else all.push({ ...work, email: name, name })
  }
  commits.forEach((c, i) => {
    if (c.left) return
    const changed = c.changes.map((ch) => ch.file)
    if (!c.merged) {
      add(c, i, changed)
      return
    }
    for (const m of c.merged) add(m, i, m.files, c)
    // The merger only did what no merged commit accounts for.
    const credited = new Set(c.merged.flatMap((m) => m.files))
    const own = changed.filter((file) => !credited.has(file))
    if (own.length) add(c, i, own)
  })
  return all.sort((a, b) => a.date.getTime() - b.date.getTime())
}

/** A History File, but in another `format` than this app reads. */
export class OtherVersionError extends Error {}

/** `json` as a History File, if it is one of this format. */
export function rawHistory(json: unknown): RawHistory {
  const raw = json as RawHistory
  if (!Array.isArray(raw?.commits)) throw new Error('Not a History File')
  if (raw.format !== FORMAT) throw new OtherVersionError('Made with another version of git-grow')
  return raw
}

export function loadHistory(json: unknown): History {
  const raw = rawHistory(json)

  // checkpoints[j] is the Files before Commit j * CHECKPOINT_EVERY, so any Commit is
  // at most CHECKPOINT_EVERY Commits of Changes away from one. Kept as arrays, which are
  // several times cheaper to copy than a Map.
  const checkpoints: HistoryFileEntry[][] = []
  const running = new Map<number, HistoryFileEntry>()
  raw.commits.forEach((c, i) => {
    if (i % CHECKPOINT_EVERY === 0) checkpoints.push([...running.values()])
    apply(running, c.changes)
  })

  // The Files after Commit `at`, moved forward as the app steps through the Commits.
  let cursor = new Map<number, HistoryFileEntry>()
  let at = -1
  let last: { index: number; files: HistoryFileEntry[] } | undefined

  return {
    commits: raw.commits.map((c) => ({ hash: c.hash, date: new Date(c.date), email: c.email, name: c.name, left: c.left })),
    contributions: contributionsOf(raw.commits),
    paths: () => new Set(raw.commits.flatMap((c) => c.changes.map((ch) => ch.path))),
    changesAt: (index) => raw.commits[index]?.changes ?? [],
    filesAt(index) {
      if (last?.index === index) return last.files
      const target = Math.min(Math.max(index, -1), raw.commits.length - 1)
      const base = Math.floor(Math.max(target, 0) / CHECKPOINT_EVERY) * CHECKPOINT_EVERY
      if (at > target || at < base - 1) {
        cursor = new Map(checkpoints[base / CHECKPOINT_EVERY]!.map((f) => [f.id, f]))
        at = base - 1
      }
      for (; at < target; at++) apply(cursor, raw.commits[at + 1]!.changes)
      const files = [...cursor.values()]
      last = { index, files }
      return files
    },
  }
}
