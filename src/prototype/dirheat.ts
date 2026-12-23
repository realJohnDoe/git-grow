/** PROTOTYPE for issue #118: the Heat of a closed Directory, from the work under it, as a row in Where counts it. */
import { weigher, type FileHeat } from '../heat'
import type { History } from '../history'

export type DirHeatAt = (path: string, t: number) => FileHeat | undefined

export function buildDirHeat(history: History): (author: string | undefined) => DirHeatAt {
  const dirs = new Map<string, number>()
  const chains = new Map<string, number[]>()
  /** The numbers of the Directories a Path is in. */
  const chainOf = (path: string) => {
    let chain = chains.get(path)
    if (!chain) {
      chains.set(path, (chain = []))
      for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) {
        const dir = path.slice(0, i)
        if (!dirs.has(dir)) dirs.set(dir, dirs.size)
        chain.push(dirs.get(dir)!)
      }
    }
    return chain
  }
  const moves = new Map<number, { commit: number; chain: number[] }[]>()
  history.commits.forEach((_, commit) => {
    for (const { kind, file, path } of history.changesAt(commit)) {
      if (kind === 'modified' || kind === 'deleted') continue
      const list = moves.get(file) ?? []
      list.push({ commit, chain: chainOf(path) })
      moves.set(file, list)
    }
  })
  const weight = weigher(history)

  const build = (author: string | undefined): DirHeatAt => {
    const bumps = Array.from({ length: dirs.size }, () => ({ times: [] as number[], sums: [0], leaders: [] as string[], shares: new Map<string, number>() }))
    const counted = new Int32Array(dirs.size).fill(-1)
    history.contributions.forEach((c, i) => {
      if (author !== undefined && c.email !== author) return
      const time = c.date.getTime()
      const w = weight(time)
      const count = (chain: number[]) => {
        for (const d of chain) {
          if (counted[d] === i) continue
          counted[d] = i
          const b = bumps[d]!
          const share = (b.shares.get(c.email) ?? 0) + w
          b.shares.set(c.email, share)
          const leader = b.leaders[b.leaders.length - 1]
          b.times.push(time)
          b.sums.push(b.sums[b.sums.length - 1]! + w)
          b.leaders.push(leader === undefined || share > b.shares.get(leader)! ? c.email : leader)
        }
      }
      for (const file of c.files) {
        const list = moves.get(file)
        if (!list) continue
        count((list.findLast((m) => m.commit <= c.commit) ?? list[0]!).chain)
        if (list.length > 1) count(list[list.length - 1]!.chain)
      }
    })
    return (path, t) => {
      const b = bumps[dirs.get(path) ?? -1]
      if (!b) return undefined
      let [lo, hi] = [0, b.times.length]
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (b.times[mid]! <= t) lo = mid + 1
        else hi = mid
      }
      return lo ? { heat: b.sums[lo]! / weight(t), email: b.leaders[lo - 1]! } : undefined
    }
  }
  let last: { author: string | undefined; heat: DirHeatAt } | undefined
  return (author) => (last && last.author === author ? last : (last = { author, heat: build(author) })).heat
}
