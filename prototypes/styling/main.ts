// PROTOTYPE (issue #11), throwaway: how Heat and the four kinds of Change look
// together. Reuses the real layout and tween; everything else here is scratch.
import { Application, Graphics } from 'pixi.js'
import type { HistoryFileEntry } from '../../src/history'
import { Motion } from '../../src/layout/motion.ts'

type Kind = 'added' | 'modified' | 'deleted' | 'moved'
interface Change { id: number; kind: Kind; path: string; from?: string }
interface Commit { date: number; changes: Change[]; files: HistoryFileEntry[]; dirs: Set<string> }
interface Raw { commits: { date: string; changes: { file: number; kind: Kind; path: string }[] }[] }
interface Pos { x: number; y: number }

const DAY = 86_400_000
const parentOf = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')))
function ancestors(path: string): string[] {
  const out = ['']
  for (let i = path.indexOf('/'); i >= 0; i = path.indexOf('/', i + 1)) out.push(path.slice(0, i))
  return out
}

// ---- data -------------------------------------------------------------------

let commits: Commit[] = []
let fileTimes = new Map<number, number[]>()
let dirTimes = new Map<string, number[]>()

function parse(raw: Raw) {
  const paths = new Map<number, string>()
  const push = <K>(m: Map<K, number[]>, k: K, t: number) => {
    const a = m.get(k)
    if (a) a.push(t)
    else m.set(k, [t])
  }
  commits = []
  fileTimes = new Map()
  dirTimes = new Map()
  let last = -Infinity
  for (const c of raw.commits) {
    const date = (last = Math.max(last, new Date(c.date).getTime()))
    const changes = c.changes.map((ch): Change => {
      const from = paths.get(ch.file)
      if (ch.kind === 'deleted') paths.delete(ch.file)
      else paths.set(ch.file, ch.path)
      push(fileTimes, ch.file, date)
      for (const d of ancestors(ch.path)) push(dirTimes, d, date)
      return { id: ch.file, kind: ch.kind, path: ch.path, from: ch.kind === 'moved' ? from : undefined }
    })
    const files = [...paths].map(([id, path]) => ({ id, path }))
    const dirs = new Set<string>([''])
    for (const f of files) for (const d of ancestors(f.path)) dirs.add(d)
    commits.push({ date, changes, files, dirs })
  }
}

/** Last Commit with date ≤ t, or -1. */
function indexAt(t: number) {
  let lo = 0
  let hi = commits.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (commits[m]!.date <= t) lo = m + 1
    else hi = m
  }
  return lo - 1
}

/** Σ 2^(−(t − tᵢ)/T½) over the times ≤ t, recomputed from scratch (no running decay). */
function heat(times: number[] | undefined, t: number, half: number) {
  if (!times) return 0
  let lo = 0
  let hi = times.length
  while (lo < hi) {
    const m = (lo + hi) >> 1
    if (times[m]! <= t) lo = m + 1
    else hi = m
  }
  let s = 0
  for (let i = lo - 1; i >= 0; i--) {
    const age = t - times[i]!
    if (age > 40 * half) break
    s += 2 ** (-age / half)
  }
  return s
}

// ---- colour -------------------------------------------------------------------

const PALETTES: Record<string, { stops: number[]; tint: number; bg: number }> = {
  // cold slate, red, orange, yellow-white
  blackbody: { stops: [0x3a4554, 0xb3302a, 0xf08a1c, 0xfff2c4], tint: 0x6fd6ff, bg: 0x0c0f13 },
  // cold navy-grey, teal, bright green, near-white (guessed: no icon file is in the repo)
  icon: { stops: [0x34405a, 0x139e96, 0x4fe36a, 0xecfff0], tint: 0xff70d4, bg: 0x0c0f13 },
}
const rgb = (c: number) => [(c >> 16) & 255, (c >> 8) & 255, c & 255] as const
function mix(a: number, b: number, f: number) {
  const [ar, ag, ab] = rgb(a)
  const [br, bg, bb] = rgb(b)
  return (Math.round(ar + (br - ar) * f) << 16) | (Math.round(ag + (bg - ag) * f) << 8) | Math.round(ab + (bb - ab) * f)
}
function ramp(stops: number[], v: number) {
  const x = Math.min(1, Math.max(0, v)) * (stops.length - 1)
  const i = Math.min(Math.floor(x), stops.length - 2)
  return mix(stops[i]!, stops[i + 1]!, x - i)
}
/** log(1 + heat) on an absolute scale, 1 at `sat` fresh Changes. */
const level = (h: number) => Math.min(1, Math.log1p(h) / Math.log1p(settings.sat))

