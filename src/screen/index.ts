/** Which layout a screen gets. No DOM. */

/**
 * - `phone`: everything in one column, with the lists in a sheet pulled up over the tree.
 * - `low`: a phone on its side. The tree is on the left at full height; the rest is beside it, with one list at a time.
 * - `wide`: Who and Where side by side.
 */
export type Layout = 'phone' | 'low' | 'wide'

export interface Size {
  width: number
  height: number
}

export function layoutFor({ width, height }: Size): Layout {
  if (width >= 640 && height <= 500) return 'low'
  return width >= 768 ? 'wide' : 'phone'
}

/**
 * Whether only the height has changed since `was` while the user is `typing`: that can be the on-screen
 * keyboard, for which nothing may move.
 */
export const isKeyboard = (was: Size, now: Size, typing: boolean) => typing && now.width === was.width
