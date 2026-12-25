import { MediaQuery } from 'svelte/reactivity'
import { heightsFor, landing, recent, type Level, type Touch } from '../sheet'

/** As long as the transition in Controls. */
const MOVE_MS = 280

/** From this width, Who and Where show side by side; below it, one of them at a time. */
export const wide = new MediaQuery('min-width: 768px')
/** Moves up by `px` what the sheet pushes up. */
export const lifted = (px: number) => (wide.current || !px ? undefined : `translateY(${-px}px)`)

const calm = new MediaQuery('prefers-reduced-motion: reduce')

/** On a phone, the lists are in a sheet pulled up over the tree. All heights are in px. */
class Sheet {
  level = $state<Level>('down')
  /** Measured by Controls, Timeline and Sheet. */
  screen = $state(0)
  stage = $state(0)
  when = $state(0)
  bar = $state(0)
  /** The list in view has a search, which on a phone is a field that its button opens. */
  searchable = $state(false)
  finding = $state(false)

  /** On its way to a height by itself. */
  gliding = $state(false)
  private timer = 0
  /** How much is seen during a drag. */
  private dragged = $state<number>()
  private from = { y: 0, seen: 0 }
  private trail: Touch[] = []

  private readonly heights = $derived(heightsFor(this))
  private readonly at = $derived(this.heights[this.level])
  /** How much of the sheet is above the bottom of the screen. */
  readonly seen = $derived(this.dragged ?? this.at)
  readonly moving = $derived(this.gliding || this.dragged !== undefined)
  /** How far it is pulled up, which pushes up the Timeline and covers as much of the tree. */
  readonly push = $derived(this.seen - this.bar)
  /** Room for the lists. It changes only when the sheet starts or stops, so that they are not laid out on every frame. */
  readonly room = $derived((this.moving ? this.heights.full : this.at) - this.bar)
  /** How much of the tree the camera has to keep off, `undefined` while there is no tree to see. */
  readonly cover = $derived(this.level === 'full' ? undefined : this.at - this.bar)

  get down() {
    return !wide.current && this.level === 'down'
  }
  /** Nothing of the tree is in view. */
  get buried() {
    return !wide.current && this.level === 'full'
  }

  go(to: Level) {
    clearTimeout(this.timer)
    this.gliding = !calm.current && (to !== this.level || this.dragged !== undefined)
    this.dragged = undefined
    this.level = to
    if (this.gliding) this.timer = window.setTimeout(() => (this.gliding = false), MOVE_MS)
  }

  /** Takes hold of the sheet, `seen` px of it in view, where the finger went down: a quick flick can be a single move. */
  grab(at: Touch, seen: number) {
    clearTimeout(this.timer)
    this.gliding = false
    this.dragged = seen
    this.from = { y: at.y, seen }
    this.trail = [at]
  }

  /** Times are those of the events, as a slow frame hands them over late. */
  drag(at: Touch) {
    this.trail = [...recent(this.trail, at.t), at]
    this.dragged = Math.min(this.heights.full, Math.max(this.bar, this.from.seen + this.from.y - at.y))
  }

  /** Where it goes when let go at `now`. */
  landing(now: number) {
    return landing(this.heights, this.seen, this.trail, now)
  }
}
export const sheet = new Sheet()
