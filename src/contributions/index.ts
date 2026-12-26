/** Who contributed, where and when: what the screens draw for a selection. No DOM, no Pixi. */

import { isPerson } from '../authors'
import { weigher } from '../heat'
import type { Contribution, History } from '../history'
import { latest } from '../latest.ts'
import { barMonths, barOf, barStart, buildTimeline, type Period } from '../timeline'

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
  /** The name on their latest Contribution, followed by the email if another Author has the same one. */
  name: string
  /**
   * If another Author has the same name, what tells them apart in little room: the local part of the email
   * without a leading number and `+`, or the domain where that is the same too.
   */
  tag?: string
  /** Not a person: a bot, or an agent whose work no person merged. */
  bot: boolean
}

/** Whether an Author with this Heat goes before another as the one a place names: a person before any bot, then by Heat. */
export const leads = (a: { author: Author; heat: number }, b: { author: Author; heat: number }) => (a.author.bot === b.author.bot ? a.heat > b.heat : b.author.bot)

export interface Person {
  author: Author
  contributions: number
  /** How many of the Contributions each agent did that they merged the work of. */
  agents: { name: string; contributions: number }[]
  /** Their Contributions, each halving with time like a File's Heat, at the end of the period. */
  heat: number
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
  /** The Contributions to it, each halving with time like a File's Heat, at the end of the period. */
  heat: number
  people: number
  bots: number
  /** The person with the largest share of the Heat, or the bot if no person worked there. */
  top: Author
}

/** A File or Directory found by its name. Its numbers are those of a `Place`. */
export type Found = Pick<Place, 'path' | 'kind' | 'contributions' | 'heat'>

/** A month or a quarter, as `barMonths` says for the Timeline. */
export interface Bar {
  /** Its first moment, in ms, and that of the next bar. */
  from: number
  to: number
  /** Contributions by the selected Author, or by everyone. */
  count: number
}

export interface Headline {
  contributions: number
  people: number
  bots: number
  /** The year of the period with the most Contributions, if the period spans several. */
  busiestYear?: number
}

export interface Answer {
  headline: Headline
  /** People before bots, each highest Heat first, whichever Author is selected. */
  people: Person[]
  /** What is directly under the Path at the end of the period, highest Heat first. */
  places: Place[]
  /** Every bar of the history, oldest first, whichever period is selected. */
  bars: Bar[]
}

export interface Contributions {
  /** The Author with this email, who must have a Contribution. */
  author(email: string): Author
  /** What a link calls the Author with this email: their name, and only where others share it the email. */
  linkName(email: string): string
  /** The Author a link means, if there is one. A name that several share means none of them. */
  linked(name: string): Author | undefined
  query(selection: Selection): Answer
  /**
   * Every File and Directory below the Path at the end of the period whose name contains `text`, or whose
   * whole Path does if `text` has a `/`, ignoring case. Highest Heat first, and also those without a Contribution.
   */
  find(text: string, selection: Selection): Found[]
  /**
   * Says of a File whether all its work counts for the Path, because it is there at the end of the
   * period or at the last Commit. Of any other File only the work done while it was there counts.
   */
  holds(path: string, period?: Period): (file: number) => boolean
  /**
   * Visits every File of every Contribution the selection counts, oldest first. The end of the
   * period only says where Files are: what is dated after it is visited too, for the caller to
   * bound by time, so that playing does not have to ask again for the tree.
   */
  work(selection: Selection, visit: (contribution: Contribution, file: number) => void): void
  /**
   * Like `work`, but visits each Directory once for every Contribution that counts for it: one of
   * its Files was in it then, is at the end of the period or is at the last Commit, as in `places`.
   */
  workDirs(selection: Selection, visit: (contribution: Contribution, dir: string) => void): void
}

/** True if `path` is `dir` or under it, by whole segments. */
const under = (path: string | undefined, dir: string) => !dir || (path !== undefined && (path === dir || path.startsWith(dir + '/')))

function push<K, V>(map: Map<K, V[]>, key: K, value: V) {
  const list = map.get(key)
  if (list) list.push(value)
  else map.set(key, [value])
}

