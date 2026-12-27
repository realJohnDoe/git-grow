/** What the controls say and which colours they use. No DOM, no Pixi. */

import type { Answer, Author, Person } from '../contributions'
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

/** The name of a File or Directory, without where it is. */
export const lastPart = (path: string) => path.slice(path.lastIndexOf('/') + 1)

/** A Path as shown inside `base`: without it. */
export const shortPath = (path: string, base: string) => (base && path.startsWith(base + '/') ? path.slice(base.length + 1) : path)

/** The rows of a list whose name contains `text`, ignoring case. A row that leads back up always stays. */
export function matching<R extends { name: string; up?: boolean }>(rows: R[], text: string): R[] {
  const part = text.toLowerCase()
  return part ? rows.filter((r) => r.up || r.name.toLowerCase().includes(part)) : rows
}

/** A row kept in its place after it has gone. */
export type Held<R> = R & { gone?: boolean }

/** `rows` in the order of the keys of `before`, new ones at the end, or of the people if there are bots after them. One that is gone keeps its place and cannot be picked. */
export function keepOrder<R extends { key: string; bot?: boolean; pick(): void }>(before: Held<R>[], rows: R[]): Held<R>[] {
  const left = new Map(rows.map((r) => [r.key, r]))
  const kept = before.map((old) => {
    const row = left.get(old.key)
    left.delete(old.key)
    return row ?? { ...old, gone: true, pick() {} }
  })
  return [...kept, ...left.values()].sort((a, b) => Number(a.bot ?? false) - Number(b.bot ?? false))
}

/** Whether one of the changed Paths is the row's Path or under it. */
export const touches = (changed: readonly string[], row: string) => changed.some((path) => path === row || path.startsWith(row + '/'))

/** A period by the years it touches. */
export function periodText(p: Period): string {
  const [a, b] = [p.from, p.to - 1].map((ms) => new Date(ms).getUTCFullYear())
  return a === b ? String(a) : `${a} to ${b}`
}

const count = (n: number, one: string, many = one + 's') => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** What a screen reader says of a row of a list: its name without the slash of a Directory, its Contributions and its sub line. */
export const rowLabel = (name: string, contributions: number, sub: string) => [name.replace(/\/$/, ''), count(contributions, 'contribution'), sub].join(', ')

/** A piece of a one-line slot. Only a name is cut short when the line is too long. */
export interface Part {
  text: string
  name?: boolean
  /** A Path, cut short at its start instead, as its end says more. */
  path?: boolean
}

const name = (text: string): Part => ({ text, name: true })

/** The month a period ends in, which is what "last" is measured from. Nothing for all time. */
const upTo = (p?: Period) => (p ? `up to ${new Date(p.to - 1).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}` : '')

/** What is selected, and the name of the repository. */
export interface Asked {
  author?: Author
  path: string
  repo: string
  period?: Period
  /** The date of the last Change in the Path. */
  changed?: string
}

/** How many people there are, and how many bots, if any. */
const whoCount = ({ people, bots }: Answer['headline'], and: string) =>
  [people || !bots ? count(people, 'person', 'people') : '', bots ? count(bots, 'bot') : ''].filter(Boolean).join(and)

/** How much of someone's work agents did, `''` if none. */
export const agentText = (agents: Person['agents'] = []) => agents.map((a) => `${a.contributions.toLocaleString('en-US')} with ${a.name}`).join(', ')

/** `agentText` for the selected Author, to follow the number of all their Contributions. */
function ofThem(a: Answer, { author }: Asked): string {
  const text = author && agentText(a.people.find((p) => p.author.email === author.email)?.agents)
  return text ? `, ${text}` : ''
}

/** The Authors a headline can name: a bot is only counted. */
const persons = (a: Answer) => a.people.map((p) => p.author).filter((author) => !author.bot)

/** How many people made how many Contributions where. */
function totalText(a: Answer, o: Asked): string {
  const h = a.headline
  const who = o.author ? '' : `${whoCount(h, ' and ')} made `
  return `${who}${count(h.contributions, 'contribution')} in ${o.path || o.repo}${o.period ? `, ${periodText(o.period)}` : ''}${ofThem(a, o)}`
}

