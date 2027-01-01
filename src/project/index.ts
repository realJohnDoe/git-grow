/** Several History Files seen together as one Project, each repository a top-level Directory of it. No DOM, no Pixi. */

import { rawHistory, type RawHistory } from '../history'
import { FORMAT } from '../history/format.ts'

export const PROJECT_NAME = 'My project'

/** What a repository is called: the name of its History File without the ending. */
export const repoName = (file: string) => file.replace(/(\.history)?\.json$/, '') || file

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
 * One History File of several, which are not changed. Every Path starts with its repository's name, and File ids
 * are shifted so that no two repositories share one. The Commits are by time, but each repository's stay in their
 * order, also where its Commit Dates run backwards: a Commit goes by the latest date up to it in its repository.
 * Equal times go by name.
 */
export function mergeHistories(files: readonly { name: string; json: unknown }[]): RawHistory {
  const repos = files.map(({ name, json }) => ({ file: name, name: repoName(name), json })).sort((a, b) => (a.name < b.name ? -1 : 1))
  const twice = repos.find((repo, i) => repo.name === repos[i + 1]?.name)
  if (twice) throw new SameNameError(twice.name)
  /** The first File id of the repository at hand, and of the next. */
  let offset = 0
  let next = 0
  const shift = (id: number) => {
    next = Math.max(next, offset + id + 1)
    return offset + id
  }
  const commits = repos.flatMap(({ file, name, json }) => {
    offset = next
    let upTo = -Infinity
    try {
      return rawHistory(json).commits.map((c) => ({
        at: (upTo = Math.max(upTo, Date.parse(c.date))),
        commit: {
          ...c,
          changes: c.changes.map((ch) => ({ ...ch, file: shift(ch.file), path: `${name}/${ch.path}` })),
          ...(c.merged && { merged: c.merged.map((m) => ({ ...m, files: m.files.map(shift) })) }),
        },
      }))
    } catch (e) {
      throw new FileError(file, e)
    }
  })
  // The sort is stable.
  return { format: FORMAT, commits: commits.sort((a, b) => a.at - b.at).map(({ commit }) => commit) }
}
