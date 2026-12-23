import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { buildContributions } from '../contributions'
import { heatColor, NONE_COLOR } from '../heat'
import { loadHistory } from '../history'
import { OTHERS_COLOR, personColor, PICKED_COLOR, rgb } from '../ui/words.ts'
import { authorColors, PALETTE } from './index.ts'

type Triple = [number, number, number]

/** What someone sees of a linear RGB colour: with full colour vision, or fully red-, green- or blue-blind (Machado et al. 2009). */
const VISION = {
  normal: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritan: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
} satisfies Record<string, Triple[]>
type Vision = keyof typeof VISION
const VISIONS = Object.keys(VISION) as Vision[]

const times = (m: Triple[], [x, y, z]: Triple) => m.map(([a, b, c]) => a * x + b * y + c * z) as Triple

/** OKLab, times 100. */
function lab(color: number, vision: Vision): Triple {
  const linear = [16, 8, 0].map((shift) => {
    const c = ((color >> shift) & 255) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Triple
  const seen = times(VISION[vision], linear).map((c) => Math.min(1, Math.max(0, c))) as Triple
  const lms = times([[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]], seen)
  return times(
    [[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]],
    lms.map((v) => 100 * Math.cbrt(v)) as Triple,
  )
}
const apart = (a: number, b: number, vision: Vision = 'normal') => {
  const [p, q] = [lab(a, vision), lab(b, vision)]
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
}
/** The smallest distance between any two of the colours. */
const closest = (colors: number[], vision?: Vision) => Math.min(...colors.flatMap((a, i) => colors.slice(0, i).map((b) => apart(a, b, vision))))

/** The Heat at which each of the four shades is reached. */
const SHADES = [0, 1, 2, 3].map((k) => 9 ** (k / 3) - 1)
const palette = PALETTE.map(rgb)
const many = [...authorColors(Array.from({ length: 5000 }, (_, i) => `${i}@x`)).values()]
const MOVED = 0xff70d4

describe('authorColors', () => {
  it('gives everyone a colour of their own', () => {
    expect(many.every((c) => /^#[0-9a-f]{6}$/.test(c))).toBe(true)
    expect(new Set(many).size).toBe(5000)
  })

  it('keeps the first eight well apart, also with colour blindness, and the first three more so', () => {
    expect(closest(palette.slice(0, 8))).toBeGreaterThan(18)
    expect(closest(palette.slice(0, 3))).toBeGreaterThan(23)
    for (const vision of VISIONS) {
      expect(closest(palette.slice(0, 8), vision), vision).toBeGreaterThan(7.9)
      expect(closest(palette.slice(0, 3), vision), vision).toBeGreaterThan(15)
    }
  })

  it('keeps the first eight apart in every shade of Heat, and from Others, and all of them visible', () => {
    for (const heat of SHADES) {
      const shades = [...palette.slice(0, 8), rgb(OTHERS_COLOR)].map((c) => heatColor(c, heat))
      expect(closest(shades), `Heat ${heat}`).toBeGreaterThan(5)
      for (const c of shades) expect(apart(c, NONE_COLOR)).toBeGreaterThan(10)
    }
  })

  it('keeps every colour apart from Others, a selected Author and a moved File', () => {
    for (const c of many.map(rgb)) {
      for (const other of [rgb(OTHERS_COLOR), rgb(PICKED_COLOR), MOVED]) expect(apart(c, other), c.toString(16)).toBeGreaterThan(7)
    }
  })
})

describe.each(['structra', 'meridian', 'express', 'flask', 'django'])('the top three of %s', (name) => {
  const history = loadHistory(JSON.parse(readFileSync(`examples/${name}.history.json`, 'utf8')))
  const { query, colorOrder } = buildContributions(history)
  const [from, end] = [history.commits[0]!, history.commits.at(-1)!].map((c) => c.date.getTime()) as [number, number]

  it('have colours no one else in it ever has there, and those of all time the first three', () => {
    const ever = new Set(query({}).top.map((a) => a.email))
    for (let i = 0; i <= 80; i++) for (const a of query({ period: { from, to: from + ((end - from) * i) / 80 + 1 } }).top) ever.add(a.email)
    const colors = authorColors(colorOrder)
    const used = [...ever].map((email) => colors.get(email)!)
    expect(new Set(used).size).toBe(ever.size)
    const allTime = query({}).top.map((a) => colors.get(a.email))
    expect(allTime).toEqual(PALETTE.slice(0, allTime.length))
  }, 60_000)

  it('have the same colour in every period and Directory, whatever was shown before', () => {
    const periods = [undefined, ...[0.1, 0.3, 0.5, 0.8].map((f) => ({ from, to: from + (end - from) * f }))]
    const selections = ['', ...query({}).places.slice(0, 5).map((p) => p.path)].flatMap((path) => periods.map((period) => ({ path, period })))
    const seen = new Map<string, string>()
    // Each order of asking starts from a repository just opened.
    for (const order of [selections, selections.toReversed()]) {
      const opened = buildContributions(history)
      const colors = authorColors(opened.colorOrder)
      for (const { top } of order.map((s) => opened.query(s))) {
        for (const { email } of top) {
          const color = personColor(email, top, colors)
          expect(color).toBe(seen.get(email) ?? color)
          expect(color).not.toBe(OTHERS_COLOR)
          seen.set(email, color)
        }
      }
    }
    expect(new Set(seen.values()).size).toBe(seen.size)
  }, 60_000)
})
