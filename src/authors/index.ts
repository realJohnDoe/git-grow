import type { Heat } from '../heat'
import type { History } from '../history'
import { RING, type Position } from '../layout'

/** An Author with less Heat than this is gone; below `FULL` they fade out. */
const GONE = 0.05
const FULL = 1
/** The least gap between two Authors on the rim, in world units. */
const SPACING = 14
const SATURATION = 0.65
const LIGHTNESS = 0.62

/** An Author as drawn: a Node outside the tree, in a colour fixed by their email. */
export interface AuthorMark extends Position {
  email: string
  name: string
  color: number
  alpha: number
}

function hash(text: string): number {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return h >>> 0
}

/** A colour from a hash of the email, so the same Author always has the same one. */
export function authorColor(email: string): number {
  const hue = (hash(email) % 360) / 360
  const q = LIGHTNESS + SATURATION * Math.min(LIGHTNESS, 1 - LIGHTNESS)
  const p = 2 * LIGHTNESS - q
  const channel = (t: number) => {
    const x = (t + 1) % 1
    const v = x < 1 / 6 ? p + (q - p) * 6 * x : x < 1 / 2 ? q : x < 2 / 3 ? p + (q - p) * (2 / 3 - x) * 6 : p
    return Math.round(v * 255)
  }
  return (channel(hue + 1 / 3) << 16) | (channel(hue) << 8) | channel(hue - 1 / 3)
}

/** The index of each Author's latest Commit up to and including `index`. */
export function lastCommits(history: History, index: number): Map<string, number> {
  const last = new Map<string, number>()
  for (let i = 0; i <= index; i++) last.set(history.commits[i]!.email, i)
  return last
}

/**
 * The Authors to draw at `time`: those still warm, each on a rim just outside the tree, in the
 * direction of the Files of their latest Commit that are shown now. Authors close in direction
 * are pushed apart along the rim so none sits on another.
 */
export function placeAuthors(history: History, heat: Heat, last: Map<string, number>, ids: Map<string, number>, xy: Float32Array, time: number): AuthorMark[] {
  let reach = 0
  for (let i = 0; i < xy.length; i += 2) reach = Math.max(reach, Math.hypot(xy[i]!, xy[i + 1]!))
  const radius = reach + RING
  const marks: (AuthorMark & { angle: number })[] = []
  for (const [email, index] of last) {
    const warmth = heat.author(email, time)
    if (warmth < GONE) continue
    let x = 0
    let y = 0
    for (const change of history.changesAt(index)) {
      const i = ids.get(change.path)
      if (i === undefined) continue
      const [px, py] = [xy[2 * i]!, xy[2 * i + 1]!]
      const r = Math.hypot(px, py)
      if (r) {
        x += px / r
        y += py / r
      }
    }
    const angle = x || y ? Math.atan2(y, x) : ((hash(email) % 3600) / 3600) * 2 * Math.PI
    marks.push({ email, name: history.commits[index]!.name, color: authorColor(email), alpha: Math.min(1, warmth / FULL), angle, x: 0, y: 0 })
  }
  marks.sort((a, b) => a.angle - b.angle || (a.email < b.email ? -1 : 1))
  const gap = SPACING / radius
  marks.forEach((m, i) => {
    if (i > 0) m.angle = Math.max(m.angle, marks[i - 1]!.angle + gap)
    m.x = radius * Math.cos(m.angle)
    m.y = radius * Math.sin(m.angle)
  })
  return marks
}
