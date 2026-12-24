import { MediaQuery } from 'svelte/reactivity'

/** PROTOTYPE for #143, to be thrown away: the pull-up sheet, with every way it could behave. */

/** The questions of #143, and their answers. The first is the default; the rest come from the page's address. */
export const QUESTIONS = {
  down: { label: 'While down', options: { tabs: 'Tabs only', peek: 'Tabs and first rows' } },
  open: { label: 'Opens to', options: { two: 'Half, then full', one: 'One height' } },
  pick: { label: 'After picking a row', options: { stay: 'Stays', down: 'Goes down' } },
  time: { label: 'Timeline, sheet fully open', options: { cover: 'Covered', show: 'In view' } },
} as const
type Question = keyof typeof QUESTIONS

const asked = new URLSearchParams(location.search)
export const variant = $state(
  Object.fromEntries(
    Object.entries(QUESTIONS).map(([q, { options }]) => {
      const given = asked.get(q) ?? ''
      return [q, given in options ? given : Object.keys(options)[0]!]
    }),
  ) as Record<Question, string>,
)

/** Changes the variant and the address with it, so that a variant can be linked to. */
export function vary(question: Question, answer: string) {
  variant[question] = answer
  sheet.go('down')
  const url = new URL(location.href)
  url.searchParams.set(question, answer)
  window.history.replaceState(null, '', url)
}

export type Level = 'down' | 'half' | 'full'

const MOVE_MS = 280
const ROW = 52
const HEADS = 28
/** A flick, in px per ms: goes on to the next height, however far it was dragged. */
const FLICK = 0.4

const calm = new MediaQuery('prefers-reduced-motion: reduce')

/** All heights are in px. `seen` is how much of the sheet is above the bottom of the screen. */
class Sheet {
  level = $state<Level>('down')
  /** Measured by Controls. */
  screen = $state(0)
  stage = $state(0)
  when = $state(0)
  bar = $state(0)

  /** How much is seen during a drag. */
  private dragged = $state<number>()
  /** On its way to a height by itself. */
  gliding = $state(false)
  private timer = 0

  readonly peek = $derived(variant.down === 'peek' ? HEADS + ROW * (this.screen >= 740 ? 2 : 1) : 0)
  readonly low = $derived(this.bar + this.peek)
  /** Keeps two fifths of the tree in view, or enough for its buttons and the details panel. */
  private readonly half = $derived(this.low + Math.max(0, this.stage - Math.max(120, 0.42 * this.stage)))
  /** Up to the headline. A screen too low for that, such as a phone on its side, gives up the headline. */
  private readonly full = $derived(
    Math.min(this.screen - 8, Math.max(this.low + this.stage + (variant.time === 'cover' ? this.when : 0), this.bar + 240)),
  )
  readonly at = $derived(this[this.level === 'down' ? 'low' : this.level])
  readonly seen = $derived(this.dragged ?? this.at)
  readonly moving = $derived(this.gliding || this.dragged !== undefined)
  /** How far the Timeline is pushed up. When the full sheet covers it, only the half one pushes it. */
  readonly push = $derived(Math.min(this.seen, variant.time === 'show' ? this.full : variant.open === 'two' ? this.half : this.low) - this.low)
  /** How much of the bottom of the tree is covered. */
  readonly covers = $derived(Math.max(this.push, this.seen - this.low - this.when))
  /** Room for the lists. It changes only when the sheet stops, so that they are not laid out on every frame. */
  readonly room = $derived((this.moving ? this.full : this.at) - this.bar)
  /** How much of the tree the camera has to keep off, `undefined` if there is no tree to see. */
  readonly cover = $derived(this.level === 'full' ? undefined : this.at - this.low)

  go(to: Level) {
    clearTimeout(this.timer)
    this.gliding = !calm.current && (to !== this.level || this.dragged !== undefined)
    this.dragged = undefined
    this.level = to
    if (this.gliding) this.timer = window.setTimeout(() => (this.gliding = false), MOVE_MS)
  }

  /** The height it opens to first. */
  open() {
    this.go(variant.open === 'two' ? 'half' : 'full')
  }

  private from = { y: 0, seen: 0 }
  private trail: { y: number; t: number }[] = []

  /** Takes hold of the sheet, `seen` px of it in view, where the finger went down: a quick flick can be a single move. */
  grab({ y, t }: { y: number; t: number }, seen: number) {
    clearTimeout(this.timer)
    this.gliding = false
    this.from = { y, seen }
    this.trail = [{ y, t }]
  }

  /** Times are those of the events, as a slow frame hands them over late. */
  drag(y: number, t: number) {
    this.trail = [...this.trail.filter((p) => t - p.t < 100), { y, t }]
    this.dragged = Math.min(this.full, Math.max(this.low, this.from.seen + this.from.y - y))
  }

  /** Lets go: on to the next height after a flick, else to the nearest. */
  drop(now: number) {
    const seen = this.dragged
    if (seen === undefined) return
    const recent = this.trail.filter((p) => now - p.t < 100)
    const [a, b] = [recent[0], recent.at(-1)]
    const speed = a && b && b.t > a.t ? (a.y - b.y) / (b.t - a.t) : 0
    const levels: [Level, number][] = [['down', this.low], ...(variant.open === 'two' ? [['half', this.half] as [Level, number]] : []), ['full', this.full]]
    const nearest = levels.reduce((x, y) => (Math.abs(y[1] - seen) < Math.abs(x[1] - seen) ? y : x))
    const next = speed > FLICK ? levels.find((l) => l[1] > seen) : speed < -FLICK ? levels.findLast((l) => l[1] < seen) : undefined
    this.go((next ?? nearest)[0])
  }
}
export const sheet = new Sheet()