/** One Author's name, or two. */
const names = (authors: Author[], text = (a: Author) => a.name) =>
  authors.slice(0, 2).flatMap((a, i): Part[] => (i ? [{ text: ' and ' }, name(text(a))] : [name(text(a))]))

/**
 * The headline: who was last active and where, as the first rows of Who and Where say. Heat never reaches
 * zero, so it doesn't say that anyone is active now, and the place is not said to be where these people worked.
 * It comes in lines of its own, which share one where they fit.
 */
export function headlineLines(a: Answer, o: Asked): Part[][] {
  if (!a.headline.contributions) return [[...(o.author ? [name(o.author.name), { text: ' made ' }] : []), name(totalText(a, o))]]
  const when = upTo(o.period)
  const place = a.places[0] && shortPath(a.places[0].path, o.path)
  if (o.author) return [[{ text: when && `U${when.slice(1)}, ` }, name(o.author.name), { text: ' was last active' }], [{ text: 'in ' }, name(place ?? (o.path || o.repo))]]
  const people = names(persons(a))
  const who = people.length ? [{ text: `Last active${when && ` ${when}`}: ` }, ...people, { text: '.' }] : [{ text: `Only bots were active${when && ` ${when}`}.` }]
  return place === undefined ? [who] : [who, [{ text: 'Last active place: ' }, name(place), { text: '.' }]]
}

/** The headline as one text. */
export const headlineText = (a: Answer, o: Asked) => headlineLines(a, o).map((line) => line.map((p) => p.text).join('')).join(' ')

/** The line under the headline. */
export function subText(a: Answer, o: Asked): string {
  if (!a.headline.contributions) return 'Nothing here. Clear one of your choices to see more.'
  const { busiestYear } = a.headline
  return `${totalText(a, o)}.${o.author && busiestYear !== undefined ? ` Busiest year: ${busiestYear}.` : ''}`
}

/**
 * The pieces of a name that is cut short each on its own: an Author's name, the local part and the domain of the
 * email that follows it where names collide. On a shared line the email is cut from its end before the name.
 */
export const namePieces = (name: string): string[] => /^(.*?)( \(.*)(@[^@]*\))$/.exec(name)?.slice(1) ?? [name]

/** An Author's name and, where it shares the name, its email, for a row with a line for each. For display only. */
export function nameAndEmail(name: string): { name: string; email?: string } {
  const [first = name, ...rest] = namePieces(name)
  return rest.length ? { name: first, email: rest.join('').slice(2, -1) } : { name }
}

/** An Author's name without the email, and what tells them apart where several share it. */
export const shortName = ({ name, tag }: Author) => ({ name: tag ? nameAndEmail(name).name : name, tag })

/** An Author on a line shared with others: one piece, so that it is cut once at most. */
const brief = (a: Author) => {
  const { name: bare, tag } = shortName(a)
  return tag ? `${bare} (${tag})` : bare
}

/**
 * The headline and the line under it as three slots of one line each, for a phone, so that nothing moves while the
 * period does: names, place, totals. With a Path selected: names, Path, last Change and total,
 * as the tabs have only the last part of the Path, and the lists say how many people and which place.
 */
export function slotLines(a: Answer, o: Asked): [Part[], Part[], Part[]] {
  const { contributions, busiestYear } = a.headline
  const total = count(contributions, 'contribution')
  const path: Part[] = [{ text: o.path, path: true }]
  if (!contributions) {
    const who = o.author ? [name(brief(o.author))] : [{ text: 'Nobody' }]
    const nothing = [{ text: 'Nothing here. Clear a choice to see more.' }]
    return o.path ? [who, path, nothing] : [who, nothing, [{ text: total }]]
  }
  const when = upTo(o.period)
  const people = names(o.author ? [o.author] : persons(a), brief)
  const who = people.length ? people : [{ text: 'Only bots' }]
  if (o.path) return [who, path, [{ text: `${o.changed ? `Changed ${o.changed} · ` : ''}${total}` }]]
  const [first] = a.places
  return [
    who,
    [{ text: `Last active${when && ` ${when}`}` }, ...(first ? [{ text: ' · ' }, name(first.path)] : [])],
    [{ text: o.author ? total + ofThem(a, o) + (busiestYear === undefined ? '' : ` · Busiest ${busiestYear}`) : `${whoCount(a.headline, ' · ')} · ${total}` }],
  ]
}

export { count }
