// PROTOTYPE for issue #5: throwaway, no tests. Five layout variants for the same
// History, so the maintainer can judge which one makes a Commit look the same
// however you got to it. URL: ?repo=&variant=a..e&over=current|all&shape=sunburst|icicle
import { Application, Graphics } from 'pixi.js'
import {
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type ForceLink,
  type Simulation,
  type SimulationLinkDatum,
  type SimulationNodeDatum,
} from 'd3-force'
import { hierarchy, partition } from 'd3-hierarchy'
import { loadHistory, type HistoryFileEntry } from '../../src/history'
import { buildTree, type Tree } from '../../src/tree'

// ---------- data ----------

/** One Node alive at a Commit. `key` follows a File across Moves; `lk` is its Path, for layouts. */
interface Entry {
  key: string
  lk: string
  path: string
  kind: 'f' | 'd'
  parent: string | undefined
  depth: number
}

const parentOf = (p: string) => p.slice(0, Math.max(0, p.lastIndexOf('/')))
const depthOf = (p: string) => (p ? p.split('/').length : 0)
const dirKey = (p: string) => `d:${p}`

interface Repo {
  tree: Tree
  snapshots: HistoryFileEntry[][]
  dates: Date[]
  allTime: Entry[]
  homes: Map<string, { x: number; y: number }>
}

function prepare(json: unknown): Repo {
  const history = loadHistory(json)
  const tree = buildTree(history)
  const snapshots = [...history.snapshots()]
  const filePaths = new Set<string>()
  for (const s of snapshots) for (const f of s) filePaths.add(f.path)
  const allTime: Entry[] = [
    ...[...tree.directories.keys()].map((p) => dirEntry(p)),
    ...[...filePaths].map((p) => ({ key: `f:${p}`, lk: `f:${p}`, path: p, kind: 'f' as const, parent: dirKey(parentOf(p)), depth: depthOf(p) })),
  ]
  // Home positions for the force variants: the app's radial layout, scaled to link length.
  const homes = new Map([...tree.positions].map(([p, { x, y }]) => [p, { x: x * HOME_SCALE, y: y * HOME_SCALE }]))
  return { tree, snapshots, dates: history.commits.map((c) => c.date), allTime, homes }
}

function dirEntry(p: string): Entry {
  return { key: dirKey(p), lk: dirKey(p), path: p, kind: 'd', parent: p ? dirKey(parentOf(p)) : undefined, depth: depthOf(p) }
}

function entriesAt(repo: Repo, i: number): Entry[] {
  const out = repo.tree.directoriesAt(i).map(dirEntry)
  for (const f of repo.snapshots[i] ?? [])
    out.push({ key: `f#${f.id}`, lk: `f:${f.path}`, path: f.path, kind: 'f', parent: dirKey(parentOf(f.path)), depth: depthOf(f.path) })
  return out.sort((a, b) => a.depth - b.depth)
}

// ---------- layouts ----------

const HOME_SCALE = 0.45
const RING = 40

/** Partition over Files: each Node gets an angle span [a0, a1] in 0..1 sized by its share of Files. */
function partitionLayout(entries: Entry[]): Map<string, number[]> {
  type N = { e: Entry; children: N[] }
  const nodes = new Map<string, N>()
  for (const e of entries) if (!nodes.has(e.lk)) nodes.set(e.lk, { e, children: [] })
  for (const n of nodes.values()) if (n.e.parent) nodes.get(n.e.parent)?.children.push(n)
  const root = nodes.get(dirKey(''))!
  const h = hierarchy(root, (n) => n.children)
    .sum((n) => (n.e.kind === 'f' ? 1 : 0))
    .sort((a, b) => (a.data.e.path < b.data.e.path ? -1 : 1))
  partition<N>().size([1, 1])(h)
  const out = new Map<string, number[]>()
  for (const d of h.descendants()) {
    const p = d as typeof d & { x0: number; x1: number }
    out.set(d.data.e.lk, [p.x0, p.x1, d.depth])
  }
  return out
}

const radialPoint = ([a0, a1, depth]: number[]): number[] => {
  if (!depth) return [0, 0]
  const a = Math.PI * (a0! + a1!) - Math.PI / 2
  return [RING * depth! * Math.cos(a), RING * depth! * Math.sin(a)]
}

// ---------- worlds: what each variant holds between frames ----------

type Arrival = 'play' | 'jump'