// ---- controls -----------------------------------------------------------------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const ui = {
  repo: $<HTMLSelectElement>('repo'),
  palette: $<HTMLSelectElement>('palette'),
  half: $<HTMLInputElement>('half'),
  halfOut: $('halfOut'),
  sat: $<HTMLSelectElement>('sat'),
  edges: $<HTMLSelectElement>('edges'),
  fxlen: $<HTMLSelectElement>('fxlen'),
  ramp: $<HTMLCanvasElement>('ramp'),
  time: $<HTMLInputElement>('time'),
  play: $<HTMLButtonElement>('play'),
  speed: $<HTMLSelectElement>('speed'),
  restart: $<HTMLButtonElement>('restart'),
  jump: $<HTMLButtonElement>('jump'),
  status: $('status'),
  info: $('info'),
}
const fx = (k: string) => $<HTMLInputElement>(`fx-${k}`).checked
const settings = {
  get palette() { return PALETTES[ui.palette.value]! },
  get half() { return Number(ui.half.value) * DAY },
  get sat() { return Number(ui.sat.value) },
  get fxlen() { return Number(ui.fxlen.value) },
}

function drawLegend() {
  const c = ui.ramp
  const w = (c.width = c.clientWidth * devicePixelRatio)
  const h = (c.height = c.clientHeight * devicePixelRatio)
  const g = c.getContext('2d')!
  for (let x = 0; x < w; x++) {
    g.fillStyle = `#${ramp(settings.palette.stops, x / w).toString(16).padStart(6, '0')}`
    g.fillRect(x, 0, 1, h * 0.55)
  }
  g.fillStyle = '#9ab'
  g.font = `${10 * devicePixelRatio}px system-ui`
  for (const n of [0, 1, 2, 4, 8, 16].filter((n) => n <= settings.sat)) {
    const x = (Math.log1p(n) / Math.log1p(settings.sat)) * (w - 1)
    g.fillRect(x, h * 0.55, 1, h * 0.12)
    g.textAlign = n === 0 ? 'left' : x > w - 12 ? 'right' : 'center'
    g.fillText(String(n), x, h * 0.98)
  }
}

// ---- effects ------------------------------------------------------------------

const DUR = { added: 450, deleted: 650, modified: 700, moved: 1000 }
interface Fx {
  kind: Kind
  path: string // the live Node it decorates, or the dead Node's last Path
  start: number
  dir: boolean
  at?: Pos // ghost position or move start
  color?: number
  r?: number
}
let effects: Fx[] = []
const progress = (e: Fx, now: number) => (now - e.start) / (DUR[e.kind] * settings.fxlen)

// ---- playback -------------------------------------------------------------------

const app = new Application()
await app.init({ resizeTo: window, background: '#0c0f13', antialias: true, autoDensity: true, resolution: devicePixelRatio })
document.body.prepend(app.canvas)
const g = new Graphics()
app.stage.addChild(g)

const motion = new Motion()
let t = 0
let index = -1
let playing = false
let scale = 1
let lastFrame = performance.now()
const tStart = () => commits[0]?.date ?? 0
const tEnd = () => commits[commits.length - 1]?.date ?? 0

/** Shown Positions in screen space. */
function screen() {
  const cx = app.screen.width / 2
  const cy = app.screen.height / 2 + 20
  return (p: Pos | undefined): Pos => (p ? { x: cx + p.x * scale, y: cy + p.y * scale } : { x: cx, y: cy })
}

const radius = (dir: boolean, path: string) => (path === '' ? 5 : dir ? 3.5 : 4)

function nodeHeat(path: string, dir: boolean, id: number | undefined, at: number) {
  return dir ? heat(dirTimes.get(path), at, settings.half) : heat(fileTimes.get(id ?? -1), at, settings.half)
}

