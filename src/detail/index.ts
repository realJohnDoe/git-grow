/** How much of the tree shows at a zoom: a Node is drawn once its circle is large enough on screen. No DOM, no Pixi. */

/** A Node starts to show at the first diameter of its circle on screen, and is all there at the second, in CSS px. */
const FROM = 2.8
const TO = 4.5
/** From this much on, a Node counts as drawn: it can be tapped, and shows its own Changes. */
const DRAWN = 0.4

/** How much a circle of `radius` shows at `scale` CSS px per unit, from 0 to 1. */
export function shows(radius: number, scale: number): number {
  const t = Math.min(1, Math.max(0, (2 * radius * scale - FROM) / (TO - FROM)))
  return t * t * (3 - 2 * t)
}

/** Whether what shows this much counts as drawn. */
export const isDrawn = (show: number) => show > DRAWN
