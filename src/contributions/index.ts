/** Who contributed, where and when: what the screens draw for a selection. No DOM, no Pixi. */

import type { Contribution, History } from '../history'
import { buildTimeline, type Period } from '../timeline'

export interface Selection {
  /** The Author's email. */
  author?: string
  /** The Path of a Directory or File; `''` or nothing is everywhere. */
  path?: string
  /** Nothing is all time. */
  period?: Period
}

export interface Author {
  email: string
  /** The name on their latest Contribution. */
  name: string
}

export interface Person {
  author: Author
  contributions: number
  first: Date
  last: Date
  /** The Path of the place they worked in most. */
  place?: string
}

export interface Place {
  path: string
  kind: 'file' | 'directory'
  /** The Files in it at the end of the period. */
  files: number
  contributions: number
  people: number
  top: Author
}

export interface Year {
  year: number
  contributions: number
  people: number
  top?: Author
  /** The Path of the place with the most Contributions that year. */
  place?: string
}

export interface Bar {
  year: number
  /** 1 to 4. */
  quarter: number
  /** Contributions by each of `topAuthors`, then by everyone else. */
  counts: number[]
  /** Contributions by everyone, whichever Author is selected. */
  total: number
}

export interface Headline {
  contributions: number
  people: number
  /** The two Authors with the most Contributions. */
  top: { author: Author; contributions: number }[]
  /** The Path of the place with the most Contributions. */
  place?: string
  /** The year of the period with the most Contributions, if the period spans several. */
  busiestYear?: number
}

export interface Answer {
  headline: Headline
  /** Most Contributions first, whichever Author is selected. */
  people: Person[]
  /** What is directly under the Path at the end of the period, most Contributions first. */
  places: Place[]
  /** Every year of the history, newest first, whichever period is selected. */
  years: Year[]
  /** Every quarter of the history, oldest first, whichever period is selected. */
  bars: Bar[]
}

export interface Contributions {
  /** The three Authors with the most Contributions in the whole repository. */
  topAuthors: Author[]
  query(selection: Selection): Answer
  /**
   * Visits every File of every Contribution the selection counts, oldest first. The end of the
   * period only says where Files are: what is dated after it is visited too, for the caller to
   * bound by time, so that playing does not have to ask again for the tree.
   */
  work(selection: Selection, visit: (contribution: Contribution, file: number) => void): void
}

/** True if `path` is `dir` or under it, by whole segments. */
const under = (path: string | undefined, dir: string) => !dir || (path !== undefined && (path === dir || path.startsWith(dir + '/')))

const quarterOf = (date: Date) => date.getUTCFullYear() * 4 + Math.floor(date.getUTCMonth() / 3)

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

const bump = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1)

/** The key with the highest count; `tie` orders equal counts. */
function most<K>(counts: Map<K, number>, tie: (a: K, b: K) => number): K | undefined {
  let best: [K, number] | undefined
  for (const [key, n] of counts) if (!best || n > best[1] || (n === best[1] && tie(key, best[0]) < 0)) best = [key, n]
  return best?.[0]
}

interface Child {
  path: string
  kind: 'file' | 'directory'
  files: number
}

/** What is directly under `dir`, keyed by the next segment. A chain of lone Directories is one child. */
function childrenOf(paths: Iterable<string>, dir: string): Map<string, Child> {
  const prefix = dir && dir + '/'
  const below = new Map<string, string[]>()
  for (const path of paths) if (path.startsWith(prefix)) push(below, path.slice(prefix.length).split('/', 1)[0]!, path)
  const children = new Map<string, Child>()
  for (const [segment, files] of below) {
    let path = prefix + segment
    const kind = files[0] === path ? 'file' : 'directory'
    // Go down while everything below is in one and the same Directory.
    while (kind === 'directory') {
      const rest = files[0]!.slice(path.length + 1)
      const slash = rest.indexOf('/')
      const next = `${path}/${rest.slice(0, slash)}`
      if (slash < 0 || !files.every((f) => f.startsWith(next + '/'))) break
      path = next
    }
    children.set(segment, { path, kind, files: files.length })
  }
  return children
}