interface World {
  entries: Entry[]
  /** Every alive Node's drawn state: [x, y] for node-link, [a0, a1, depth] for partitions. */
  state(): Map<string, number[]>
  setCommit(i: number, how: Arrival): void
  /** Advances one frame; returns true while still moving. */
  update(now: number): boolean
}

type FNode = SimulationNodeDatum & { key: string; path: string }
type FLink = SimulationLinkDatum<FNode>

class ForceWorld implements World {
  entries: Entry[] = []
  nodes = new Map<string, FNode>()
  sim: Simulation<FNode, FLink>
  link: ForceLink<FNode, FLink>

  constructor(
    private repo: Repo,
    private anchored: boolean,
    private keyframes?: Map<number, Map<string, number[]>>,
  ) {
    this.link = forceLink<FNode, FLink>()
      .id((d) => d.key)
      .distance(anchored ? 18 : 22)
      .strength(anchored ? 0.1 : 0.7)
    this.sim = forceSimulation<FNode, FLink>().stop().force('link', this.link)
    if (anchored) {
      const home = (d: FNode) => repo.homes.get(d.path) ?? { x: 0, y: 0 }
      this.sim
        .force('charge', forceManyBody<FNode>().strength(-6).distanceMax(60))
        .force('x', forceX<FNode>((d) => home(d).x).strength(0.25))
        .force('y', forceY<FNode>((d) => home(d).y).strength(0.25))
    } else {
      this.sim.force('charge', forceManyBody<FNode>().strength(-30).distanceMax(300))
    }
  }

  setCommit(i: number, how: Arrival) {
    const entries = entriesAt(this.repo, i)
    let start: Map<string, number[]> | undefined
    if (how === 'jump') {
      this.nodes.clear()
      if (this.keyframes) start = nearestKeyframe(this.keyframes, i)
    }
    const next = new Map<string, FNode>()
    for (const e of entries) {
      let n = this.nodes.get(e.key)
      if (!n) {
        const kf = start?.get(e.key)
        const home = this.repo.homes.get(e.path) ?? { x: 0, y: 0 }
        const parent = e.parent ? next.get(e.parent) : undefined
        if (kf) n = { key: e.key, path: e.path, x: kf[0], y: kf[1] }
        else if (how === 'jump' || !parent) n = { key: e.key, path: e.path, x: home.x, y: home.y }
        else n = { key: e.key, path: e.path, x: parent.x! + jitter(e.key), y: parent.y! + jitter(e.key + '.') }
      }
      n.path = e.path
      if (!e.path) n.fx = n.fy = 0
      next.set(e.key, n)
    }
    this.nodes = next
    this.entries = entries
    this.sim.nodes([...next.values()])
    this.link.links(entries.filter((e) => e.parent).map((e) => ({ source: e.parent!, target: e.key })))
    this.sim.alpha(how === 'jump' ? (start ? 0.5 : 1) : Math.max(this.sim.alpha(), 0.25))
  }

  update() {
    if (this.sim.alpha() < this.sim.alphaMin()) return false
    this.sim.tick()
    return true
  }

  state() {
    return new Map([...this.nodes].map(([k, n]) => [k, [n.x!, n.y!]]))
  }
}

function jitter(s: string) {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return ((h % 1000) / 1000) * 6
}

function nearestKeyframe(kfs: Map<number, Map<string, number[]>>, i: number) {
  let best: number | undefined
  for (const k of kfs.keys()) if (k <= i && (best === undefined || k > best)) best = k
  if (best === undefined) for (const k of kfs.keys()) if (best === undefined || Math.abs(k - i) < Math.abs(best - i)) best = k
  lastKeyframe = best
  return best === undefined ? undefined : kfs.get(best)
}

/** (d) and (e): positions are a function of the tree; tween between Commits. */
class TreeWorld implements World {
  entries: Entry[] = []
  private from = new Map<string, number[]>()
  private to = new Map<string, number[]>()
  private shown = new Map<string, number[]>()
  private t0 = 0
  private dur = 1

  constructor(
    private repo: Repo,
    private radial: boolean,
    private allTime: boolean,
  ) {}

  private allTimeLayout?: Map<string, number[]>

