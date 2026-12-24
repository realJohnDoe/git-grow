/** Which names the tree shows and where, as on a map: large places first and large. No DOM, no Pixi. */

import { isDrawn, shows } from '../detail'
import type { Box, Layout } from '../layout'
import type { Circles } from '../layout/motion.ts'

/** The diameters on screen from which on a Directory and a File have their names, in CSS px. */
const MIN_DIRECTORY = 24
const MIN_FILE = 34
/** How many times as wide as its circle a File's name may be. */
const FILE_WIDEST = 2.6
/** The height of a name of each size, in CSS px. */
const HEIGHTS = { large: 22, medium: 19, small: 17, file: 15 }
/** Kept between a name and the sides of the canvas, the top of an open circle, and the names beside it. */
const EDGE = 3
const INSIDE = 2
const APART = 4

export type NameSize = keyof typeof HEIGHTS

export interface Name {
  path: string
  /** The last part of the Path. */
  text: string
  size: NameSize
  /** Where it is on the canvas. */
  box: Box
}

export interface Canvas {
  width: number
  height: number
  /** No name reaches below this. */
  bottom: number
  /** What names keep off: buttons and the like. */
  taken: readonly Box[]
}

const touch = (a: Box, b: Box) => a.x0 <= b.x1 + APART && b.x0 <= a.x1 + APART && a.y0 <= b.y1 && b.y0 <= a.y1

/**
 * The names to show, the largest places first; one that would touch a name already placed is left out.
 * The middle of the circle of Node `i` is at `origin + scale * xy` on the canvas. A closed Directory and
 * a File are named in their middle, an open Directory at its top edge: with that out of view, it has
 * no name, as you are in it.
 */
export function placeNames(
  { paths, directories, largest }: Pick<Layout, 'paths' | 'directories' | 'largest'>,
  { xy, radii }: Circles,
  origin: { x: number; y: number },
  scale: number,
  { width, height, bottom, taken }: Canvas,
  measure: (text: string, size: NameSize) => number,
): Name[] {
  const wanted: number[] = []
  // Not the Root, which is the whole tree.
  for (let i = 1; i < paths.length; i++) if (2 * radii[i]! * scale >= (i < directories ? MIN_DIRECTORY : MIN_FILE)) wanted.push(i)
  wanted.sort((a, b) => radii[b]! - radii[a]! || a - b)
  const side = Math.min(width, height)
  const names: Name[] = []
  for (const i of wanted) {
    const file = i >= directories
    const open = !file && isDrawn(shows(largest[i]!, scale))
    const r = radii[i]! * scale
    const x = origin.x + xy[2 * i]! * scale
    const y = origin.y + xy[2 * i + 1]! * scale
    // What it is named at has to be in view.
    const at = open ? y - r : y
    if (x < 0 || x > width || at < 0 || at > height) continue
    const size: NameSize = file ? 'file' : 2 * r > 0.45 * side ? 'large' : 2 * r > 0.2 * side ? 'medium' : 'small'
    const path = paths[i]!
    const text = path.slice(path.lastIndexOf('/') + 1)
    const w = measure(text, size)
    if (file && w > FILE_WIDEST * 2 * r) continue
    const h = HEIGHTS[size]
    const x0 = Math.max(EDGE, Math.min(width - w - EDGE, x - w / 2))
    const y0 = open ? at + INSIDE : at - h / 2
    const box = { x0, y0, x1: x0 + w, y1: y0 + h }
    if (y0 < 0 || box.y1 > bottom || taken.some((t) => touch(box, t)) || names.some((n) => touch(box, n.box))) continue
    names.push({ path, text, size, box })
  }
  return names
}
