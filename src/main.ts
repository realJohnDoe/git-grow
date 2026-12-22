import { mount } from 'svelte'
import { Application, Container, Graphics, Text, TextStyle, UPDATE_PRIORITY } from 'pixi.js'
import { lastCommits, placeAuthors } from './authors'
import { Effects } from './effects'
import { mark, startFps, timed } from './fps.ts'
import { buildContributions, type Author, type Contributions } from './contributions'
import { buildFileHeat, buildHeat, heatColor, NONE_COLOR, type Heat } from './heat'
import { loadHistory, type History } from './history'
import { RING, type Layout } from './layout'
import { Motion } from './layout/motion.ts'
import { Gestures, Grid, PICK_RADIUS, type Point } from './select'
import { advance, buildTimeline, type Period } from './timeline'
import { Scene } from './scene'
import { buildTree, type Tree } from './tree'
import Controls from './ui/Controls.svelte'
import { actions, shown, view } from './ui/state.svelte.ts'
import { afterPath, afterPeriod, afterPerson, directoryOf, personColor, rgb } from './ui/words.ts'

mount(Controls, { target: document.querySelector('#ui')! })
const stage = document.querySelector<HTMLElement>('#stage')!
const app = new Application()
await app.init({ resizeTo: stage, background: '#0c0f13', antialias: true })
stage.appendChild(app.canvas)
// The box changes size without the window doing so, when the controls around it change.
new ResizeObserver(() => app.resize()).observe(stage)

const picker = document.querySelector<HTMLInputElement>('#picker')!
const panel = document.querySelector<HTMLElement>('#panel')!
const scene = new Scene(app.renderer)
const ring = new Graphics()
scene.root.addChild(ring)
app.stage.addChild(scene.root)
/** The names of the top-level Directories around the tree, in screen space. */
const names = new Container()
app.stage.addChild(names)
const NAME_STYLE = new TextStyle({ fontSize: 13, fontWeight: '600', fill: '#a9b7c6', stroke: { color: '#0c0f13', width: 4 } })
const PICKED_STYLE = new TextStyle({ fontSize: 13, fontWeight: '600', fill: '#f2f6fa', stroke: { color: '#0c0f13', width: 4 } })
/** Room kept free on each side and above and below the tree, for the names. */
const ROOM_X = 65
const ROOM_Y = 28
const MAX_FIT = 1.5
const MIN_SPAN = 0.2

let history: History | undefined
let tree: Tree | undefined
let heat: Heat | undefined
/** The Heat of each File, counting what is selected. */
let fileHeat: ReturnType<typeof buildFileHeat> | undefined
const motion = new Motion()
const gestures = new Gestures()
const effects = new Effects()
/** The Paths of the Nodes as last drawn, and where; a Node's id is its index. */
let placed: { paths: string[]; points: Point[] } = { paths: [], points: [] }
/** The layout the scene's particles are built for. */
let built: Layout | undefined
/** The time the scene's colours are for. */
let tinted: number | undefined
/** Each Author's latest Commit up to the Commit shown. */
let lastOf: { index: number; last: Map<string, number> } | undefined
let grid: Grid | undefined
let contributions: Contributions | undefined
/** The Authors as last drawn, at the screen-independent place of the drawing. */
let marks: { email: string; name: string; x: number; y: number }[] = []
/** The tree is scaled about the middle of the box to fit it; `fit` is that scale. */
let fit = 1
/** The extent of the selected Directory's wedge in the layout shown. */
let wedge: { layout: Layout; path: string; a0: number; a1: number; r0: number; r1: number } | undefined
let hovered: string | undefined
let info: { key: string; text: string } | undefined
/** A draw is due: the ticker draws, so a Commit step never builds a frame Pixi won't render. */
let dirty = false

/** Where each Node is shown at `now`, by Path. */
function positions(now: number) {
  const xy = motion.at(now)
  return new Map(motion.layout.paths.map((p, i) => [p, { x: xy[2 * i]!, y: xy[2 * i + 1]! }]))
}