  setCommit(i: number) {
    const entries = entriesAt(this.repo, i)
    const layout = this.allTime ? (this.allTimeLayout ??= partitionLayout(this.repo.allTime)) : partitionLayout(entries)
    const to = new Map<string, number[]>()
    const from = new Map<string, number[]>()
    for (const e of entries) {
      const part = layout.get(e.lk) ?? [0, 0, 0]
      const target = this.radial ? radialPoint(part) : part
      to.set(e.key, target)
      const was = this.shown.get(e.key)
      if (was) from.set(e.key, was)
      else if (this.radial) from.set(e.key, (e.parent && (this.shown.get(e.parent) ?? from.get(e.parent))) || target)
      else from.set(e.key, [(part[0]! + part[1]!) / 2, (part[0]! + part[1]!) / 2, part[2]!])
    }
    this.entries = entries
    this.from = from
    this.to = to
    this.t0 = performance.now()
    this.dur = Math.min(350, 1000 / speed())
    this.update(this.t0)
  }

  update(now: number) {
    const t = Math.min(1, (now - this.t0) / this.dur)
    const k = t * (2 - t)
    const shown = new Map<string, number[]>()
    for (const [key, b] of this.to) {
      const a = this.from.get(key) ?? b
      shown.set(key, b.map((v, j) => a[j]! + (v - a[j]!) * k))
    }
    this.shown = shown
    return t < 1
  }

  state() {
    return this.shown
  }
}

// ---------- app ----------

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T
const repoMenu = $<HTMLSelectElement>('repo')
const variantMenu = $<HTMLSelectElement>('variant')
const overMenu = $<HTMLSelectElement>('over')
const shapeMenu = $<HTMLSelectElement>('shape')
const speedMenu = $<HTMLSelectElement>('speed')
const slider = $<HTMLInputElement>('slider')
const status = $<HTMLElement>('status')
const playBtn = $<HTMLButtonElement>('play')
const bakeBtn = $<HTMLButtonElement>('bake')
const speed = () => Number(speedMenu.value)

const urls = import.meta.glob<string>('../../examples/{structra,flask,express}.history.json', {
  query: '?url',
  import: 'default',
  eager: true,
})
const REPOS = ['structra', 'flask', 'express']
repoMenu.append(...REPOS.map((r) => new Option(r, r)))

const params = new URLSearchParams(location.search)
repoMenu.value = params.get('repo') ?? 'structra'
variantMenu.value = params.get('variant') ?? 'b'
overMenu.value = params.get('over') ?? 'current'
shapeMenu.value = params.get('shape') ?? 'sunburst'

const app = new Application()
await app.init({ resizeTo: window, background: '#101418', antialias: true })
document.body.prepend(app.canvas)
const g = new Graphics()
app.stage.addChild(g)

let repo: Repo | undefined
let world: World | undefined
let commit = 0
let prevCommit = 0
let playing = false
let acc = 0
let keyframes = new Map<number, Map<string, number[]>>()
let lastKeyframe: number | undefined
const KEYFRAME_EVERY = 20
/** Settled state per Commit from the last time it was shown, to measure drift on return. */
let visits = new Map<number, Map<string, number[]>>()
let recorded = false
let driftText = '–'
let workMs = 0

function syncUi() {
  const v = variantMenu.value
  overMenu.hidden = v !== 'd' && v !== 'e'
  shapeMenu.hidden = v !== 'e'
  bakeBtn.hidden = v !== 'c'
  const p = new URLSearchParams({ repo: repoMenu.value, variant: v, over: overMenu.value, shape: shapeMenu.value })
  history.replaceState(null, '', `?${p}`)
}

function makeWorld() {
  if (!repo) return
  const v = variantMenu.value
  if (v === 'a') world = new ForceWorld(repo, false)
  else if (v === 'b') world = new ForceWorld(repo, true)
  else if (v === 'c') world = new ForceWorld(repo, false, keyframes)
  else world = new TreeWorld(repo, v === 'd', overMenu.value === 'all')
  visits = new Map()
  driftText = '–'
  goTo(commit, 'jump')
}

function goTo(i: number, how: Arrival) {
  if (!repo || !world) return
  commit = Math.max(0, Math.min(repo.snapshots.length - 1, i))
  slider.value = String(commit)
  recorded = false
  const t = performance.now()
  world.setCommit(commit, how)
  workMs = performance.now() - t
}

function jump(i: number) {
  prevCommit = commit
  goTo(i, 'jump')
}

