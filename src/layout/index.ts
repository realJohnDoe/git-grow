import { hierarchy, partition } from 'd3-hierarchy'
import type { HistoryFileEntry } from '../history'

export interface Position {
  x: number
  y: number
}

/** Distance between rings: a Node's ring is its depth. */
export const RING = 40

interface Item {
  path: string
  file: boolean
  children: Item[]
}

/**
 * Gives every living Node a Position, keyed by Path, as a radial tree over the
 * tree of `files` alone: the Root at (0, 0), a Node's ring its depth, and each
 * Directory a wedge sized by its share of the Files, children ordered by Path.
 * A pure function of the Paths, so a Commit looks the same however you got to it.
 */
export function layoutAt(files: HistoryFileEntry[]): Map<string, Position> {
  const items = new Map<string, Item>([['', { path: '', file: false, children: [] }]])
  const add = (path: string, file: boolean): Item => {
    let item = items.get(path)
    if (!item) {
      item = { path, file, children: [] }
      items.set(path, item)
      add(path.slice(0, Math.max(0, path.lastIndexOf('/'))), false).children.push(item)
    }
    return item
  }
  for (const f of files) add(f.path, true)

  const root = hierarchy(items.get('')!, (i) => i.children)
    .sum((i) => (i.file ? 1 : 0))
    .sort((a, b) => (a.data.path < b.data.path ? -1 : 1))
  partition<Item>().size([2 * Math.PI, 1])(root)

  const positions = new Map<string, Position>()
  for (const n of root.descendants()) {
    const { x0, x1 } = n as typeof n & { x0: number; x1: number }
    const angle = (x0 + x1) / 2
    const r = RING * n.depth
    positions.set(n.data.path, { x: r * Math.sin(angle), y: -r * Math.cos(angle) })
  }
  return positions
}
