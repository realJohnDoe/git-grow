/** Where the sheet with the lists stops on a phone, and where it goes after a drag or a flick. No DOM. */

export type Level = 'down' | 'half' | 'full'

/** The height in px of the screen, of the tree and the Timeline while the sheet is down, and of the sheet's bar. */
export interface Sizes {
  screen: number
  stage: number
  when: number
  bar: number
}

/** The px of the sheet in view at each Level. */
export type Heights = Record<Level, number>

/** A flick, in px per ms: goes on to the next height, however far it was dragged. */
const FLICK = 0.4
/** Only the end of a drag counts as a flick, in ms. */
const RECENT = 100

/** The Timeline is above the tree, and the sheet covers only the tree, so that the Timeline stays in view. */
export function heightsFor({ screen, stage, when, bar }: Sizes): Heights {
  // The whole tree. The other limit is for a screen too low for everything, whose page scrolls.
  const full = Math.max(bar, Math.min(screen - when, bar + stage))
  // Keeps two fifths of the tree in view, or enough for its buttons and some of it below them.
  const half = Math.min(full, bar + Math.max(0, stage - Math.max(120, 0.42 * stage)))
  return { down: bar, half, full }
}

/** Where a finger was, and when. */
export interface Touch {
  y: number
  t: number
}

/** The part of a drag that says how fast the finger is at `now`. */
export const recent = (trail: readonly Touch[], now: number) => trail.filter((p) => now - p.t < RECENT)

/** The Level a sheet let go at `now` goes to, with `seen` px in view: the next one after a flick, else the nearest. */
export function landing(heights: Heights, seen: number, trail: readonly Touch[], now: number): Level {
  const last = recent(trail, now)
  const [a, b] = [last[0], last.at(-1)]
  const speed = a && b && b.t > a.t ? (a.y - b.y) / (b.t - a.t) : 0
  const levels: Level[] = ['down', 'half', 'full']
  const next = speed > FLICK ? levels.find((l) => heights[l] > seen) : speed < -FLICK ? levels.findLast((l) => heights[l] < seen) : undefined
  return next ?? levels.reduce((x, y) => (Math.abs(heights[y] - seen) < Math.abs(heights[x] - seen) ? y : x))
}