export function buildContributions(history: History): Contributions {
  const all = history.contributions
  const lastCommit = history.commits.length - 1
  const timeline = buildTimeline(history.commits.map((c) => c.date.getTime()))

  // Where each File was from each Commit that added, moved or deleted (no Path) it.
  const moves = new Map<number, { commit: number; path?: string }[]>()
  history.commits.forEach((_, commit) => {
    for (const ch of history.changesAt(commit)) {
      if (ch.kind !== 'modified') push(moves, ch.file, { commit, path: ch.kind === 'deleted' ? undefined : ch.path })
    }
  })
  /** The last Path the File had up to `commit`, or its first one if it was not on the main line yet. */
  const pathBy = (file: number, commit: number) => {
    const list = moves.get(file)
    return list?.findLast((m) => m.commit <= commit && m.path !== undefined)?.path ?? list?.[0]?.path
  }

  // Per Contribution, the Paths of its Files at the time. Merged work is timed by its own date.
  const then = all.map((c) => {
    const commit = c.hash === history.commits[c.commit]!.hash ? c.commit : Math.min(c.commit, timeline.commitAt(c.date.getTime()))
    return c.files.map((file) => pathBy(file, commit))
  })

  const byFile = new Map<number, number[]>()
  const byAuthor = new Map<string, number[]>()
  const authors = new Map<string, Author>()
  const totals = new Map<string, number>()
  all.forEach((c, i) => {
    for (const file of c.files) push(byFile, file, i)
    push(byAuthor, c.email, i)
    authors.set(c.email, { email: c.email, name: c.name })
    bump(totals, c.email)
  })
  const ranked = [...totals.keys()].sort((a, b) => totals.get(b)! - totals.get(a)! || (a < b ? -1 : 1))
  const rank = new Map(ranked.map((email, i) => [email, i]))
  const byRank = (a: string, b: string) => rank.get(a)! - rank.get(b)!
  const byName = (a: string, b: string) => (a < b ? -1 : 1)
  const top = ranked.slice(0, 3)

  const final = new Map(history.filesAt(lastCommit).map((f) => [f.id, f.path]))
  const everything = all.map((_, i) => i)
  const firstQuarter = all.length ? quarterOf(all[0]!.date) : 0
  const lastQuarter = all.length ? quarterOf(all[all.length - 1]!.date) : -1
  const within = (c: Contribution, period: Selection['period']) => !period || (c.date.getTime() >= period.from && c.date.getTime() < period.to)
  const endOf = (period: Selection['period']) => (period ? timeline.commitAt(period.to - 1) : lastCommit)
  const pathsAt = (commit: number) => new Map(history.filesAt(commit).map((f) => [f.id, f.path]))
  /** True if File `k` of Contribution `i` was under `path` then, is at the end of the period or is at the last Commit. */
  const isUnder = (i: number, k: number, atEnd: Map<number, string>, path: string) => {
    const file = all[i]!.files[k]!
    return under(then[i]![k], path) || under(atEnd.get(file), path) || under(final.get(file), path)
  }

  /** Everything that does not depend on the Author, so that switching Authors does not redo it. */
  function scope(path: string, period: Selection['period']) {
    const atEnd = pathsAt(endOf(period))
    const children = childrenOf(atEnd.values(), path)

    let matches = everything
    if (path) {
      // Only the Files that were ever under the Path can put a Contribution there.
      const found = new Set<number>()
      for (const [file, list] of moves) {
        if (list.some((m) => under(m.path, path))) for (const i of byFile.get(file) ?? []) found.add(i)
      }
      matches = [...found]
        .filter((i) => all[i]!.files.some((_, k) => isUnder(i, k, atEnd, path)))
        .sort((a, b) => a - b)
    }

    // A large history names the same Paths over and over, so each is looked up once, as is each Contribution.
    const prefix = path && path + '/'
    const childByPath = new Map<string, Child | null>()
    const childAt = (p: string) => {
      let child = childByPath.get(p)
      if (child === undefined) {
        const found = p.startsWith(prefix) ? children.get(p.slice(prefix.length).split('/', 1)[0]!) : undefined
        childByPath.set(p, (child = found && under(p, found.path) ? found : null))
      }
      return child
    }
    const cache = new Array<Child[] | undefined>(all.length)
    /** The places the Contribution is in: each of its Files at the time, at the end of the period and at the last Commit. */
    const placesOf = (i: number) => {
      let places = cache[i]
      if (places) return places
      places = cache[i] = []
      const files = all[i]!.files
      for (let k = 0; k < files.length; k++) {
        const now = atEnd.get(files[k]!)
        const later = final.get(files[k]!)
        for (const p of [then[i]![k], now, later === now ? undefined : later]) {
          const child = p === undefined ? null : childAt(p)
          if (child && !places.includes(child)) places.push(child)
        }
      }
      return places
    }
    // At the Root, only Directories count as the place someone worked in most.
    const notable = (child: Child) => path !== '' || child.kind === 'directory'

    const people = new Map<string, { n: number; first: Date; last: Date; places: Map<string, number> }>()
    const totalPerQuarter = new Map<number, number>()
    for (const i of matches) {
      const c = all[i]!
      bump(totalPerQuarter, quarterOf(c.date))
      if (!within(c, period)) continue
      let person = people.get(c.email)
      if (!person) people.set(c.email, (person = { n: 0, first: c.date, last: c.date, places: new Map() }))
      person.n++
      person.last = c.date
      for (const child of placesOf(i)) if (notable(child)) bump(person.places, child.path)
    }
    const list: Person[] = [...people]
      .sort(([a, p], [b, q]) => q.n - p.n || byRank(a, b))
      .map(([email, p]) => ({ author: authors.get(email)!, contributions: p.n, first: p.first, last: p.last, place: most(p.places, byName) }))

    return { matches, set: new Set(matches), placesOf, notable, people: list, totalPerQuarter }
  }

  let memo: { key: string; value: ReturnType<typeof scope> } | undefined

  return {
    topAuthors: top.map((email) => authors.get(email)!),
    work({ author, path = '', period }, visit) {
      const atEnd = period ? pathsAt(endOf(period)) : final
      all.forEach((c, i) => {
        if ((author !== undefined && c.email !== author) || (period && c.date.getTime() < period.from)) return
        c.files.forEach((file, k) => {
          if (isUnder(i, k, atEnd, path)) visit(c, file)
        })
      })
    },
    query({ author, path = '', period }) {
      const key = JSON.stringify([path, period?.from, period?.to])
      if (memo?.key !== key) memo = { key, value: scope(path, period) }
      const { matches, set, placesOf, notable, people, totalPerQuarter } = memo.value
      const mine = author === undefined ? matches : (byAuthor.get(author) ?? []).filter((i) => set.has(i))

      const bars: Bar[] = []
      for (let q = firstQuarter; q <= lastQuarter; q++) {
        bars.push({ year: Math.floor(q / 4), quarter: (q % 4) + 1, counts: new Array<number>(top.length + 1).fill(0), total: totalPerQuarter.get(q) ?? 0 })
      }
      const years = new Map<number, { n: number; by: Map<string, number>; at: Map<string, number> }>()
      const places = new Map<Child, { n: number; by: Map<string, number> }>()
      const by = new Map<string, number>()
      let count = 0
      for (const i of mine) {
        const c = all[i]!
        const slot = top.indexOf(c.email)
        bars[quarterOf(c.date) - firstQuarter]!.counts[slot < 0 ? top.length : slot]!++
        const y = c.date.getUTCFullYear()
        let year = years.get(y)
        if (!year) years.set(y, (year = { n: 0, by: new Map(), at: new Map() }))
        year.n++
        bump(year.by, c.email)
        const children = placesOf(i)
        for (const child of children) if (notable(child)) bump(year.at, child.path)
        if (!within(c, period)) continue
        count++
        bump(by, c.email)
        for (const child of children) {
          let place = places.get(child)
          if (!place) places.set(child, (place = { n: 0, by: new Map() }))
          place.n++
          bump(place.by, c.email)
        }
      }

      const placeList = [...places].sort(([a, p], [b, q]) => q.n - p.n || byName(a.path, b.path))
      const yearList: Year[] = []
      for (let y = Math.floor(lastQuarter / 4); y >= Math.floor(firstQuarter / 4); y--) {
        const year = years.get(y)
        const who = year && most(year.by, byRank)
        yearList.push({ year: y, contributions: year?.n ?? 0, people: year?.by.size ?? 0, top: who === undefined ? undefined : authors.get(who), place: year && most(year.at, byName) })
      }

      const from = period ? new Date(period.from).getUTCFullYear() : -Infinity
      const to = period ? new Date(period.to - 1).getUTCFullYear() : Infinity
      const busiest = yearList.filter((y) => y.year >= from && y.year <= to && y.contributions)
      busiest.sort((a, b) => b.contributions - a.contributions)

      return {
        headline: {
          contributions: count,
          people: by.size,
          top: [...by]
            .sort(([a, m], [b, n]) => n - m || byRank(a, b))
            .slice(0, 2)
            .map(([email, n]) => ({ author: authors.get(email)!, contributions: n })),
          place: placeList.find(([child]) => notable(child))?.[0].path,
          busiestYear: from === to ? undefined : busiest[0]?.year,
        },
        people,
        places: placeList.map(([child, p]) => ({ ...child, contributions: p.n, people: p.by.size, top: authors.get(most(p.by, byRank)!)! })),
        years: yearList,
        bars,
      }
    },
  }
}
