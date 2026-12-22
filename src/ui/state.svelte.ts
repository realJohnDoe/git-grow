import type { Answer, Author } from '../contributions'
import type { Timeline } from '../timeline'
import type { Tab } from './words.ts'

/**
 * All the UI reads: the current time and Commit, and what is selected. The canvas and the
 * layout stay outside Svelte, so nothing about Nodes lives here.
 */
export const view = $state<{
  timeline: Timeline | undefined
  time: number
  /** The Commit shown, -1 before the first. */
  index: number
  total: number
  files: number
  playing: boolean
  /** The Example Repos for the menu, and the menu's value. */
  repos: { name: string; label: string }[]
  repo: string
  /** What the headline calls the repository. */
  repoName: string
  /** The selected Author, if any. */
  author: Author | undefined
  /** The selected Path; `''` is everywhere. */
  path: string
  tab: Tab
}>({ timeline: undefined, time: 0, index: -1, total: 0, files: 0, playing: false, repos: [], repo: '', repoName: 'the repository', author: undefined, path: '', tab: 'who' })

/** The answer for the selection. Large (one row per Author), so it is not made reactive inside. */
class Shown {
  answer = $state.raw<Answer | undefined>(undefined)
  /** The three Authors with the most Contributions in the whole repository. */
  top = $state.raw<Author[]>([])
}
export const shown = new Shown()

/** What the controls ask for, set by main.ts. */
export const actions: {
  seek(time: number): void
  toggle(): void
  /** Selects an Author, or clears them when they are selected already. */
  pickAuthor(author: Author): void
  /** Selects a Path, or clears it when it is selected already. */
  pickPath(path: string): void
  clearAuthor(): void
  clearPath(): void
  reset(): void
  openRepo(value: string): void
} = {
  seek() {},
  toggle() {},
  pickAuthor() {},
  pickPath() {},
  clearAuthor() {},
  clearPath() {},
  reset() {},
  openRepo() {},
}
