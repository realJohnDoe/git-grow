/** Who contributed, where and when: what the screens draw for a selection. No DOM, no Pixi. */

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
}

export interface Person {
  author: Author
  contributions: number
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
  /** The Author with the largest share of the Heat. */
  top: Author
}

/** A month or a quarter, as `barMonths` says for the Timeline. */
export interface Bar {
  /** Its first moment, in ms, and that of the next bar. */
  from: number
  to: number
  /** Contributions by each Author of `Answer.top`, then by everyone else. */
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
  /** The first of `people`, three at most: the Authors with the highest Heat, whichever Author is selected. */
  top: Author[]
  headline: Headline
  /** Highest Heat first, whichever Author is selected. */
  people: Person[]
  /** What is directly under the Path at the end of the period, highest Heat first. */
  places: Place[]
  /** Every bar of the history, oldest first, whichever period is selected. */
  bars: Bar[]
}

export interface Contributions {
  /** The Author with this email, who must have a Contribution. */
  author(email: string): Author
  /**
   * The emails of all Authors, in the order they get their colours: first the `top` of all time,
   * then whoever is in the `top` of the whole repository for any period from the first Commit, then
   * everyone else, both most Contributions first.
   */
  colorOrder: readonly string[]
  query(selection: Selection): Answer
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
  /** Of two Authors with equal shares of a place in `places`, whether `a` is its `top` rather than `b`. */
  outranks(a: string, b: string): boolean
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

/** How many Authors are coloured at the same time. */
const TOP = 3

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
    authors.set(c.email, { email: c.email, name: c.name })
  })
  // Over the whole repository, so that a name does not change with the selection.
  const named = new Map<string, number>()
  for (const { name } of authors.values()) bump(named, name)
  for (const a of authors.values()) if (named.get(a.name)! > 1) a.name += ` (${a.email})`
  /** The Authors, most Contributions first, and the place of each in that order. */
  const ranked = [...byAuthor].sort(([a, m], [b, n]) => n.length - m.length || (a < b ? -1 : 1)).map(([email]) => email)
  const rank = new Map(ranked.map((email, i) => [email, i]))
  const byName = (a: string, b: string) => (a < b ? -1 : 1)

  /**
   * The ranks of everyone ever in the top of the whole repository, for a period from the first Commit:
   * first the top of all time, which is what a repository opens with, then the others by rank.
   */
  function everTop(): Set<number> {
    // Heat halves for everyone alike, so the order of these sums is that of the Heat at any time.
    const sums = new Float64Array(ranked.length)
    const hottest = (some: number[]) => some.sort((a, b) => sums[b]! - sums[a]! || a - b).slice(0, TOP)
    const ever = new Set<number>()
    let top: number[] = []
    all.forEach((_, i) => {
      if (times[i]! < timeline.start || times[i]! > timeline.end) return
      const r = ranks[i]!
      sums[r]! += weights[i]!
      // Sums only grow, so only this Author can have come in.
      top = hottest([...top.filter((o) => o !== r), r])
      // A period ends after everything of the same time.
      if (times[i + 1] !== times[i]) for (const o of top) ever.add(o)
    })
    // All time also counts work from before the first Commit, so it can have a top of its own.
    all.forEach((_, i) => {
      if (times[i]! < timeline.start) sums[ranks[i]!]! += weights[i]!
    })
    return new Set([...hottest([...ranked.keys()]), ...[...ever].sort((a, b) => a - b)])
  }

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
      for (const i of byAuthor.get(email)!) {
        if (path && !isIn(i)) continue
        matches[i] = 1
        if (times[i]! < from || times[i]! >= to) continue
        contributions++
        heat += weights[i]! / now
        if (first === NONE) first = i
        last = i
        countPlaces(i)
      }
      if (!contributions) continue
      const places = touched.map((s): [Child, number, number] => [children[s]!, counts[s]!, heats[s]!])
      for (const s of touched) counts[s] = heats[s] = 0
      touched = []
      const place = most(places.filter(([child]) => notable(child)).map(([child, n]) => [child, n]), (a, b) => byName(a.path, b.path))?.path
      workers.push({ person: { author: authors.get(email)!, contributions, heat, first: all[first]!.date, last: all[last]!.date, place }, places })
    }
    // The sort is stable, so equal counts stay by rank.
    const byCount = workers.map((w) => w.person).sort((a, b) => b.contributions - a.contributions)
    const people = [...byCount].sort((a, b) => b.heat - a.heat)

    return { matches, notable, workers, byCount, people }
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

  const ever = everTop()

  return {
    colorOrder: [...[...ever].map((r) => ranked[r]!), ...ranked.filter((_, r) => !ever.has(r))],
    author: (email) => authors.get(email)!,
    outranks: (a, b) => rank.get(a)! < rank.get(b)!,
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
      const { matches, notable, workers, byCount, people } = scope(path, period?.from ?? -Infinity, period?.to ?? Infinity, endOf(period))
      const chosen = author === undefined ? workers : workers.filter((w) => w.person.author.email === author)
      const only = author === undefined ? undefined : (rank.get(author) ?? NONE)

      const top = people.slice(0, TOP).map((p) => p.author)
      /** Which of the `counts` of a bar each Author is in, by rank. */
      const slotOf = new Uint8Array(ranked.length).fill(top.length)
      top.forEach((a, slot) => (slotOf[rank.get(a.email)!] = slot))
      const bars: Bar[] = []
      for (let q = firstBar; q <= lastBar; q++) {
        bars.push({ from: barStart(q, months), to: barStart(q + 1, months), counts: new Array<number>(top.length + 1).fill(0), total: 0 })
      }
      const years = new Map<number, number>()
      for (let i = 0; i < matches.length; i++) {
        if (!matches[i]) continue
        const bar = bars[barAt[i]! - firstBar]!
        bar.total++
        if (only !== undefined && ranks[i] !== only) continue
        bar.counts[slotOf[ranks[i]!]!]!++
        bump(years, yearAt[i]!)
      }

      const places = new Map<Child, { contributions: number; heat: number; people: number; top: Author; most: number }>()
      for (const { person, places: worked } of chosen) {
        for (const [child, n, heat] of worked) {
          let place = places.get(child)
          if (!place) places.set(child, (place = { contributions: 0, heat: 0, people: 0, top: person.author, most: heat }))
          place.contributions += n
          place.heat += heat
          place.people++
          // By rank, so of equal shares the first one stays.
          if (heat > place.most) [place.top, place.most] = [person.author, heat]
        }
      }
      const placeList = [...places].sort(([a, p], [b, q]) => q.contributions - p.contributions || byName(a.path, b.path))

      const from = period ? new Date(period.from).getUTCFullYear() : -Infinity
      const to = period ? new Date(period.to - 1).getUTCFullYear() : Infinity
      // The latest of equally busy years.
      const busiest = most([...years].filter(([y]) => y >= from && y <= to), (a, b) => b - a)
      const leaders = author === undefined ? byCount : chosen.map((w) => w.person)

      return {
        top,
        headline: {
          contributions: chosen.reduce((sum, w) => sum + w.person.contributions, 0),
          people: chosen.length,
          top: leaders.slice(0, 2).map((p) => ({ author: p.author, contributions: p.contributions })),
          place: placeList.find(([child]) => notable(child))?.[0].path,
          busiestYear: from === to ? undefined : busiest,
        },
        people,
        places: placeList.map(([child, { contributions, heat, people, top }]) => ({ ...child, contributions, heat, people, top })).sort((a, b) => b.heat - a.heat),
        bars,
      }
    },
  }
}