/**
 * Shows the tree at the latest Commit not after `time`; the layout moves only when the Commit changes.
 * A tween that starts at `now = -Infinity` has already ended, so the new layout shows at once.
 */
function seek(time: number, now = performance.now()) {
  const timeline = view.timeline
  if (!history || !timeline) return
  view.time = Math.min(timeline.end, Math.max(timeline.start, time))
  const index = timeline.commitAt(view.time)
  if (index === view.index) return
  // Only a step forward plays the landed Commit's effects; a jump back or a first show plays none.
  const before = now > -Infinity && index > view.index && view.index >= 0 ? positions(now) : undefined
  const previous = view.index
  view.index = index
  view.files = history.filesAt(index).length
  timed('layout', () => motion.go(history!.filesAt(index), now))
  if (before && tree) effects.start(history.changesAt(index), tree.directoriesAt(previous), tree.directoriesAt(index), before, motion, now, history.commits[index]!.email)
  else effects.clear()
  dirty = true
}

/** How long the last answer took. */
let askMs = 0

/** Answers who contributed, where and when for the selection; lists change on a selection, not on every frame. */
function ask() {
  if (!history || !contributions) return
  const start = performance.now()
  const selection = { author: view.author?.email, path: view.path, period: view.period }
  shown.answer = contributions.query(selection)
  fileHeat = buildFileHeat(history, (visit) => contributions!.work(selection, visit))
  askMs = performance.now() - start
  tinted = undefined
  dirty = true
}

function choose(author: Author | undefined, path: string, tab: typeof view.tab) {
  view.author = author
  view.path = path
  view.tab = tab
  info = undefined
  ask()
}

actions.pickAuthor = (author) => {
  const next = afterPerson({ author: view.author?.email, path: view.path }, author.email)
  choose(next.author ? author : undefined, view.path, next.tab)
}
actions.pickPath = (path) => {
  const next = afterPath({ author: view.author?.email, path: view.path }, path)
  choose(view.author, next.path, next.tab)
}
actions.clearAuthor = () => choose(undefined, view.path, 'who')
actions.clearPath = () => (view.path === '' ? undefined : choose(view.author, '', 'where'))
/** Selects a period and shows the tree at its end. */
function setPeriod(period: Period | undefined) {
  view.period = period
  ask()
  if (view.timeline) seek(period ? period.to - 1 : view.timeline.end)
}

/** The period was made by playing without one, so more playing grows it rather than slides it. */
let growing = false

/** A period the user selects, which ends any playing. */
function select(period: Period | undefined) {
  view.playing = growing = false
  setPeriod(period)
}

/** The period, or all time if it covers the whole Timeline. */
const narrowed = (p: Period) => (view.timeline && p.from <= view.timeline.start && p.to > view.timeline.end ? undefined : p)

actions.moveEnd = (time) => {
  const timeline = view.timeline
  if (!timeline) return
  const end = Math.min(timeline.end, Math.max(timeline.start, time))
  select(narrowed({ from: Math.min(view.period?.from ?? timeline.start, end), to: end + 1 }))
}
actions.dragPeriod = (period) => {
  const next = narrowed(period)
  // Most moves of a drag stay in the same quarter.
  if (next?.from !== view.period?.from || next?.to !== view.period?.to) select(next)
}
actions.pickPeriod = (period) => {
  view.tab = afterPeriod({ author: view.author?.email, path: view.path }, period)
  select(period)
}
actions.reset = () => {
  select(undefined)
  choose(undefined, '', 'who')
}

/** While playing, how often the period and the lists catch up with the tree. */
const ANSWER_MS = 200
/** With Reduce Motion, play steps a year at a time, this far apart. */
const STEP_MS = 900
const YEAR_MS = 365.25 * 86_400_000
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
/** Wall clock since the period caught up, or since the last step. */
let waited = 0

