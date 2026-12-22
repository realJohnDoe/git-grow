/** What the controls say and which colour and list a tap leads to. No DOM, no Pixi. */

import type { Author, Headline } from '../contributions'
import type { Period } from '../timeline'

/** The colours of the three Authors with the most Contributions. More could not be told apart reliably, also by colour-blind people. */
export const TOP_COLORS = ['#338ced', '#d28e05', '#e24d8b']
export const OTHERS_COLOR = '#8a99ab'
/** An Author outside the top three, once selected. */
export const PICKED_COLOR = '#f2f6fa'

/** A `#rrggbb` colour as a number, for the canvas. */
export const rgb = (color: string) => parseInt(color.slice(1), 16)

export type Tab = 'who' | 'where' | 'when'

export interface Choice {
  /** The selected Author's email. */
  author?: string
  /** The selected Path; `''` is everywhere. */
  path: string
}

/** The colour of an Author: their own if in the top three, else grey, or white while selected. */
export function personColor(email: string, top: readonly Author[], selected?: string): string {
  const i = top.findIndex((a) => a.email === email)
  return TOP_COLORS[i] ?? (email === selected ? PICKED_COLOR : OTHERS_COLOR)
}

/** Tapping a person selects them and opens Where; tapping them again clears them. */
export function afterPerson(now: Choice, email: string): { author?: string; tab: Tab } {
  return now.author === email ? { tab: 'who' } : { author: email, tab: 'where' }
}

/** Tapping a Path selects it and opens Who, or Where if a person is selected; tapping it again clears it. */
export function afterPath(now: Choice, path: string): { path: string; tab: Tab } {
  const on = path !== '' && path !== now.path
  return { path: on ? path : '', tab: on && now.author === undefined ? 'who' : 'where' }
}

/** The Directory a tap on a Node of the tree selects: a File stands for the Directory it is in. */
export const directoryOf = (path: string, file: boolean) => (file ? path.slice(0, Math.max(0, path.lastIndexOf('/'))) : path)

/** The Directory above a Path, `''` at the Root. */
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** A Path as shown inside `base`: without it. */
export const shortPath = (path: string, base: string) => (base && path.startsWith(base + '/') ? path.slice(base.length + 1) : path)

/** A period by the years it touches. */
export function periodText(p: Period): string {
  const [a, b] = [p.from, p.to - 1].map((ms) => new Date(ms).getUTCFullYear())
  return a === b ? String(a) : `${a} to ${b}`
}

/** Selecting or clearing a period: a selected one opens Who, or Where if a person is selected. */
export const afterPeriod = (now: Choice, period: Period | undefined): Tab => (!period ? 'when' : now.author === undefined ? 'who' : 'where')

const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

const share = (n: number, of: number) => `${Math.round((100 * n) / Math.max(1, of))}%`

/** The headline: who made how many Contributions where. */
export function headlineText(h: Headline, o: { author?: Author; path: string; repo: string; period?: Period }): string {
  const who = o.author ? o.author.name : count(h.people, 'person', 'people')
  return `${who} made ${count(h.contributions, 'contribution')} in ${o.path || o.repo}${o.period ? `, ${periodText(o.period)}` : ''}`
}

/** The line under the headline. */
export function subText(h: Headline, o: { author?: Author; path: string }): string {
  if (!h.contributions) return 'Nothing here. Clear one of the choices below to see more.'
  if (o.author) {
    const parts = []
    if (h.place) parts.push(`Most in ${shortPath(h.place, o.path)}.`)
    if (h.busiestYear !== undefined) parts.push(`Busiest year: ${h.busiestYear}.`)
    return parts.join(' ')
  }
  const [first, second] = h.top
  if (!first) return ''
  if (!second) return `All by ${first.author.name}.`
  return `Most by ${first.author.name} (${share(first.contributions, h.contributions)}), then ${second.author.name} (${share(second.contributions, h.contributions)}).`
}

export { count }