async function loadRepo() {
  const res = await fetch(urls[`../../examples/${repoMenu.value}.history.json`] ?? '')
  repo = prepare(await res.json())
  keyframes = new Map()
  slider.max = String(repo.snapshots.length - 1)
  commit = repo.snapshots.length - 1
  prevCommit = 0
  makeWorld()
}

repoMenu.onchange = () => (syncUi(), void loadRepo())
variantMenu.onchange = overMenu.onchange = shapeMenu.onchange = () => (syncUi(), makeWorld())
slider.oninput = () => goTo(Number(slider.value), 'jump')
slider.onpointerdown = () => (prevCommit = commit)
playBtn.onclick = () => {
  playing = !playing
  if (playing && repo && commit >= repo.snapshots.length - 1) goTo(0, 'jump')
}
$('step').onclick = () => goTo(commit + 1, 'play')
$('jump').onclick = () => repo && jump(Math.floor(Math.random() * repo.snapshots.length))
$('back').onclick = () => jump(prevCommit)
bakeBtn.onclick = () => void bake()

/** Runs (c)'s simulation headless through all of history, saving keyframes, as the app could at load. */
async function bake() {
  if (!repo) return
  const w = new ForceWorld(repo, false)
  const n = repo.snapshots.length
  const t = performance.now()
  for (let i = 0; i < n; i++) {
    w.setCommit(i, i === 0 ? 'jump' : 'play')
    for (let k = 0; k < 8; k++) w.update()
    if (i % KEYFRAME_EVERY === 0) keyframes.set(i, w.state())
    if (i % 25 === 0) {
      bakeBtn.textContent = `Baking ${Math.round((100 * i) / n)}%`
      await new Promise((r) => setTimeout(r))
    }
  }
  bakeBtn.textContent = `Baked in ${((performance.now() - t) / 1000).toFixed(1)}s`
}

// ---------- drawing ----------

const cam = { x: 0, y: 0, s: 1 }
const COLORS = { edge: 0x3a4652, dir: 0x6b86a8, file: 0x7fd1ae }
const DEPTH = [0x2a3a4c, 0x34506a, 0x3f6385, 0x4a759c, 0x5888b0, 0x6b98bd, 0x7ea7c6]

function viewport() {
  const top = $('top').offsetHeight
  const bottom = $('bottom').offsetHeight
  return { x: 0, y: top, w: app.screen.width, h: app.screen.height - top - bottom }
}

function fit(points: Iterable<number[]>, pad: number) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity
  for (const [x, y] of points) {
    x0 = Math.min(x0, x!)
    x1 = Math.max(x1, x!)
    y0 = Math.min(y0, y!)
    y1 = Math.max(y1, y!)
  }
  if (!isFinite(x0)) return
  const v = viewport()
  const s = Math.min(v.w / (x1 - x0 + 2 * pad), v.h / (y1 - y0 + 2 * pad), 4)
  const k = 0.12
  cam.s += (s - cam.s) * k
  cam.x += ((x0 + x1) / 2 - cam.x) * k
  cam.y += ((y0 + y1) / 2 - cam.y) * k
}