/** Moves the end of the period to the tree's time, taking the start along unless it grows. */
function follow() {
  const { period, time } = view
  if (!period) return
  view.period = { from: growing ? period.from : time + 1 - (period.to - period.from), to: time + 1 }
  ask()
}

actions.toggle = () => {
  const timeline = view.timeline
  if (!timeline) return
  if (view.playing) {
    view.playing = false
    follow()
    return
  }
  const period = view.period
  if (!period) {
    growing = true
    setPeriod({ from: timeline.start, to: timeline.start + 1 })
  } else if (!growing && period.to > timeline.end) {
    // A period at the end slides again from the start.
    setPeriod({ from: timeline.start, to: timeline.start + period.to - period.from })
  }
  waited = 0
  view.playing = true
}

function play(ms: number) {
  const timeline = view.timeline!
  const calm = reducedMotion.matches
  waited += ms
  if (calm && waited < STEP_MS) return
  // No tween or effects with Reduce Motion.
  seek(calm ? view.time + YEAR_MS : advance(timeline, view.time, ms), calm ? -Infinity : undefined)
  const done = view.time >= timeline.end
  // A large history takes long to answer, so it is asked less often.
  if (!done && !calm && waited < Math.max(ANSWER_MS, 5 * askMs)) return
  waited = 0
  if (done && growing) select(undefined)
  else follow()
  if (done) view.playing = false
}

function draw() {
  timed('draw', drawNow)
}

function drawNow() {
  if (!history || !tree || !heat) return
  if (built !== motion.layout) {
    built = motion.layout
    scene.rebuild(built, tree.edgesAt(view.index))
    tinted = undefined
  }
  if (tinted !== view.time) {
    const ids = new Map(history.filesAt(view.index).map((f) => [f.path, f.id]))
    scene.tint((path) => {
      const hit = fileHeat!(ids.get(path)!, view.time)
      return hit ? heatColor(rgb(personColor(hit.email, shown.top, view.author?.email)), hit.heat) : NONE_COLOR
    })
    tinted = view.time
  }
  const [width, height] = [app.screen.width, app.screen.height]
  const [cx, cy] = [width / 2, height / 2]
  const now = performance.now()
  const at = motion.at(now)
  // Fit the tree, and the Authors on the rim around it, to the box, leaving room for the names.
  let reach = 0
  for (let i = 0; i < at.length; i += 2) reach = Math.max(reach, Math.hypot(at[i]!, at[i + 1]!))
  const radius = Math.min((width - 2 * ROOM_X) / 2, (height - 2 * ROOM_Y) / 2)
  fit = Math.min(MAX_FIT, Math.max(0.05, radius / (reach + RING + 8)))
  const k = gestures.view.k
  scene.root.position.set(gestures.view.x + k * (1 - fit) * cx, gestures.view.y + k * (1 - fit) * cy)
  scene.root.scale.set(k * fit)
  scene.place(at, cx, cy, effects.live(now), now)
  if (lastOf?.index !== view.index) lastOf = { index: view.index, last: lastCommits(history, view.index) }
  const authors = placeAuthors(history, heat, lastOf.last, scene.ids, at, view.time)
  scene.drawAuthors(authors, effects.liveBeams(now), cx, cy)
  marks = authors.map((m) => ({ email: m.email, name: m.name, x: cx + m.x, y: cy + m.y }))
  placed = { paths: scene.paths, points: scene.nodes }
  grid = undefined
  drawSelection(cx, cy, k * fit)
  drawNames(width, height, radius)
  showPanel()
}

