import { packEnclose, packSiblings } from 'd3-hierarchy'
import type { HistoryFileEntry } from '../history'
import { parentOf, type Layout } from './index.ts'

/** The radius of a File's circle. */
export const FILE_RADIUS = 5

/** Every living Node as a circle inside the circle of its Directory. Indexed as a `Layout`. */
export interface CircleLayout extends Omit<Layout, 'spans'> {
  /** The radius of the circle of each Node, whose middle is its Position. `box` is around the Root's. */
  radii: Float32Array
  /** How many Files are under each Directory. */
  counts: Int32Array
  /** The radius of the largest child of each Directory, 0 for one without children. */
  largest: Float32Array
}

interface Item {
  path: string
  /** The File id, or -1. */
  file: number
  children: Item[]
  count: number
  r: number
  /** Seen from the middle of the parent's circle until the parent is placed, then absolute. */
  x: number
  y: number
  /** The index of its Directory. */
  parent: number
}

/** Directories first, then by Path. Never by size: Directories would swap places during Play. */
const inOrder = (a: Item, b: Item) => Number(a.file >= 0) - Number(b.file >= 0) || (a.path < b.path ? -1 : 1)

/** Sets the radius and File count of a Directory, and where its children are inside it. */
function pack(item: Item) {
  item.children.sort(inOrder)
  const circles = item.children.map((child) => {
    if (child.file < 0) pack(child)
    item.count += child.count
    // Padded, to keep circles apart.
    return { r: child.file < 0 ? child.r * 1.04 + 1.5 : child.r + 1, x: 0, y: 0 }
  })
  // Only the Root of an empty tree has no children, and keeps the radius it has.
  if (!circles.length) return
  const around = packEnclose(packSiblings(circles))
  item.children.forEach((child, i) => {
    child.x = circles[i]!.x - around.x
    child.y = circles[i]!.y - around.y
  })
  item.r = around.r + 2
}

/** Lays out the tree of `files` as nested circles, the Root's at (0, 0). A pure function of the Paths. */
export function layoutCircles(files: readonly HistoryFileEntry[]): CircleLayout {
  const items = new Map<string, Item>()
  const add = (path: string, file: number): Item => {
    let item = items.get(path)
    if (item) return item
    item = { path, file, children: [], count: file < 0 ? 0 : 1, r: file < 0 ? FILE_RADIUS + 2 : FILE_RADIUS, x: 0, y: 0, parent: 0 }
    items.set(path, item)
    if (path) add(parentOf(path), -1).children.push(item)
    return item
  }
  const root = add('', -1)
  for (const { id, path } of files) add(path, id)
  pack(root)

  // Breadth first, so a Directory is placed before its children.
  const directories = [root]
  const leaves: Item[] = []
  const largest: number[] = []
  for (let i = 0; i < directories.length; i++) {
    const { x, y, children } = directories[i]!
    largest[i] = 0
    for (const child of children) {
      child.x += x
      child.y += y
      child.parent = i
      largest[i] = Math.max(largest[i]!, child.r)
      ;(child.file < 0 ? directories : leaves).push(child)
    }
  }

  const nodes = [...directories, ...leaves]
  const index = new Map(nodes.map((node, i) => [node.path, i]))
  const xy = new Float32Array(2 * nodes.length)
  nodes.forEach((node, i) => xy.set([node.x, node.y], 2 * i))
  return {
    paths: nodes.map((node) => node.path),
    directories: directories.length,
    parents: Int32Array.from(nodes, (node) => node.parent),
    files: Int32Array.from(nodes, (node) => node.file),
    xy,
    radii: Float32Array.from(nodes, (node) => node.r),
    counts: Int32Array.from(directories, (node) => node.count),
    largest: Float32Array.from(largest),
    box: { x0: -root.r, y0: -root.r, x1: root.r, y1: root.r },
    find: (path) => index.get(path) ?? -1,
  }
}
