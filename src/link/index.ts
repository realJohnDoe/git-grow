/** What is selected, as the part of the address after `#`. No DOM, no Pixi. */

export interface Link {
  /** The name of an Example Repo. */
  repo?: string
  /** `''` or nothing is everywhere. */
  path?: string
  /** What `linkName` of the Contributions calls the Author. */
  author?: string
  /** The end of the Period, in ms. Nothing is all time. */
  until?: number
}

/** Leaves out what is not selected. The end is rounded down to a second, as Commit Dates have no more than that. */
export function writeLink({ repo, path, author, until }: Link): string {
  const parts = new URLSearchParams()
  if (repo) parts.set('repo', repo)
  if (path) parts.set('path', path)
  if (author) parts.set('author', author)
  if (until !== undefined) parts.set('until', new Date(until).toISOString().slice(0, 19) + 'Z')
  // Neither needs an escape after the `#`, and Paths read better without.
  return parts.toString().replaceAll('%2F', '/').replaceAll('%3A', ':')
}

export function readLink(text: string): Link {
  const parts = new URLSearchParams(text)
  const until = Date.parse(parts.get('until') ?? '')
  return {
    repo: parts.get('repo') || undefined,
    path: parts.get('path') || undefined,
    author: parts.get('author') || undefined,
    until: Number.isNaN(until) ? undefined : until,
  }
}