/** Outlines the selected Directory's wedge, or rings the selected File. */
function drawSelection(cx: number, cy: number, scale: number) {
  ring.clear()
  const id = view.path ? scene.ids.get(view.path) : undefined
  if (id === undefined || !built) return
  const stroke = { width: 2 / scale, color: '#f2f6fa' }
  if (id >= built.directories) {
    const node = scene.nodes[id]!
    ring.circle(node.x, node.y, 9).stroke(stroke)
    return
  }
  if (wedge?.layout !== built || wedge.path !== view.path) {
    const { paths, xy, spans } = built
    let r1 = 0
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i]!
      if (p === view.path || p.startsWith(view.path + '/')) r1 = Math.max(r1, Math.hypot(xy[2 * i]!, xy[2 * i + 1]!))
    }
    const r0 = Math.hypot(xy[2 * id]!, xy[2 * id + 1]!)
    wedge = { layout: built, path: view.path, a0: spans[2 * id]!, a1: spans[2 * id + 1]!, r0: Math.max(0, r0 - 10), r1: r1 + 10 }
  }
  const { a0, a1, r0, r1 } = wedge
  // Angles run clockwise from straight up; Pixi's from the right.
  const start = a0 - Math.PI / 2 - 0.03
  const end = Math.min(a1 - Math.PI / 2 + 0.03, start + 2 * Math.PI)
  const on = (a: number, r: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)] as const
  ring
    .moveTo(...on(start, r0))
    .lineTo(...on(start, r1))
    .arc(cx, cy, r1, start, end)
    .lineTo(...on(end, r0))
    .arc(cx, cy, r0, end, start, true)
    .closePath()
    .stroke(stroke)
}

/** Writes the names of the top-level Directories, and of the selected one, just outside the tree. */
function drawNames(width: number, height: number, radius: number) {
  const layout = built
  const wanted: { path: string; angle: number; picked: boolean }[] = []
  if (layout) {
    const sel = view.path
    const near = (p: string) => !!sel && (p === sel || p.startsWith(sel + '/') || sel.startsWith(p + '/'))
    const id = sel ? scene.ids.get(sel) : undefined
    if (id !== undefined && id < layout.directories) wanted.push({ path: sel, angle: (layout.spans[2 * id]! + layout.spans[2 * id + 1]!) / 2, picked: true })
    for (let i = 1; i < layout.directories; i++) {
      const path = layout.paths[i]!
      const [a0, a1] = [layout.spans[2 * i]!, layout.spans[2 * i + 1]!]
      if (!path.includes('/') && a1 - a0 > MIN_SPAN && !near(path)) wanted.push({ path, angle: (a0 + a1) / 2, picked: false })
    }
  }
  const taken: { x0: number; x1: number; y0: number; y1: number }[] = []
  let used = 0
  for (const { path, angle, picked } of wanted) {
    const label = (names.children[used] as Text | undefined) ?? names.addChild(new Text({ text: '' }))
    label.text = path
    label.style = picked ? PICKED_STYLE : NAME_STYLE
    const [dx, dy] = [Math.sin(angle), -Math.cos(angle)]
    const [w, h] = [label.width, label.height]
    const reach = radius + (picked ? 16 : 8)
    const left = dx > 0.35 ? width / 2 + reach * dx : dx < -0.35 ? width / 2 + reach * dx - w : width / 2 + reach * dx - w / 2
    const x = Math.max(4, Math.min(width - w - 4, left))
    const y = Math.max(2, Math.min(height - h - 2, height / 2 + reach * dy - h / 2))
    const box = { x0: x, x1: x + w, y0: y, y1: y + h }
    if (taken.some((t) => box.x0 < t.x1 && t.x0 < box.x1 && box.y0 < t.y1 && t.y0 < box.y1)) continue
    taken.push(box)
    label.position.set(x, y)
    label.visible = true
    used++
  }
  for (let i = used; i < names.children.length; i++) names.children[i]!.visible = false
}

/** The last answer of `topAuthor`, kept while only the Commit shown changes, as playing does often. */
let topOf: { key: string; name?: string } | undefined