const bump = <K>(map: Map<K, number>, key: K) => map.set(key, (map.get(key) ?? 0) + 1)

/** The key with the highest count; `tie` orders equal counts. */
function most<K>(counts: Iterable<[K, number]>, tie: (a: K, b: K) => number): K | undefined {
  let best: [K, number] | undefined
  for (const [key, n] of counts) if (!best || n > best[1] || (n === best[1] && tie(key, best[0]) < 0)) best = [key, n]
  return best?.[0]
}

/** The number of no Path at all, or of nothing else that is numbered. */
const NONE = -1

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

  // Every question goes over every File of every Contribution, 150,000 of them in django, so these and
  // the Paths are numbered and kept in flat arrays. What a Path means for a question is worked out once per Path.
  const paths: string[] = []
  const numbers = new Map<string, number>()
  const numberOf = (path: string) => {
    let n = numbers.get(path)
    if (n === undefined) numbers.set(path, (n = paths.push(path) - 1))
    return n
  }

  // Where each File was from each Commit that added, moved or deleted (no Path) it.
  const moves = new Map<number, { commit: number; path: number }[]>()
  history.commits.forEach((_, commit) => {
    for (const ch of history.changesAt(commit)) {
      if (ch.kind !== 'modified') push(moves, ch.file, { commit, path: ch.kind === 'deleted' ? NONE : numberOf(ch.path) })
    }
  })
  /** The last Path the File had up to `commit`, or its first one if it was not on the main line yet. */
  const pathBy = (file: number, commit: number) => {
    const list = moves.get(file)
    return list?.findLast((m) => m.commit <= commit && m.path !== NONE)?.path ?? list?.[0]?.path ?? NONE
  }

  // The Files of Contribution `i` are `fileAt[k]` for `k` from `starts[i]` to `starts[i + 1]`, and
  // `thenAt[k]` is the Path of each at the time. Merged work is timed by its own date.
  const starts = [0]
  for (const c of all) starts.push(starts[starts.length - 1]! + c.files.length)
  const fileAt = new Int32Array(starts[all.length]!)
  const thenAt = new Int32Array(fileAt.length)
  let files = 0
  for (const file of moves.keys()) files = Math.max(files, file + 1)
  all.forEach((c, i) => {
    const commit = c.hash === history.commits[c.commit]!.hash ? c.commit : Math.min(c.commit, timeline.commitAt(c.date.getTime()))
    c.files.forEach((file, j) => {
      fileAt[starts[i]! + j] = file
      thenAt[starts[i]! + j] = pathBy(file, commit)
      files = Math.max(files, file + 1)
    })
  })

  const byAuthor = new Map<string, number[]>()
  const authors = new Map<string, Author>()
  all.forEach((c, i) => {
    push(byAuthor, c.email, i)
    authors.set(c.email, { email: c.email, name: c.name, bot: !isPerson(c.name) })
  })
  // Over the whole repository, so that a name does not change with the selection.
  const named = new Map<string, Author[]>()
  for (const a of authors.values()) push(named, a.name, a)
  // Without the account number of a GitHub noreply address, which says nothing and takes the room of the name.
  const local = ({ email }: Author) => email.split('@')[0]!.replace(/^\d+\+/, '')
  for (const same of named.values()) {
    if (same.length === 1) continue
    for (const a of same) a.tag = same.some((b) => b !== a && local(b) === local(a)) ? a.email.slice(a.email.indexOf('@') + 1) : local(a)
  }
  const byLinkName = new Map<string, Author>()
  const linkNames = new Map<string, string>()
  for (const a of authors.values()) {
    const shared = a.tag !== undefined
    const link = shared || !a.name ? a.email : a.name
    byLinkName.set(link, a)
    linkNames.set(a.email, link)
    if (shared) a.name += ` (${a.email})`
  }
  /** The Authors, most Contributions first, and the place of each in that order. */
  const ranked = [...byAuthor].sort(([a, m], [b, n]) => n.length - m.length || (a < b ? -1 : 1)).map(([email]) => email)
  const rank = new Map(ranked.map((email, i) => [email, i]))
  const byName = (a: string, b: string) => (a < b ? -1 : 1)

  const months = barMonths(timeline)
  const times = all.map((c) => c.date.getTime())
  const weight = weigher(history)
  /** What each Contribution adds to a Heat, once divided by the weight at the time asked for. Work dated after the last Commit adds nothing, as in the tree. */
  const weights = times.map((time) => (time > timeline.end ? 0 : weight(time)))
  const ranks = all.map((c) => rank.get(c.email)!)
  const barAt = times.map((time) => barOf(time, months))
  const yearAt = all.map((c) => c.date.getUTCFullYear())
  const firstBar = barAt[0] ?? 0
  const lastBar = barAt[barAt.length - 1] ?? -1

  const endOf = (period: Selection['period']) => (period ? timeline.commitAt(period.to - 1) : lastCommit)
  /** The Path of each File after a Commit, by File id. */
  const pathsAt = (commit: number) => {
    const at = new Int32Array(files).fill(NONE)
    for (const [file, list] of moves) {
      let i = list.length - 1
      while (i >= 0 && list[i]!.commit > commit) i--
      if (i >= 0) at[file] = list[i]!.path
    }
    return at
  }
  const final = pathsAt(lastCommit)

  /** For each Path, whether it is `dir` or under it, and which of `segments` it continues `dir` with. */
  const inside = latest((dir: string) => {
    const prefix = dir && dir + '/'
    const segments: string[] = []
    const seen = new Map<string, number>()
    const segmentOf = new Int32Array(paths.length).fill(NONE)
    const isUnder = Uint8Array.from(paths, (path, n) => {
      if (path.startsWith(prefix)) {
        const segment = path.slice(prefix.length).split('/', 1)[0]!
        if (!seen.has(segment)) seen.set(segment, segments.push(segment) - 1)
        segmentOf[n] = seen.get(segment)!
      }
      return under(path, dir) ? 1 : 0
    })
    return { isUnder, segments, segmentOf }
  })

  /** Everything that does not depend on the Author, so that switching Authors does not redo it. */
  const scope = latest((path: string, from: number, to: number, end: number) => {
    const { isUnder, segments, segmentOf } = inside(path)
    const atEnd = pathsAt(end)
    const byPath = childrenOf(Array.from(atEnd.filter((p) => p !== NONE), (p) => paths[p]!), path)
    const children = segments.map((segment) => byPath.get(segment))
    // Which child each Path is in. A child that is a chain of Directories does not hold all of its first one.
    const childAt = segmentOf.map((s, p) => (s !== NONE && children[s] && under(paths[p], children[s].path) ? s : NONE))
    // At the Root, only Directories count as the place someone worked in most.
    const notable = (child: Child) => path !== '' || child.kind === 'directory'

    /** The weight at the end of the period. */
    const now = weight(Math.min(to - 1, timeline.end))
    /** An Author's Contributions to each child, their Heat, and the last Contribution counted there. */
    const counts = new Int32Array(segments.length)
    const heats = new Float64Array(segments.length)
    const counted = new Int32Array(segments.length).fill(NONE)
    let touched: number[] = []
    const count = (p: number, i: number) => {
      const s = p === NONE ? NONE : childAt[p]!
      if (s === NONE || counted[s] === i) return
      counted[s] = i
      if (counts[s]!++ === 0) touched.push(s)
      heats[s]! += weights[i]! / now
    }
    // These run once per Contribution or File, and are functions of their own so that the browser
    // compiles them early: written out in the loop over the Authors, the first answers took about twice as long.
    /** Whether a File of the Contribution was under the Path then, is at the end of the period or is at the last Commit. */
    const isIn = (i: number) => {
      for (let k = starts[i]!; k < starts[i + 1]!; k++) {
        const file = fileAt[k]!
        // NONE is under nothing.
        if (isUnder[thenAt[k]!] || isUnder[atEnd[file]!] || isUnder[final[file]!]) return true
      }
      return false
    }
    /** Counts a Contribution once in every child that one of its Files was in at those same three times. */
    const countPlaces = (i: number) => {
      for (let k = starts[i]!; k < starts[i + 1]!; k++) {
        const file = fileAt[k]!
        count(thenAt[k]!, i)
        count(atEnd[file]!, i)
        count(final[file]!, i)
      }
    }

    /** Whether each Contribution is in the Path, whatever its date. */
    const matches = new Uint8Array(all.length)
    /** Who contributed in the period, by rank, with their Contributions to each child and the Heat of those. */
    const workers: { person: Person; places: [Child, number, number][] }[] = []
    for (const email of ranked) {
      let contributions = 0
      let heat = 0
      let first = NONE
      let last = NONE
      const agents = new Map<string, number>()
      for (const i of byAuthor.get(email)!) {
        if (path && !isIn(i)) continue
        matches[i] = 1
        if (times[i]! < from || times[i]! >= to) continue
        contributions++
        heat += weights[i]! / now
        if (first === NONE) first = i
        last = i
        const { agent } = all[i]!
        if (agent) bump(agents, agent)
        countPlaces(i)
      }
      if (!contributions) continue
      const places = touched.map((s): [Child, number, number] => [children[s]!, counts[s]!, heats[s]!])
      for (const s of touched) counts[s] = heats[s] = 0
      touched = []
      const place = most(places.filter(([child]) => notable(child)).map(([child, n]) => [child, n]), (a, b) => byName(a.path, b.path))?.path
      workers.push({ person: { author: authors.get(email)!, contributions, agents: Array.from(agents, ([name, contributions]) => ({ name, contributions })), heat, first: all[first]!.date, last: all[last]!.date, place }, places })
    }
    // The sort is stable, so equals stay by rank.
    const people = workers.map((w) => w.person).sort((a, b) => Number(a.author.bot) - Number(b.author.bot) || b.heat - a.heat || b.contributions - a.contributions)

    return { matches, workers, people }
  })

  /** The Directories each Path is in, by its number, worked out when first asked for. */
  const chains: string[][] = []
  const dirsOf = (p: number) => (chains[p] ??= paths[p]!.split('/').slice(0, -1).map((_, i, names) => names.slice(0, i + 1).join('/')))

  /** `work`, also saying which Paths the File had then, has at the end of the period and at the last Commit. */
  function eachFile(
    { author, path = '', period }: Selection,
    visit: (i: number, file: number, then: number, atEnd: number, final: number) => void,
  ) {
    const { isUnder } = inside(path)
    const atEnd = period ? pathsAt(endOf(period)) : final
    all.forEach((c, i) => {
      if ((author !== undefined && c.email !== author) || (period && times[i]! < period.from)) return
      for (let k = starts[i]!; k < starts[i + 1]!; k++) {
        const file = fileAt[k]!
        const then = thenAt[k]!
        const end = atEnd[file]!
        const last = final[file]!
        if (!path || isUnder[then] || isUnder[end] || isUnder[last]) visit(i, file, then, end, last)
      }
    })
  }

  return {
    author: (email) => authors.get(email)!,
    linkName: (email) => linkNames.get(email)!,
    linked: (name) => byLinkName.get(name) ?? authors.get(name),
    holds(path, period) {
      const { isUnder } = inside(path)
      const atEnd = period ? pathsAt(endOf(period)) : final
      return (file) => !path || !!(isUnder[atEnd[file]!] || isUnder[final[file]!])
    },
    work(selection, visit) {
      eachFile(selection, (i, file) => visit(all[i]!, file))
    },
    workDirs(selection, visit) {
      /** The last Contribution visited for each Directory. */
      const counted = new Map<string, number>()
      eachFile(selection, (i, _, ...at) => {
        for (const p of at) {
          if (p === NONE) continue
          for (const dir of dirsOf(p)) {
            if (counted.get(dir) === i) continue
            counted.set(dir, i)
            visit(all[i]!, dir)
          }
        }
      })
    },
    query({ author, path = '', period }) {
      const { matches, workers, people } = scope(path, period?.from ?? -Infinity, period?.to ?? Infinity, endOf(period))
      const chosen = author === undefined ? workers : workers.filter((w) => w.person.author.email === author)
      const only = author === undefined ? undefined : (rank.get(author) ?? NONE)

      const bars: Bar[] = []
      for (let q = firstBar; q <= lastBar; q++) {
        bars.push({ from: barStart(q, months), to: barStart(q + 1, months), count: 0 })
      }
      const years = new Map<number, number>()
      for (let i = 0; i < matches.length; i++) {
        if (!matches[i]) continue
        if (only !== undefined && ranks[i] !== only) continue
        bars[barAt[i]! - firstBar]!.count++
        bump(years, yearAt[i]!)
      }

      const places = new Map<Child, { contributions: number; heat: number; people: number; bots: number; top: { author: Author; heat: number } }>()
      for (const { person, places: worked } of chosen) {
        for (const [child, n, heat] of worked) {
          let place = places.get(child)
          const share = { author: person.author, heat }
          if (!place) places.set(child, (place = { contributions: 0, heat: 0, people: 0, bots: 0, top: share }))
          place.contributions += n
          place.heat += heat
          place[person.author.bot ? 'bots' : 'people']++
          // By rank, so of equal shares the first one stays.
          if (leads(share, place.top)) place.top = share
        }
      }

      const from = period ? new Date(period.from).getUTCFullYear() : -Infinity
      const to = period ? new Date(period.to - 1).getUTCFullYear() : Infinity
      // The latest of equally busy years.
      const busiest = most([...years].filter(([y]) => y >= from && y <= to), (a, b) => b - a)

      const bots = chosen.filter((w) => w.person.author.bot).length
      return {
        headline: {
          contributions: chosen.reduce((sum, w) => sum + w.person.contributions, 0),
          people: chosen.length - bots,
          bots,
          busiestYear: from === to ? undefined : busiest,
        },
        people,
        places: [...places]
          .map(([child, { top, ...counts }]) => ({ ...child, ...counts, top: top.author }))
          .sort((a, b) => b.heat - a.heat || b.contributions - a.contributions || byName(a.path, b.path)),
        bars,
      }
    },
    find(text, { author, path = '', period }) {
      const end = endOf(period)
      const part = text.toLowerCase()
      const prefix = path && path + '/'
      const matches = (at: string, kind: Place['kind']) => {
        // As the rows show it.
        const shown = kind === 'directory' ? at + '/' : at
        return (part.includes('/') ? shown : shown.slice(at.lastIndexOf('/') + 1)).toLowerCase().includes(part)
      }

      interface Match extends Found {
        /** The nearest match it is in. */
        outer?: Match
        /** The last Contribution counted. */
        counted: number
      }
      /** The nearest match that each living Path below the selected one is or is in. */
      const nearest = new Map<string, Match | undefined>()
      const found: Match[] = []
      const add = (at: string, kind: Place['kind']): Match | undefined => {
        if (!at.startsWith(prefix) || nearest.has(at)) return nearest.get(at)
        const slash = at.lastIndexOf('/')
        const outer = slash < 0 ? undefined : add(at.slice(0, slash), 'directory')
        let match = outer
        if (matches(at, kind)) found.push((match = { path: at, kind, contributions: 0, heat: 0, outer, counted: NONE }))
        nearest.set(at, match)
        return match
      }
      for (const p of pathsAt(end)) if (p !== NONE) add(paths[p]!, 'file')
      if (!found.length) return []

      // A Path that is gone still counts for the Directories it was in.
      const matchAt = paths.map((at) => {
        while (at && !nearest.has(at)) at = at.slice(0, Math.max(0, at.lastIndexOf('/')))
        return nearest.get(at)
      })
      const to = period?.to ?? Infinity
      const now = weight(Math.min(to - 1, timeline.end))
      const count = (p: number, i: number) => {
        // What was counted already was counted for all it is in, too.
        for (let match = p === NONE ? undefined : matchAt[p]; match && match.counted !== i; match = match.outer) {
          match.counted = i
          match.contributions++
          match.heat += weights[i]! / now
        }
      }
      eachFile({ author, path, period }, (i, _, then, atEnd, final) => {
        if (times[i]! >= to) return
        count(then, i)
        count(atEnd, i)
        count(final, i)
      })
      return found
        .map(({ path, kind, contributions, heat }) => ({ path, kind, contributions, heat }))
        .sort((a, b) => b.heat - a.heat || b.contributions - a.contributions || byName(a.path, b.path))
    },
  }
}
