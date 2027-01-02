import type { Answer, Author, Found } from '../contributions'
import type { RepoRow } from '../project'
import type { Period, Timeline } from '../timeline'
import type { Tab } from './words.ts'

/**
 * All the UI reads: the current time and Commit, and what is selected. The canvas and the
 * layout stay outside Svelte, so nothing about Nodes lives here.
 */
export const view = $state<{
  timeline: Timeline | undefined
  /** The time of the tree shown: the end of the period. */
  time: number
  /** From the first Commit to `time`; `undefined` is all time. */
  period: Period | undefined
  /** The Commit shown, -1 before the first. */
  index: number
  /** The entries of the history. */
  total: number
  /** The number of the Commit shown, and how many there are: a repository leaving the Project is not one. */
  commit: number
  commits: number
  /** The repositories of the user's own files shown, by name; `undefined` with an Example Repo. */
  own: RepoRow[] | undefined
  files: number
  playing: boolean
  /** The speed of the first load's playback, while it runs. */
  intro: number | undefined
  /** A pointer is dragging the end of the period. */
  dragging: boolean
  /** The tree is zoomed or panned by hand. */
  moved: boolean
  /** Where the button up leads: the Directory above the selected Path, in the wide layout above the one flown to. `''` is the Root. */
  up: string
  /** The Example Repos for the menu, and the menu's value. */
  repos: { name: string; label: string }[]
  repo: string
  /** The Example Repo being loaded, which the menu shows meanwhile. */
  loading: string | undefined
  /**
   * The last load, if it failed: the name of the file or of the Example Repo. `otherVersion`: it is a History File in
   * another format. `twice`: the name is that of two repositories chosen together. `project`: the file is a Project
   * file, which is `bad` (damaged, or of another version) or was chosen with other files.
   */
  error: { name: string; own: boolean; otherVersion: boolean; twice?: boolean; project?: 'bad' | 'alone' } | undefined
  /** What the headline calls the repository. */
  repoName: string
  /** The selected Author, if any. */
  author: Author | undefined
  /** The selected Path; `''` is everywhere. */
  path: string
  /** The selected Path is that of a File. */
  file: boolean
  tab: Tab
  /** The tab is Who because a File was selected, not by hand. */
  sent: boolean
  /** The px at the bottom of the tree that the sheet with the lists covers where it last came to rest with some of the tree in view. */
  covered: number
}>({ timeline: undefined, time: 0, period: undefined, index: -1, total: 0, commit: 0, commits: 0, own: undefined, files: 0, playing: false, intro: undefined, dragging: false, moved: false, up: '', repos: [], repo: '', loading: undefined, error: undefined, repoName: 'the repository', author: undefined, path: '', file: false, tab: 'where', sent: false, covered: 0 })

/** An Author or a Path is selected. */
export const anySelected = () => view.author !== undefined || view.path !== ''

/** The answer for the selection. Large (one row per Author), so it is not made reactive inside. */
class Shown {
  answer = $state.raw<Answer | undefined>(undefined)
  /** The date of the last Change in the selected Path at the end of the period, `undefined` without either. */
  changed = $state<string>()
  /** What is found for the text in the field of Where, `undefined` while there is none. */
  found = $state.raw<Found[] | undefined>(undefined)
  /** How many repositories have been opened, so that the lists start afresh with each. */
  opened = $state(0)
  /** The Paths the tree's effects last started on, and when, for the rows to flash with them. */
  landed: { paths: readonly string[]; at: number } = $state.raw({ paths: [], at: -Infinity })
}
export const shown = new Shown()

/** What the controls ask for, set by main.ts. */
export const actions: {
  /** Moves the end of the period, which always starts at the first Commit. */
  moveEnd(time: number): void
  /** Brings the period and the lists up to the tree at once, as at the end of a drag. */
  catchUp(): void
  toggle(): void
  /** Selects an Author, or clears them when they are selected already. */
  pickAuthor(author: Author): void
  /** Selects a Path, or clears it when it is selected already. */
  pickPath(path: string): void
  /** Finds Files and Directories below the selected Path by name; `''` ends the search. */
  find(text: string): void
  clearAuthor(): void
  clearPath(): void
  reset(): void
  /** Back to what is selected, or to the whole tree: undoes the zoom and pan and clears nothing. */
  goBack(): void
  /** Back to the whole tree: undoes the zoom and pan and clears the selected Path. */
  showTree(): void
  openRepo(name: string): void
  chooseFile(): void
  removeRepo(name: string): void
  /** Sets or, with `undefined`, clears the End Date of a repository. */
  setEnd(name: string, end: string | undefined): void
  renameProject(name: string): void
  /** Downloads the Project shown as a Project file. */
  saveProject(): void
} = {
  moveEnd() {},
  catchUp() {},
  toggle() {},
  pickAuthor() {},
  pickPath() {},
  find() {},
  clearAuthor() {},
  clearPath() {},
  reset() {},
  goBack() {},
  showTree() {},
  openRepo() {},
  chooseFile() {},
  removeRepo() {},
  setEnd() {},
  renameProject() {},
  saveProject() {},
}