/** The name of who made the most Contributions to a Path, in the selected period. */
function topAuthor(path: string): string | undefined {
  const period = view.period
  const key = `${period?.from}:${period?.to}:${path}`
  if (topOf?.key === key) return topOf.name
  const counts = new Map<string, { name: string; n: number }>()
  let top: { name: string; n: number } | undefined
  let previous: unknown
  contributions?.work({ path, period }, (c) => {
    // Visited once per File, and also after the period ends.
    if (c === previous || (period && c.date.getTime() >= period.to)) return
    previous = c
    const who = counts.get(c.email) ?? { name: c.name, n: 0 }
    counts.set(c.email, who)
    who.n++
    if (!top || who.n > top.n) top = who
  })
  topOf = { key, name: top?.name }
  return top?.name
}

/** A Node's Path, the Commit Date of the last Change to it or anything under it, and its top Author. */
function describe(path: string): string {
  if (!history) return ''
  const index = view.index
  const file = history.filesAt(index).find((f) => f.path === path)
  let last: Date | undefined
  for (let i = index; i >= 0 && !last; i--) {
    const hit = history.changesAt(i).some((c) => (file ? c.file === file.id : !path || c.path === path || c.path.startsWith(`${path}/`)))
    if (hit) last = history.commits[i]!.date
  }
  const date = last ? ` · last changed ${last.toISOString().slice(0, 10)}` : ''
  const by = topAuthor(path)
  return `${path || '(root)'}\n${file ? 'File' : 'Directory'}${date}${by ? ` · most by ${by}` : ''}`
}

function showPanel() {
  const path = hovered ?? (view.path || undefined)
  if (path === undefined) {
    panel.hidden = true
    return
  }
  const key = `${view.index}:${view.period?.from}:${view.period?.to}:${path}`
  if (info?.key !== key) info = { key, text: describe(path) }
  panel.textContent = info.text
  panel.hidden = false
}

/** The point of the drawing under a point of the canvas: undoes the pan and zoom, then the fit. */
function toDrawing(at: Point): Point {
  const p = gestures.toWorld(at)
  const [cx, cy] = [app.screen.width / 2, app.screen.height / 2]
  return { x: (p.x - cx) / fit + cx, y: (p.y - cy) / fit + cy }
}

/** The id of the Node nearest to a point of the canvas, if one is within reach. */
function pick(at: Point): number | undefined {
  grid ??= new Grid(placed.points)
  const id = grid.nearest(toDrawing(at), PICK_RADIUS / (gestures.view.k * fit))
  return id < 0 ? undefined : id
}

/** What a tap selects: an Author, else the Directory of a Node, and nothing at all clears the Directory. */
function tapAt(at: Point) {
  const p = toDrawing(at)
  const reach = PICK_RADIUS / (gestures.view.k * fit)
  let near: (typeof marks)[number] | undefined
  let best = reach * reach
  for (const m of marks) {
    const d = (m.x - p.x) ** 2 + (m.y - p.y) ** 2
    if (d <= best) [near, best] = [m, d]
  }
  if (near) return actions.pickAuthor({ email: near.email, name: near.name })
  const id = pick(at)
  if (id === undefined) return actions.clearPath()
  actions.pickPath(directoryOf(placed.paths[id]!, id >= (built?.directories ?? 0)))
}

const canvas = app.canvas
const where = (e: MouseEvent): Point => {
  const box = canvas.getBoundingClientRect()
  return { x: e.clientX - box.left, y: e.clientY - box.top }
}
canvas.style.touchAction = 'none'
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId)
  gestures.down(e.pointerId, where(e))
})
canvas.addEventListener('pointermove', (e) => {
  if (gestures.move(e.pointerId, where(e))) draw()
  else if (e.pointerType === 'mouse' && e.buttons === 0) {
    const id = pick(where(e))
    const over = id === undefined ? undefined : placed.paths[id]
    if (over !== hovered) {
      hovered = over
      draw()
    }
  }
})
canvas.addEventListener('pointerup', (e) => {
  const tap = gestures.up(e.pointerId)
  if (tap) tapAt(tap)
  draw()
})
canvas.addEventListener('pointercancel', (e) => gestures.cancel(e.pointerId))
canvas.addEventListener('pointerleave', () => {
  if (hovered !== undefined) {
    hovered = undefined
    draw()
  }
})
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    gestures.wheel(where(e), e.deltaY)
    draw()
  },
  { passive: false },
)

