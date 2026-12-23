/** The fixed colour of each Author (ADR 0004). No DOM, no Pixi. */

/**
 * Chosen by a search in OKLab, also with simulated colour blindness, so that any two of the first eight,
 * and the first three above all, are well apart. Further down they get closer: the more colours, the less room.
 */
export const PALETTE = [
  '#51d4f2', '#c73eaf', '#c0cc0e', '#a26a07', '#0270ef', '#23ac6a', '#f5a9b1', '#a193fc',
  '#f17119', '#ca3a5b', '#24887f', '#4cd676', '#8f68cb', '#e1a01d', '#e68488', '#919a3a',
  '#6887ff', '#b76ce0', '#cf5d85', '#a044ce', '#73ba59', '#76cab3', '#c3a5f9', '#e23726',
]

function hsl(h: number, s: number, l: number): string {
  const channel = (n: number) => {
    const k = (n + h / 30) % 12
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))
  }
  return '#' + [0, 8, 4].map((n) => Math.round(255 * channel(n)).toString(16).padStart(2, '0')).join('')
}

/**
 * A colour for anyone past the palette, spread evenly by irrational steps. It leaves out the hues around
 * the pink of a moved File, and those close to grey, black or white.
 */
const generated = (n: number) => hsl(340 + 300 * ((n * 0.618034) % 1), 0.6 + 0.3 * ((n * 0.7549) % 1), 0.5 + 0.2 * ((n * 0.5698) % 1))

/** Gives each Author, by email, a colour no one else has. Who comes first in `order` gets the colours that are furthest apart. */
export function authorColors(order: readonly string[]): Map<string, string> {
  const used = new Set(PALETTE)
  let n = 0
  const next = () => {
    let color
    do color = generated(n++)
    while (used.has(color))
    used.add(color)
    return color
  }
  return new Map(order.map((email, i) => [email, PALETTE[i] ?? next()]))
}
