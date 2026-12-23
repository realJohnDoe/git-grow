/**
 * PROTOTYPE for issue #118, not for main. Round 1 compared zooming, a limited number of Nodes and unfolding
 * a Directory in place; round 2 decluttered unfolding (see the branch's commits). Both moved the Nodes on a
 * selection, which was confusing. This round works like a map: where things are never depends on the
 * selection or the zoom, which only decide what is large enough to draw.
 */
export const VARIANTS = [
  { id: 'rings', name: 'Rings', about: 'The layout of today: a ring per level.' },
  { id: 'tree', name: 'Tree', about: 'Every Directory is a small tree of its own, at the end of a branch. Its Files are a bunch of leaves.' },
  { id: 'circles', name: 'Circles', about: 'A Directory is a circle around everything in it, like a country on a map.' },
] as const
export type Variant = (typeof VARIANTS)[number]['id']
const asked = new URLSearchParams(location.search).get('variant')

export const proto = $state<{ variant: Variant; detail: number; outlines: boolean; facts: string }>({
  variant: VARIANTS.find((v) => v.id === asked)?.id ?? 'circles',
  /** How early details appear: more is earlier. 1.6 was chosen. */
  detail: 1.6,
  /** Faint circles around the Directories in Tree. */
  outlines: false,
  facts: '',
})

/** Set by main.ts: shows the tree again after a setting changed. */
export const protoActions = { changed() {} }

export function set(change: Partial<typeof proto>) {
  Object.assign(proto, change)
  protoActions.changed()
}
