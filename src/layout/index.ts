import { hierarchy, partition } from 'd3-hierarchy'
import type { HistoryFileEntry } from '../history'

/** Distance between rings: a Node's ring is its depth. */
export const RING = 40

export interface Position {
  x: number
  y: number
}

/**
 * The Positions of every living Node at one Commit. A Node's index is its place in
 * `paths`: Directories first, each after its parent, then Files.
 */
export interface Layout {
  paths: string[]
  /** How many of `paths`, from the start, are Directories. */
  directories: number
  /** The Position of Node `i` is `(xy[2i], xy[2i + 1])`. */
  xy: Float32Array
  /** The wedge of Node `i`, as the angles `(spans[2i], spans[2i + 1])` clockwise from straight up, in radians. */
  spans: Float32Array
}

interface Item {
  path: string
  file: boolean
  children: Item[]
}

/**
 * Gives every living Node a Position as a radial tree over the tree of `files`
 * alone: the Root at (0, 0), a Node's ring its depth, and each Directory a wedge
 * sized by its share of the Files, children ordered by Path.
 * A pure function of the Paths, so a Commit looks the same however you got to it.
 */
export function layoutAt(files: HistoryFileEntry[]): Layout {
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

  // Breadth first, so a parent comes before its children.
  const all = root.descendants()
  const directories = all.filter((n) => !n.data.file)
  const nodes = [...directories, ...all.filter((n) => n.data.file)]
  const xy = new Float32Array(2 * nodes.length)
  const spans = new Float32Array(2 * nodes.length)
  nodes.forEach((n, i) => {
    const { x0, x1 } = n as typeof n & { x0: number; x1: number }
    spans[2 * i] = x0
    spans[2 * i + 1] = x1
    const angle = (x0 + x1) / 2
    const r = RING * n.depth
    xy[2 * i] = r * Math.sin(angle)
    xy[2 * i + 1] = -r * Math.cos(angle)
  })
  return { paths: nodes.map((n) => n.data.path), directories: directories.length, xy, spans }
}