function show(json: unknown) {
  history = loadHistory(json)
  hovered = built = lastOf = wedge = info = topOf = undefined
  tree = buildTree(history)
  heat = buildHeat(history)
  contributions = buildContributions(history)
  shown.top = contributions.topAuthors
  view.author = undefined
  view.path = ''
  view.tab = 'who'
  view.period = undefined
  view.playing = growing = false
  ask()
  mark('parse-done')
  const timeline = buildTimeline(history.commits.map((c) => c.date.getTime()))
  view.timeline = timeline
  view.total = history.commits.length
  view.index = -2 // so the first seek always lays out
  seek(timeline.end, -Infinity)
  // Utility priority runs after the renderer, so this is when the frame is on screen.
  app.ticker.addOnce(() => mark('first-frame'), undefined, UPDATE_PRIORITY.UTILITY)
}

app.ticker.add((ticker) => {
  if (view.playing && view.timeline) play(ticker.deltaMS)
  const moving = motion.moving(performance.now()) || effects.live(performance.now()).length > 0 || effects.liveBeams(performance.now()).length > 0
  if (dirty || moving) {
    draw()
    // Stay due while moving, so the first tick after the tween draws its end state.
    dirty = moving
  }
})
app.renderer.on('resize', draw)
const urls = import.meta.glob<string>('../examples/*.history.json', { query: '?url', import: 'default', eager: true })
const OWN = ''
view.repos = __EXAMPLES__.map(({ name, release }) => ({ name, label: `${name} ${release}` }))
view.repo = __EXAMPLES__[0]?.name ?? OWN

async function showFile(file: File | undefined) {
  if (!file) return
  view.repoName = file.name.replace(/(\.history)?\.json$/, '')
  show(JSON.parse(await file.text()))
}

async function showExample(name: string) {
  mark('fetch-start')
  const res = await fetch(urls[`../examples/${name}.history.json`] ?? '')
  if (!res.ok) return
  const json: unknown = await res.json()
  mark('fetch-done')
  view.repoName = name
  show(json)
}

actions.openRepo = (value) => {
  view.repo = value
  if (value === OWN) picker.click()
  else void showExample(value)
}
picker.addEventListener('change', () => void showFile(picker.files?.[0]))
// Dropped files are read in the browser and never uploaded.
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => {
  e.preventDefault()
  void showFile(e.dataTransfer?.files[0])
})

startFps()
// For scripts/measure.ts: jump to a Commit by index.
const probe = (window as unknown as { __gitGrow?: object }).__gitGrow
if (probe) {
  Object.assign(probe, {
    goTo: (index: number) => view.timeline && seek(view.timeline.start + view.timeline.fractionOf(index) * (view.timeline.end - view.timeline.start)),
    total: () => view.total,
    index: () => view.index,
    moving: () => motion.moving(performance.now()),
    // The screen point of the Directory nearest the middle of the canvas, to tap in scripts/measure.ts.
    centreNode: () => {
      const cx = app.screen.width / 2
      const cy = app.screen.height / 2
      // A Directory, but not the Root, which stands for everything.
      const near = placed.points.slice(1, built?.directories).reduce((a, b) => (Math.hypot(b.x - cx, b.y - cy) < Math.hypot(a.x - cx, a.y - cy) ? b : a))
      const at = scene.root.toGlobal(near)
      const box = canvas.getBoundingClientRect()
      return { x: box.left + at.x, y: box.top + at.y }
    },
  })
}
if (__EXAMPLES__[0]) await showExample(__EXAMPLES__[0].name)
