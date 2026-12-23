/**
 * PROTOTYPE for issue #118, not for main. Round 1 compared zooming to a Directory, a limited number of
 * Nodes, and unfolding a Directory in place; unfolding won (see the branch's first commit). This round
 * asks how it can be less cluttered and show better which Nodes are higher up.
 */
export const VARIANTS = [
  { id: 'before', name: 'Before', about: 'Unfold as in the first round, with at most 100 Nodes.' },
  { id: 'branches', name: 'Branches', about: 'Branches and Directories are thicker and brighter the higher up they are.' },
  { id: 'arcs', name: 'Arcs', about: 'A Directory is an arc around all that is in it. Only Files are dots. No lines.' },
  { id: 'centre', name: 'Centre', about: 'The selected Directory is in the middle, with two levels around it and nothing else.' },
] as const
export type Variant = (typeof VARIANTS)[number]['id']

const asked = new URLSearchParams(location.search).get('variant')
const PRESETS = {
  before: {},
  branches: { arcs: false, centre: false, levels: 9 },
  arcs: { arcs: true, centre: false, levels: 9 },
  centre: { arcs: false, centre: true, levels: 2 },
}
const first = VARIANTS.find((v) => v.id === asked)?.id ?? 'branches'

export const proto = $state({
  variant: first as Variant,
  arcs: false,
  centre: false,
  levels: 9,
  /** What a Node claims, next to normal. */
  size: 1,
  facts: '',
  ...PRESETS[first],
})

/** Set by main.ts: shows the tree again after a setting changed. */
export const protoActions = { changed() {} }

export function set(change: Partial<typeof proto>) {
  Object.assign(proto, change, change.variant && PRESETS[change.variant])
  protoActions.changed()
}
