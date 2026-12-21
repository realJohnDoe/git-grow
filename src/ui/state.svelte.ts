import type { Timeline } from '../timeline'

/**
 * All the UI reads: the current time and Commit. The canvas and the layout stay
 * outside Svelte, so nothing about Nodes lives here.
 */
export const view = $state<{
  timeline: Timeline | undefined
  time: number
  /** The Commit shown, -1 before the first. */
  index: number
  total: number
  files: number
  playing: boolean
}>({ timeline: undefined, time: 0, index: -1, total: 0, files: 0, playing: false })

/** What the controls ask for, set by main.ts. */
export const actions: { seek(time: number): void; toggle(): void } = {
  seek() {},
  toggle() {},
}