/** Moves to Commit `next`. Forward by a few Commits plays every passed Commit's effects; a jump only the landed one's. */
function goTo(next: number, jump: boolean) {
  if (next === index) return
  const now = performance.now()
  const prev = commits[index]
  const target = commits[next]
  const shown = motion.at(now)
  const steps = !jump && next > index && next - index <= 40 ? commits.slice(index + 1, next + 1) : target ? [target] : []
  for (const c of steps) {
    for (const ch of c.changes) {
      if (!fx(ch.kind)) continue
      if (ch.kind === 'deleted') {
        const at = shown.get(ch.path)
        if (at) effects.push({ kind: 'deleted', path: ch.path, start: now, dir: false, at, color: ramp(settings.palette.stops, level(nodeHeat(ch.path, false, ch.id, t))), r: 4 })
      } else if (ch.kind === 'moved') {
        effects.push({ kind: 'moved', path: ch.path, start: now, dir: false, at: ch.from ? shown.get(ch.from) : undefined })
      } else effects.push({ kind: ch.kind, path: ch.path, start: now, dir: false })
    }
  }
  if (fx('dirs') && target) {
    const before = prev?.dirs ?? new Set<string>()
    for (const d of target.dirs) if (!before.has(d) && fx('added')) effects.push({ kind: 'added', path: d, start: now, dir: true })
    for (const d of before) {
      const at = shown.get(d)
      if (!target.dirs.has(d) && at && fx('deleted'))
        effects.push({ kind: 'deleted', path: d, start: now, dir: true, at, color: ramp(settings.palette.stops, level(nodeHeat(d, true, undefined, t))), r: radius(true, d) })
    }
  }
  index = next
  motion.go(target?.files ?? [], now)
}

function setTime(nt: number, jump: boolean) {
  t = Math.min(tEnd(), Math.max(tStart(), nt))
  ui.time.value = String(Math.round((t - tStart()) / 3_600_000))
  goTo(indexAt(t), jump)
}

function frame() {
  const now = performance.now()
  const dt = now - lastFrame
  lastFrame = now
  if (playing) {
    setTime(t + (dt / 1000) * Number(ui.speed.value) * DAY, false)
    if (t >= tEnd()) {
      playing = false
      ui.play.textContent = '▶'
    }
  }
  effects = effects.filter((e) => progress(e, now) < 1)
  draw(now)
}

let hottest = ''
function draw(now: number) {
  const c = commits[index]
  g.clear()
  if (!c) return
  const shown = motion.at(now)
  let maxR = 1
  for (const p of shown.values()) maxR = Math.max(maxR, Math.hypot(p.x, p.y))
  const fit = Math.min(app.screen.width, app.screen.height - 260) / 2 / (maxR + 12)
  scale += (Math.min(2.5, fit) - scale) * 0.08
  const at = screen()
  const pal = settings.palette

  // colour of every living Node
  const color = new Map<string, number>()
  const heats = new Map<string, number>()
  for (const d of c.dirs) heats.set(d, nodeHeat(d, true, undefined, t))
  for (const f of c.files) heats.set(f.path, nodeHeat(f.path, false, f.id, t))
  let top = -1
  for (const [p, h] of heats) {
    color.set(p, ramp(pal.stops, level(h)))
    if (p !== '' && h > top) {
      top = h
      hottest = `${p || '/'} ${h.toFixed(1)}`
    }
  }

  const live = new Map<string, Fx[]>()
  for (const e of effects) if (e.kind !== 'deleted') live.set(e.path, [...(live.get(e.path) ?? []), e])
  const grow = (path: string) => {
    const e = live.get(path)?.find((x) => x.kind === 'added')
    if (!e) return 1
    const p = Math.max(0, progress(e, now))
    const s = 1.7
    return 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2 // ease-out-back
  }

  // edges
  const edge = (parent: string, child: string) => {
    const a = at(shown.get(parent))
    const b = at(shown.get(child))
    const k = grow(child)
    const bx = a.x + (b.x - a.x) * Math.min(1, k)
    const by = a.y + (b.y - a.y) * Math.min(1, k)
    if (ui.edges.value === 'heat') g.moveTo(a.x, a.y).lineTo(bx, by).stroke({ width: 1, color: color.get(child) ?? 0x2a333d, alpha: 0.45 })
    else g.moveTo(a.x, a.y).lineTo(bx, by).stroke({ width: 1, color: 0x2a333d })
  }
  for (const d of c.dirs) if (d) edge(parentOf(d), d)
  for (const f of c.files) edge(parentOf(f.path), f.path)

  // ghosts of deleted Nodes: shrink and fade where they died
  for (const e of effects) {
    if (e.kind !== 'deleted' || !e.at) continue
    const p = Math.max(0, progress(e, now))
    const q = at(e.at)
    g.circle(q.x, q.y, (e.r ?? 4) * (1 - p) + 0.5).fill({ color: e.color ?? 0x888888, alpha: 1 - p })
  }

  // moved: trail from the old place, then the Node with a fading tint
  for (const e of effects) {
    if (e.kind !== 'moved' || !e.at) continue
    const p = Math.max(0, progress(e, now))
    const a = at(e.at)
    const b = at(shown.get(e.path))
    g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 2, color: pal.tint, alpha: 0.7 * (1 - p) })
  }

  const node = (path: string, dir: boolean) => {
    const q = at(shown.get(path))
    let col = color.get(path) ?? pal.stops[0]!
    const mv = live.get(path)?.find((x) => x.kind === 'moved')
    if (mv) col = mix(col, pal.tint, 1 - Math.max(0, progress(mv, now)))
    const r = radius(dir, path) * Math.max(0, grow(path))
    if (dir) g.circle(q.x, q.y, r).fill(col).stroke({ width: 1, color: 0x0c0f13 })
    else g.circle(q.x, q.y, r).fill(col)
  }
  for (const d of c.dirs) node(d, true)
  for (const f of c.files) node(f.path, false)

  // modified: a ring pulses out from the Node
  for (const e of effects) {
    if (e.kind !== 'modified') continue
    const p = Math.max(0, progress(e, now))
    const q = at(shown.get(e.path))
    g.circle(q.x, q.y, 4 + 3 + 12 * p).stroke({ width: 2, color: pal.stops[pal.stops.length - 1]!, alpha: 1 - p })
  }

  const counts = { added: 0, modified: 0, deleted: 0, moved: 0 }
  for (const ch of c.changes) counts[ch.kind]++
  ui.status.textContent =
    `${new Date(t).toISOString().slice(0, 10)} · Commit ${index + 1}/${commits.length} · ${c.files.length} files, ${c.dirs.size} dirs\n` +
    `this Commit: +${counts.added} ~${counts.modified} −${counts.deleted} →${counts.moved} · effects running ${effects.length}\n` +
    `hottest: ${hottest} · T½ ${ui.half.value} d · sat ${settings.sat}`
}

