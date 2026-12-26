/** What the controls say and which colours they use. No DOM, no Pixi. */

import type { Author, Headline } from '../contributions'
import type { Period } from '../timeline'

/** The colour of the tree, the lists and the Timeline while nothing is selected (ADR 0004). */
export const CALM_COLOR = '#4c8fd6'
/** The colour of what is selected. */
export const HIGHLIGHT_COLOR = '#ffb13d'
/** The colour of something that is part of the selection, or not. */
export const colorFor = (selected: boolean) => (selected ? HIGHLIGHT_COLOR : CALM_COLOR)

/** A `#rrggbb` colour as a number, for the canvas. */
export const rgb = (color: string) => parseInt(color.slice(1), 16)

export type Tab = 'where' | 'who'

/** The Directory above a Path, `''` at the Root. */
export const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))

/** A Path as shown inside `base`: without it. */
export const shortPath = (path: string, base: string) => (base && path.startsWith(base + '/') ? path.slice(base.length + 1) : path)

/** The rows of a list whose name contains `text`, ignoring case. A row that leads back up always stays. */
export function matching<R extends { name: string; up?: boolean }>(rows: R[], text: string): R[] {
  const part = text.toLowerCase()
  return part ? rows.filter((r) => r.up || r.name.toLowerCase().includes(part)) : rows
}

/** A row kept in its place after it has gone. */
export type Held<R> = R & { gone?: boolean }

/** `rows` in the order of the keys of `before`, new ones at the end. One that is gone keeps its place and cannot be picked. */
export function keepOrder<R extends { key: string; pick(): void }>(before: Held<R>[], rows: R[]): Held<R>[] {
  const left = new Map(rows.map((r) => [r.key, r]))
  const kept = before.map((old) => {
    const row = left.get(old.key)
    left.delete(old.key)
    return row ?? { ...old, gone: true, pick() {} }
  })
  return [...kept, ...left.values()]
}

/** Whether one of the changed Paths is the row's Path or under it. */
export const touches = (changed: readonly string[], row: string) => changed.some((path) => path === row || path.startsWith(row + '/'))

/** A period by the years it touches. */
export function periodText(p: Period): string {
  const [a, b] = [p.from, p.to - 1].map((ms) => new Date(ms).getUTCFullYear())
  return a === b ? String(a) : `${a} to ${b}`
}

const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

const share = (n: number, of: number) => `${Math.round((100 * n) / Math.max(1, of))}%`

/** The headline: who made how many Contributions where. */
export function headlineText(h: Headline, o: { author?: Author; path: string; repo: string; period?: Period }): string {
  const who = o.author ? o.author.name : count(h.people, 'person', 'people')
  return `${who} made ${count(h.contributions, 'contribution')} in ${o.path || o.repo}${o.period ? `, ${periodText(o.period)}` : ''}`
}

/** The line under the headline. */
export function subText(h: Headline, o: { author?: Author; path: string }): string {
  if (!h.contributions) return 'Nothing here. Clear one of your choices to see more.'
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

/** What a screen reader says of a row of a list: its name without the slash of a Directory, its Contributions and its sub line. */
export const rowLabel = (name: string, contributions: number, sub: string) => [name.replace(/\/$/, ''), count(contributions, 'contribution'), sub].join(', ')

/** A piece of a one-line slot. Only a name is cut short when the line is too long. */
export interface Part {
  text: string
  name?: boolean
}

/**
 * The pieces of a name that is cut short each on its own: an Author's name, the local part and the domain of the
 * email that follows it where names collide. On one line the email is cut from its end before the name.
 */
export const namePieces = (name: string): string[] => /^(.*?)( \(.*)(@[^@]*\))$/.exec(name)?.slice(1) ?? [name]

/** An Author's name and, where it shares the name, its email, for a row with a line for each. For display only. */
export function nameAndEmail(name: string): { name: string; email?: string } {
  const [first = name, ...rest] = namePieces(name)
  return rest.length ? { name: first, email: rest.join('').slice(2, -1) } : { name }
}

/** The headline and the line under it as three slots of one line each, for a phone, so that nothing moves while the period does. */
export function slotLines(h: Headline, o: { author?: Author; path: string; repo: string; period?: Period }): [string, Part[], Part[]] {
  const dot = { text: ' · ' }
  const name = (text: string): Part => ({ text, name: true })
  const where: Part[] = [o.author ? name(o.author.name) : { text: count(h.people, 'person', 'people') }, dot, name(o.path || o.repo)]
  if (o.period) where.push(dot, { text: periodText(o.period) })
  const detail: Part[] = []
  if (!h.contributions) detail.push({ text: 'Nothing here. Clear a choice to see more.' })
  else if (o.author) {
    if (h.place) detail.push({ text: 'Most in ' }, name(shortPath(h.place, o.path)))
    if (h.busiestYear !== undefined) {
      if (detail.length) detail.push(dot)
      detail.push({ text: `Busiest ${h.busiestYear}` })
    }
  } else {
    for (const t of h.top) {
      if (detail.length) detail.push(dot)
      detail.push(name(t.author.name), { text: ` ${share(t.contributions, h.contributions)}` })
    }
  }
  return [count(h.contributions, 'contribution'), where, detail]
}

export { count }
