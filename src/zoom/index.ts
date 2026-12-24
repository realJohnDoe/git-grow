/** How far a tap on the tree goes: one level in or out. No DOM, no Pixi. */

import { type Layout, parentOf } from '../layout'

type Tree = Pick<Layout, 'paths' | 'directories' | 'parents' | 'find'>

/** The only thing in a Directory, if that is a Directory too: its circle is hardly smaller, so a step goes past it. */
function lone({ paths, directories, parents, find }: Tree, path: string): string | undefined {
  const id = find(path)
  let only: number | undefined
  for (let i = 1; i < paths.length; i++) {
    if (parents[i] !== id) continue
    if (only !== undefined || i >= directories) return undefined
    only = i
  }
  return only === undefined ? undefined : paths[only]
}

/** The Directory one level out of `path`. */
export function out(tree: Tree, path: string): string {
  let up = parentOf(path)
  while (up && lone(tree, up) !== undefined) up = parentOf(up)
  return up
}

/**
 * What a tap on `path`, or on nothing, selects while the Directory `here` is shown: one level in towards
 * anything inside it, else one level out.
 */
export function step(tree: Tree, here: string, path: string | undefined): string {
  if (path === undefined || (here && path !== here && !path.startsWith(here + '/'))) return out(tree, here)
  if (path === here) return here
  let to = path.slice(0, (path + '/').indexOf('/', here ? here.length + 1 : 0))
  for (let next = lone(tree, to); next !== undefined; next = lone(tree, to)) to = next
  return to
}

/** What the canvas shows of the tree: the middle of the circle of Node `i` is at `origin + scale * xy`. */
export interface Screen {
  origin: { x: number; y: number }
  scale: number
  width: number
  height: number
  /** The diameter from which on a circle fills the view, in CSS px. */
  full: number
}

/**
 * Where the levels count from after a zoom by hand: the smallest Directory that fills the view, `''` at
 * least. `selected` is the Directory last flown to, which still counts if the zoom is no further `out`.
 */
export function filling(
  { paths, directories, xy, radii, find }: Pick<Layout, 'paths' | 'directories' | 'xy' | 'radii' | 'find'>,
  { origin, scale, width, height, full }: Screen,
  selected: string,
  zoomedOut: boolean,
): string {
  const atMiddle = (i: number) => Math.hypot(origin.x + xy[2 * i]! * scale - width / 2, origin.y + xy[2 * i + 1]! * scale - height / 2) < radii[i]! * scale
  let inside = ''
  // A Directory comes after its parent, and those beside it are not at the middle too, so the last one is the smallest.
  for (let i = 1; i < directories; i++) if (2 * radii[i]! * scale >= full && atMiddle(i)) inside = paths[i]!
  const id = selected ? find(selected) : -1
  return id > 0 && !zoomedOut && atMiddle(id) && !inside.startsWith(selected + '/') ? selected : inside
}