// ---- tap to inspect ---------------------------------------------------------------

app.canvas.addEventListener('pointerdown', (ev) => {
  const c = commits[index]
  if (!c) return
  const shown = motion.at(performance.now())
  const at = screen()
  let best = ''
  let bestD = 24
  let bestDir = false
  let bestId: number | undefined
  const test = (path: string, dir: boolean, id?: number) => {
    const q = at(shown.get(path))
    const d = Math.hypot(q.x - ev.clientX, q.y - ev.clientY)
    if (d < bestD) [best, bestD, bestDir, bestId] = [path, d, dir, id]
  }
  for (const d of c.dirs) test(d, true)
  for (const f of c.files) test(f.path, false, f.id)
  if (bestD >= 24) return
  const times = bestDir ? dirTimes.get(best) : fileTimes.get(bestId ?? -1)
  const n = times ? times.filter((x) => x <= t).length : 0
  const h = nodeHeat(best, bestDir, bestId, t)
  ui.info.textContent = `${bestDir ? 'dir' : 'file'} ${best || '/'} · heat ${h.toFixed(2)} (level ${level(h).toFixed(2)}) · ${n} Changes so far`
})

// ---- wiring -------------------------------------------------------------------------

const urls = import.meta.glob<string>('../../examples/*.history.json', { query: '?url', import: 'default', eager: true })
// django is left out: too big for a throwaway that keeps every snapshot in memory.
for (const { name, release } of __EXAMPLES__.filter((e) => e.name !== 'django')) ui.repo.append(new Option(`${name} ${release}`, name))

async function load(name: string) {
  const res = await fetch(urls[`../../examples/${name}.history.json`] ?? '')
  if (!res.ok) return
  parse((await res.json()) as Raw)
  effects = []
  index = -1
  ui.time.max = String(Math.round((tEnd() - tStart()) / 3_600_000))
  motion.go([], -Infinity)
  setTime(tStart(), true)
}

ui.repo.addEventListener('change', () => void load(ui.repo.value))
ui.time.addEventListener('input', () => setTime(tStart() + Number(ui.time.value) * 3_600_000, true))
ui.play.addEventListener('click', () => {
  if (t >= tEnd()) setTime(tStart(), true)
  playing = !playing
  ui.play.textContent = playing ? '⏸' : '▶'
})
ui.restart.addEventListener('click', () => setTime(tStart(), true))
ui.jump.addEventListener('click', () => setTime(tStart() + Math.random() * (tEnd() - tStart()), true))
ui.half.addEventListener('input', () => (ui.halfOut.textContent = `${ui.half.value} d`))
ui.palette.addEventListener('change', drawLegend)
ui.sat.addEventListener('change', drawLegend)
window.addEventListener('resize', drawLegend)

drawLegend()
app.ticker.add(frame)
await load(ui.repo.value)