function draw() {
  g.clear()
  if (!world) return
  const state = world.state()
  const v = viewport()
  const sx = (x: number) => v.x + v.w / 2 + (x - cam.x) * cam.s
  const sy = (y: number) => v.y + v.h / 2 + (y - cam.y) * cam.s
  const variant = variantMenu.value

  if (variant !== 'e') {
    fit(state.values(), 20)
    for (const e of world.entries) {
      const a = e.parent && state.get(e.parent)
      const b = state.get(e.key)
      if (a && b) g.moveTo(sx(a[0]!), sy(a[1]!)).lineTo(sx(b[0]!), sy(b[1]!))
    }
    g.stroke({ width: 1, color: COLORS.edge })
    for (const kind of ['d', 'f'] as const) {
      for (const e of world.entries) {
        const p = state.get(e.key)
        if (p && e.kind === kind) g.circle(sx(p[0]!), sy(p[1]!), kind === 'd' ? 3 : 3.5)
      }
      g.fill(kind === 'd' ? COLORS.dir : COLORS.file)
    }
    return
  }

  const byColor = new Map<number, [Entry, number[]][]>()
  let maxDepth = 1
  for (const e of world.entries) {
    const s = state.get(e.key)
    if (!s) continue
    maxDepth = Math.max(maxDepth, s[2]!)
    const c = e.kind === 'f' ? COLORS.file : DEPTH[Math.min(e.depth, DEPTH.length - 1)]!
    byColor.set(c, [...(byColor.get(c) ?? []), [e, s]])
  }
  if (shapeMenu.value === 'sunburst') {
    const R = (maxDepth + 1) * RING
    fit([[-R, -R], [R, R]], 4)
    const cx = sx(0), cy = sy(0)
    for (const [color, items] of byColor) {
      for (const [, [a0, a1, d]] of items) {
        const r0 = d! * RING * cam.s, r1 = (d! + 1) * RING * cam.s - 1
        if (!d) { g.circle(cx, cy, r1); continue }
        const t0 = 2 * Math.PI * a0! - Math.PI / 2, t1 = 2 * Math.PI * a1! - Math.PI / 2
        if (t1 - t0 < 1e-4) continue
        g.moveTo(cx + r0 * Math.cos(t0), cy + r0 * Math.sin(t0))
          .arc(cx, cy, r1, t0, t1)
          .arc(cx, cy, r0, t1, t0, true)
          .closePath()
      }
      g.fill(color)
    }
  } else {
    // Depth left to right, share of Files top to bottom, stretched to the screen.
    const bw = v.w / (maxDepth + 1)
    for (const [color, items] of byColor) {
      for (const [, [a0, a1, d]] of items) {
        const h = (a1! - a0!) * v.h
        if (h > 0.05) g.rect(v.x + d! * bw, v.y + a0! * v.h, bw - 1, Math.max(0.5, h - 0.5))
      }
      g.fill(color)
    }
  }
}

/** Where a Node is, for drift: world units, comparable within one variant. */
function driftPoint(s: number[]): number[] {
  const v = variantMenu.value
  if (v !== 'e') return s
  if (shapeMenu.value === 'sunburst') return radialPoint([s[0]!, s[1]!, s[2]! + 0.5])
  return [s[2]! * RING, ((s[0]! + s[1]!) / 2) * RING * 20]
}

function measureDrift() {
  if (!world) return
  const now = new Map([...world.state()].map(([k, s]) => [k, driftPoint(s)]))
  const before = visits.get(commit)
  visits.set(commit, now)
  if (!before) return void (driftText = 'first visit')
  let sum = 0, n = 0, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity
  for (const [k, [x, y]] of now) {
    x0 = Math.min(x0, x!)
    x1 = Math.max(x1, x!)
    y0 = Math.min(y0, y!)
    y1 = Math.max(y1, y!)
    const b = before.get(k)
    if (b) {
      sum += Math.hypot(x! - b[0]!, y! - b[1]!)
      n++
    }
  }
  const diag = Math.hypot(x1 - x0, y1 - y0) || 1
  driftText = `${((100 * sum) / n / diag).toFixed(2)}% of size`
}

let fps = 60
let lastStatus = 0
app.ticker.add((ticker) => {
  if (!repo || !world) return
  if (playing) {
    acc += (ticker.deltaMS / 1000) * speed()
    while (acc >= 1) {
      acc -= 1
      if (commit >= repo.snapshots.length - 1) { playing = false; break }
      goTo(commit + 1, 'play')
      if (variantMenu.value === 'c' && commit % KEYFRAME_EVERY === 0) keyframes.set(commit, world.state())
    }
  } else acc = 0
  playBtn.textContent = playing ? '❚❚' : '▶'
  const t = performance.now()
  const moving = world.update(t)
  workMs = workMs * 0.9 + (performance.now() - t) * 0.1
  draw()
  if (!moving && !playing && !recorded) {
    recorded = true
    measureDrift()
  }

  fps = fps * 0.95 + ticker.FPS * 0.05
  if (t - lastStatus > 250) {
    lastStatus = t
    const date = repo.dates[commit]?.toISOString().slice(0, 10)
    const files = repo.snapshots[commit]?.length ?? 0
    const kf = variantMenu.value === 'c' ? ` · keyframes ${keyframes.size} (from ${lastKeyframe ?? '–'})` : ''
    status.textContent =
      `${fps.toFixed(0)} fps · layout ${workMs.toFixed(1)} ms · ${moving ? 'moving' : 'settled'}\n` +
      `Commit ${commit + 1}/${repo.snapshots.length} ${date} · ${files} files · drift vs last visit: ${driftText}${kf}`
  }
})

syncUi()
await loadRepo()
