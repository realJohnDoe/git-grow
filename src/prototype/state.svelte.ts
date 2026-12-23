/**
 * PROTOTYPE for issue #118, not for main: is the tree easier to ask when selecting a Directory
 * zooms to it, spends a limited number of Nodes on it, or unfolds it in place?
 */
export const VARIANTS = [
  { id: 'today', name: 'Today', about: 'The app as it is.' },
  { id: 'zoom', name: 'Zoom', about: 'Every File is drawn. Selecting a Directory zooms to it.' },
  { id: 'limit', name: 'Limit', about: 'A limited number of Nodes; big ringed ones are closed Directories. Selecting one opens and zooms to it.' },
  { id: 'unfold', name: 'Unfold', about: 'Limited too, but the selected Directory gets most of the circle and the rest stays in view. No zoom.' },
] as const
export type Variant = (typeof VARIANTS)[number]['id']
export const LIMITS = [100, 150, 300, 600]

const asked = new URLSearchParams(location.search)
const limit = Number(asked.get('limit'))

export const proto = $state<{ variant: Variant; limit: number; follow: boolean; fileZoom: boolean; facts: string }>({
  variant: VARIANTS.find((v) => v.id === asked.get('variant'))?.id ?? 'zoom',
  limit: limit > 0 ? limit : matchMedia('(min-width: 768px)').matches ? 300 : 150,
  /** While playing, the zoom follows the selected Directory. */
  follow: true,
  /** Picking a File zooms to its Directory. */
  fileZoom: true,
  facts: '',
})

/** Set by main.ts: shows the tree again after a setting changed. */
export const protoActions = { changed() {} }

export function set(change: Partial<typeof proto>) {
  Object.assign(proto, change)
  try {
    window.history.replaceState(null, '', `?variant=${proto.variant}&limit=${proto.limit}`)
  } catch {
    // A sandboxed page may not change its URL.
  }
  protoActions.changed()
}
