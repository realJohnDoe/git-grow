/** Several History Files seen together as one Project, each repository a top-level Directory of it. No DOM, no Pixi. */

import { rawHistory, type RawHistory } from '../history'
import { FORMAT } from '../history/format.ts'

export const PROJECT_NAME = 'My project'

/** What a repository is called: the name of its History File without the ending. */
export const repoName = (file: string) => file.replace(/(\.history)?\.json$/, '') || file

const DAY_MS = 86_400_000

/** One repository of the Project as the Repos panel lists it. */
export interface RepoRow {
  name: string
  /** Its Files after its last Commit. */
  files: number
  /** The days (UTC) of its first and last Commit, as `YYYY-MM-DD`. */
  first: string
  last: string
  /** Its End Date, as `YYYY-MM-DD`. */
  end?: string
}

/** The row of a repository, from its History File. */
export function repoRow(file: string, json: unknown, end?: string): RepoRow {
  const { commits } = rawHistory(json)
  const living = new Set<number>()
  for (const c of commits) {
    for (const ch of c.changes) {
      if (ch.kind === 'deleted') living.delete(ch.file)
      else living.add(ch.file)
    }
  }
  const days = commits.map((c) => new Date(c.date).toISOString().slice(0, 10)).sort()
  return { name: repoName(file), files: living.size, first: days[0] ?? '', last: days[days.length - 1] ?? '', end }
}

/** `repos` with `added`: one with the name of a repository already there takes its place and keeps its End Date. */
export function addRepos<R extends { name: string; end?: string }>(repos: readonly R[], added: readonly R[]): R[] {
  return [
    ...repos.filter((old) => !added.some((repo) => repo.name === old.name)),
    ...added.map((repo) => ({ ...repo, end: repos.find((old) => old.name === repo.name)?.end })),
  ]
}

/** A Path among the repositories `before`, as it is among those `after`: with or without its repository's name. */
export function movedPath(path: string, before: readonly string[], after: readonly string[]): string {
  if (!path || before.length > 1 === after.length > 1) return path
  if (after.length > 1) return `${before[0]}/${path}`
  return path.startsWith(`${after[0]}/`) ? path.slice(after[0]!.length + 1) : ''
}

/** What is wrong with one of the files, named here. */
export class FileError extends Error {
  constructor(
    readonly file: string,
    cause: unknown,
  ) {
    super(file, { cause })
  }
}

/** Two of the files give their repository the same name, which is the message. */
export class SameNameError extends Error {}

/**
 * One History File of several, which are not changed. With two or more, every Path starts with its repository's name,
 * and File ids are shifted so that no two repositories share one. The Commits are by time, but each repository's stay
 * in their order, also where its Commit Dates run backwards: a Commit goes by the latest date up to it in its
 * repository. Equal times go by name.
 *
 * A repository with an `end` (`YYYY-MM-DD`) has no Commits after that day (UTC). As that day ends, one more entry,
 * marked `left`, deletes all its Files.
 */
export function mergeHistories(files: readonly { name: string; json: unknown; end?: string }[]): RawHistory {
  const repos = files.map(({ name, json, end }) => ({ file: name, name: repoName(name), json, end })).sort((a, b) => (a.name < b.name ? -1 : 1))
  const twice = repos.find((repo, i) => repo.name === repos[i + 1]?.name)
  if (twice) throw new SameNameError(twice.name)
  /** The first File id of the repository at hand, and of the next. */
  let offset = 0
  let next = 0
  const shift = (id: number) => {
    next = Math.max(next, offset + id + 1)
    return offset + id
  }
  const commits = repos.flatMap(({ file, name, json, end }) => {
    offset = next
    const prefix = repos.length > 1 ? `${name}/` : ''
    const leaves = end ? Date.parse(end) + DAY_MS : Infinity
    let upTo = -Infinity
    try {
      const kept = rawHistory(json)
        .commits.map((c) => ({
          at: (upTo = Math.max(upTo, Date.parse(c.date))),
          commit: {
            ...c,
            changes: c.changes.map((ch) => ({ ...ch, file: shift(ch.file), path: prefix + ch.path })),
            ...(c.merged && { merged: c.merged.map((m) => ({ ...m, files: m.files.map(shift) })) }),
          } as RawHistory['commits'][number],
        }))
        .filter(({ at }) => at < leaves)
      if (!end) return kept
      const living = new Map<number, string>()
      for (const { commit } of kept) {
        for (const ch of commit.changes) {
          if (ch.kind === 'deleted') living.delete(ch.file)
          else living.set(ch.file, ch.path)
        }
      }
      if (!living.size) return kept
      const changes = Array.from(living, ([file, path]) => ({ file, kind: 'deleted' as const, path }))
      return [...kept, { at: leaves, commit: { hash: '', date: new Date(leaves).toISOString(), email: '', name: '', left: true as const, changes } }]
    } catch (e) {
      throw new FileError(file, e)
    }
  })
  // The sort is stable.
  return { format: FORMAT, commits: commits.sort((a, b) => a.at - b.at).map(({ commit }) => commit) }
}
