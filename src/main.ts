import { mount } from 'svelte'
import { Application, Container, Graphics, Text, TextStyle, UPDATE_PRIORITY } from 'pixi.js'
import { authorColors } from './colors'
import { Effects } from './effects'
import { mark, startFps, timed } from './fps.ts'
import { buildContributions, type Author, type Contributions } from './contributions'
import { buildHeat, heatColor, NONE_COLOR, type HeatAt, weigher } from './heat'
import { loadHistory, type History } from './history'
import { buildLayouts, type Box, type Layout } from './layout'
import { Motion } from './layout/motion.ts'
import { NODE_RADIUS, spotsOf, type Placed, type Spot } from './names'
import { Gestures, Grid, PICK_RADIUS, type Point } from './select'
import { advance, buildTimeline, type Period, type Timeline } from './timeline'
import { Scene } from './scene'
import Controls from './ui/Controls.svelte'
import { actions, shown, view } from './ui/state.svelte.ts'
import { personColor, rgb, tapSelect } from './ui/words.ts'

// Before the first paint, as Pixi takes a while to start.
view.loading = __EXAMPLES__[0]?.name
mount(Controls, { target: document.querySelector('#ui')! })
/** The top left of the colour key, which on a phone is in the canvas's bottom right corner. */
let key: Point = { x: Infinity, y: Infinity }
/** The whole page: between the phone and the full desktop layout it scrolls. */
const page = document.querySelector<HTMLElement>('#app')!
const stage = document.querySelector<HTMLElement>('#stage')!
const app = new Application()
await app.init({ resizeTo: stage, background: '#0c0f13', antialias: true, resolution: Math.min(window.devicePixelRatio, 2), autoDensity: true })
stage.appendChild(app.canvas)
// The box changes size without the window doing so, when the controls around it change.
new ResizeObserver(() => {
  const shades = stage.querySelector<HTMLElement>('.shades')
  if (!shades) key = { x: Infinity, y: Infinity }
  // It has no size while the panel hides it.
  else if (shades.offsetWidth) key = { x: shades.offsetLeft, y: shades.offsetTop }
  app.resize()
}).observe(stage)

const picker = document.querySelector<HTMLInputElement>('#picker')!
const panel = document.querySelector<HTMLElement>('#panel')!
/** The top of the panel, which is over the bottom of the canvas. */
let panelTop = Infinity
new ResizeObserver(() => {
  panelTop = panel.offsetHeight ? panel.offsetTop : Infinity
  dirty = true
}).observe(panel)
/** The size of the "Show whole tree" button with the room around it, in the canvas's top right corner. */
let whole: { width: number; height: number } | undefined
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
/** Kept free around the outermost Nodes' centres, in the drawing's units. */
const PAD = 8
/** Between the tree and a name, in CSS px. */
const GAP = 4
const MAX_FIT = 1.5
const MIN_SPAN = 0.2

let history: History | undefined
/** The Heat of each File, counting what is selected. */
let fileHeat: HeatAt | undefined
let motion = new Motion(buildLayouts([]))
const gestures = new Gestures()
const effects = new Effects()
/** The Paths of the Nodes as last drawn, and where; a Node's id is its index. */
let placed: { paths: string[]; points: Point[] } = { paths: [], points: [] }
/** The layout the scene's particles are built for. */
let built: Layout | undefined
/** The time the scene's colours are for, or during a drag were last worked out for. */
let tinted: number | undefined
/** The colour of each File coloured since then, by File id. */
const colors = new Map<number, number>()
let grid: Grid | undefined
let contributions: Contributions | undefined
let heatOf: ReturnType<typeof buildHeat> | undefined
/** The drawing is scaled about the middle of the canvas, where the middle of the tree is, to fit it; `fit` is that scale. */
let fit = 1
/** The extent of the selected Directory's wedge in the layout shown. */
let wedge: { layout: Layout; path: string; a0: number; a1: number; r0: number; r1: number } | undefined
let hovered: string | undefined
let info: { key: string; text: string } | undefined
/** A draw is due: the ticker draws, so a Commit step never builds a frame Pixi won't render. */
let dirty = false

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
  const forward = now > -Infinity && index > view.index && view.index >= 0
  const { filesAt, changesAt } = history
  view.index = index
  timed('layout', () => {
    const files = filesAt(index)
    view.files = files.length
    motion.go(files, now)
  })
  if (forward) {
    timed('effects', () => effects.start(changesAt(index), motion, now))
    shown.landed = { paths: effects.list.map((e) => e.path), at: now }
  } else effects.clear()
  dirty = true
}

/** How long the last answer took. */
let askMs = 0

/** Answers who contributed, where and when for the selection; lists change on a selection, not on every frame. */
function ask() {
  if (!contributions || !heatOf) return
  const start = performance.now()
  const selection = { author: view.author?.email, path: view.path, period: view.period }
  shown.answer = contributions.query(selection)
  fileHeat = heatOf(selection)
  askMs = performance.now() - start
  tinted = undefined
  dirty = true
}

/** The Path of the Node last tapped, forgotten when the selection changes any other way. */
let lastTap: string | undefined

function choose(author: Author | undefined, path: string) {
  lastTap = undefined
  view.author = author
  view.path = path
  info = undefined
  ask()
}

actions.pickAuthor = (author) => choose(author.email === view.author?.email ? undefined : author, view.path)
actions.pickPath = (path) => choose(view.author, path === view.path ? '' : path)
actions.clearAuthor = () => choose(undefined, view.path)
actions.clearPath = () => (view.path === '' ? undefined : choose(view.author, ''))

/** The period from the first Commit to `time`, or all time at the end of the Timeline. */
const until = (timeline: Timeline, time: number): Period | undefined => (time < timeline.end ? { from: timeline.start, to: time + 1 } : undefined)

/** Ends the period at `time` and shows the tree there. */
function endAt(timeline: Timeline, time: number) {
  view.period = until(timeline, time)
  ask()
  seek(time)
}

/** The tree has been moved, and the period and the lists have yet to catch up. */
let behind = false
/** When they last caught up with a move. */
let caughtUp = 0

actions.moveEnd = (time) => {
  const timeline = view.timeline
  if (!timeline) return
  const end = Math.min(timeline.end, Math.max(timeline.start, time))
  if (!view.playing && end === view.time) return
  view.playing = false
  // The tree follows at once, so that a drag is smooth; the ticker asks for the rest.
  seek(end)
  behind = true
  dirty = true
}
actions.showTree = () => {
  gestures.reset()
  draw()
}
actions.reset = () => {
  gestures.reset()
  dirty = true
  if (view.timeline) actions.moveEnd(view.timeline.end)
  choose(undefined, '')
}

/** While playing, how often the period and the lists catch up with the tree. */
const ANSWER_MS = 200
/** With Reduce Motion, play steps a year or a tenth of the Timeline, whichever is less, this far apart. */
const STEP_MS = 900
const YEAR_MS = 365.25 * 86_400_000
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')
/** Wall clock since the period caught up, or since the last step. */
let waited = 0

/** Moves the end of the period to the tree's time. */
function follow() {
  behind = false
  view.period = until(view.timeline!, view.time)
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
  if (behind) follow()
  // From the end, it plays again from the first Commit.
  if (!view.period) endAt(timeline, timeline.start)
  waited = 0
  view.playing = true
}

function play(ms: number) {
  const timeline = view.timeline!
  const calm = reducedMotion.matches
  waited += ms
  if (calm && waited < STEP_MS) return
  // No tween or effects with Reduce Motion.
  const step = Math.min(YEAR_MS, (timeline.end - timeline.start) / 10)
  seek(calm ? view.time + step : advance(timeline, view.time, ms), calm ? -Infinity : undefined)
  const done = view.time >= timeline.end
  // A large history takes long to answer, so it is asked less often.
  if (!done && !calm && waited < Math.max(ANSWER_MS, 5 * askMs)) return
  waited = 0
  follow()
  if (done) view.playing = false
}

/** The colour of a File at the time shown. */
function fileColor(file: number) {
  const hit = fileHeat!(file, view.time)
  return hit ? heatColor(rgb(personColor(hit.email, shown.answer!.top, shown.colors, view.author?.email)), hit.heat) : NONE_COLOR
}

function draw() {
  timed('draw', drawNow)
}

function drawNow() {
  if (!history) return
  const rebuilt = built !== motion.layout
  if (rebuilt) scene.rebuild((built = motion.layout))
  // During a drag the colours catch up together with the lists, which ask for it by clearing
  // `tinted`. Until then only Files that have no colour yet get one.
  const recolour = tinted === undefined || (!behind && tinted !== view.time)
  if (recolour) {
    colors.clear()
    tinted = view.time
  }
  if (recolour || rebuilt) {
    scene.tint((file) => {
      let color = colors.get(file)
      if (color === undefined) colors.set(file, (color = fileColor(file)))
      return color
    })
  }
  const [width, height] = [app.screen.width, app.screen.height]
  const [cx, cy] = [width / 2, height / 2]
  const now = performance.now()
  const at = motion.at(now)
  // Fit the tree to the canvas, leaving room for the names.
  const box = motion.box(now)
  const [w, h] = [box.x1 - box.x0 + 2 * PAD, box.y1 - box.y0 + 2 * PAD]
  fit = Math.min(MAX_FIT, Math.max(0.05, Math.min((width - 2 * ROOM_X) / w, (height - 2 * ROOM_Y) / h)))
  // Where the Root goes for the middle of the tree to be in the middle of the canvas.
  const root = { x: cx - (box.x0 + box.x1) / 2, y: cy - (box.y0 + box.y1) / 2 }
  const k = gestures.view.k
  scene.root.position.set(gestures.view.x + k * (1 - fit) * cx, gestures.view.y + k * (1 - fit) * cy)
  scene.root.scale.set(k * fit)
  // One finger scrolls the page at the normal zoom and pans the tree once zoomed in. Read when a finger goes down.
  app.canvas.style.touchAction = k > 1 ? 'none' : 'pan-y'
  view.moved = k !== 1 || gestures.view.x !== 0 || gestures.view.y !== 0
  scene.place(at, root.x, root.y, effects.live(now), now)
  placed = { paths: built!.paths, points: scene.nodes }
  grid = undefined
  drawSelection(root.x, root.y, box, k * fit)
  const [halfW, halfH] = [(w * fit) / 2, (h * fit) / 2]
  if (view.moved) drawNamesMoved(width, height, { root: scene.root.toGlobal(root), scale: k * fit, xy: at })
  else drawNames(width, height, { x: cx + (root.x - cx) * fit, y: cy + (root.y - cy) * fit }, { x0: cx - halfW, y0: cy - halfH, x1: cx + halfW, y1: cy + halfH })
  showPanel()
}

/** Outlines the selected Directory's wedge around the Root at `(cx, cy)`, within `box`, or rings the selected File. */
function drawSelection(cx: number, cy: number, box: Box, scale: number) {
  ring.clear()
  const id = view.path && built ? built.find(view.path) : -1
  if (id < 0 || !built) return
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
  const start = a0 - 0.03
  const end = Math.min(a1 + 0.03, start + 2 * Math.PI)
  const [out, back]: [Point[], Point[]] = [[], []]
  const steps = Math.ceil((end - start) / 0.02)
  for (let i = 0; i <= steps; i++) {
    const a = start + ((end - start) * i) / steps
    const [dx, dy] = [Math.sin(a), -Math.cos(a)]
    // The outer side stops at the tree's edge: a wide wedge with one deep branch would else reach far out of the canvas.
    const r = Math.max(r0 + 20, Math.min(r1, exit({ x: 0, y: 0 }, box, 10, 10, dx, dy)))
    out.push({ x: cx + r * dx, y: cy + r * dy })
    back.push({ x: cx + r0 * dx, y: cy + r0 * dy })
  }
  ring.poly([...out, ...back.reverse()]).stroke(stroke)
}

/** How far from `root` the direction `(dx, dy)`, a unit vector, leaves `box` with `mx` and `my` added on its sides. */
function exit(root: Point, box: Box, mx: number, my: number, dx: number, dy: number) {
  return Math.min(
    ((dx > 0 ? box.x1 - root.x : root.x - box.x0) + mx) / Math.abs(dx),
    ((dy > 0 ? box.y1 - root.y : root.y - box.y0) + my) / Math.abs(dy),
  )
}

/** The label for the `i`th name drawn, saying `path`. */
function labelAt(i: number, path: string, picked: boolean) {
  const label = (names.children[i] as Text | undefined) ?? names.addChild(new Text({ text: '' }))
  label.text = path
  label.style = picked ? PICKED_STYLE : NAME_STYLE
  return label
}

const overlap = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/**
 * Writes the names of the top-level Directories, and of the selected one, just outside `tree`,
 * each in its Directory's direction from the Root, while the tree is at the normal zoom.
 */
function drawNames(width: number, height: number, root: Point, tree: Box) {
  const layout = built
  const wanted: { path: string; angle: number; picked: boolean }[] = []
  if (layout) {
    const sel = view.path
    const near = (p: string) => !!sel && (p === sel || p.startsWith(sel + '/') || sel.startsWith(p + '/'))
    const id = sel ? layout.find(sel) : -1
    if (id >= 0 && id < layout.directories) wanted.push({ path: sel, angle: (layout.spans[2 * id]! + layout.spans[2 * id + 1]!) / 2, picked: true })
    for (let i = 1; i < layout.directories; i++) {
      const path = layout.paths[i]!
      const [a0, a1] = [layout.spans[2 * i]!, layout.spans[2 * i + 1]!]
      if (!path.includes('/') && a1 - a0 > MIN_SPAN && !near(path)) wanted.push({ path, angle: (a0 + a1) / 2, picked: false })
    }
  }
  const taken: Box[] = []
  let used = 0
  for (const { path, angle, picked } of wanted) {
    const label = labelAt(used, path, picked)
    const [dx, dy] = [Math.sin(angle), -Math.cos(angle)]
    const [w, h] = [label.width, label.height]
    // The name's middle goes as far from the Root as it takes for the name to be clear of the tree.
    const reach = exit(root, tree, GAP + w / 2, GAP + h / 2, dx, dy)
    let x = Math.max(4, Math.min(width - w - 4, root.x + reach * dx - w / 2))
    let y = root.y + reach * dy - h / 2
    /** A name too long for the room beside the tree goes above or below it. */
    const clear = () => {
      if (x < tree.x1 && x + w > tree.x0 && y < tree.y1 && y + h > tree.y0) y = dy > 0 ? tree.y1 + GAP : tree.y0 - GAP - h
    }
    clear()
    if (x + w > key.x && y + h > key.y) {
      x = Math.max(4, key.x - GAP - w)
      clear()
    }
    y = Math.max(2, Math.min(height - h - 2, y))
    const box = { x0: x, x1: x + w, y0: y, y1: y + h }
    if (taken.some((t) => overlap(t, box))) continue
    taken.push(box)
    label.position.set(x, y)
    label.visible = true
    used++
  }
  for (let i = used; i < names.children.length; i++) names.children[i]!.visible = false
}

/**
 * Writes the same names while the tree is zoomed or moved: each beside a part of its Directory that is in
 * view, on the side away from the Root, or at the edge of the canvas if the Directory goes on past it.
 */
function drawNamesMoved(width: number, height: number, placed: Placed) {
  const layout = built!
  const sel = view.path
  const id = sel ? layout.find(sel) : -1
  const span = (i: number) => layout.spans[2 * i + 1]! - layout.spans[2 * i]!
  const ids: number[] = []
  for (let i = 1; i < layout.directories; i++) {
    // Zoomed in, there is room for the names of smaller Directories.
    if (layout.parents[i] === 0 && i !== id && span(i) * gestures.view.k > MIN_SPAN) ids.push(i)
  }
  // The larger ones get their places first, but after the selected one.
  ids.sort((a, b) => span(b) - span(a))
  if (id > 0 && id < layout.directories) ids.unshift(id)
  if (!whole) {
    const button = stage.querySelector<HTMLElement>('.whole')
    if (button) whole = { width: width - button.offsetLeft + GAP, height: button.offsetTop + button.offsetHeight + GAP }
    // The button comes only after this draw.
    else dirty = true
  }
  const taken: Box[] = [{ x0: key.x, y0: key.y, x1: Infinity, y1: Infinity }]
  if (whole) taken.push({ x0: width - whole.width, y0: 0, x1: width, y1: whole.height })
  // The panel of a selection stays, but one for the Node under the mouse must not push names about.
  const inView = { x0: 0, y0: 0, x1: width, y1: sel ? Math.min(height, panelTop) : height }
  /** The rows clear of the button and the key, for a name that has no room beside them. */
  const between = { ...inView, y0: whole?.height ?? 0, y1: Math.min(inView.y1, key.y) }
  let used = 0
  let named = false
  for (const i of ids) {
    const path = layout.paths[i]!
    // The selected Directory's name stands for the one it is in.
    if (named && sel.startsWith(path + '/')) continue
    const spots = spotsOf(layout, i, placed, inView)
    if (!spots.length) continue
    // Kept even without room for it, as giving a label another text on every frame is slow.
    const label = labelAt(used++, path, i === id)
    const [w, h] = [label.width, label.height]
    const place = (spot: Spot, view: Box) => {
      const [ox, oy] = [spot.x - placed.root.x, spot.y - placed.root.y]
      const far = Math.hypot(ox, oy) || 1
      const [dx, dy] = [ox / far, oy / far]
      const gap = GAP + (spot.node ? NODE_RADIUS * placed.scale : 0)
      const reach = Math.min((gap + w / 2) / Math.abs(dx), (gap + h / 2) / Math.abs(dy))
      const x = Math.max(4, Math.min(width - w - 4, spot.x + reach * dx - w / 2))
      const y = Math.max(view.y0 + 2, Math.min(view.y1 - h - 2, spot.y + reach * dy - h / 2))
      const box = { x0: x, y0: y, x1: x + w, y1: y + h }
      if (taken.some((t) => overlap(t, box))) return false
      taken.push(box)
      label.position.set(x, y)
      return true
    }
    label.visible = spots.some((spot) => place(spot, inView)) || spotsOf(layout, i, placed, between).some((spot) => place(spot, between))
    named ||= i === id && label.visible
  }
  for (let i = used; i < names.children.length; i++) names.children[i]!.visible = false
}

/** The last answer of `topAuthor`, kept while only the Commit shown changes, as playing does often. */
let topOf: { key: string; name?: string } | undefined

/** The name of who has the largest share of the Heat of a Path, at the end of the selected period. */
function topAuthor(path: string): string | undefined {
  const period = view.period
  const key = `${period?.from}:${period?.to}:${path}`
  if (topOf?.key === key) return topOf.name
  const weight = weigher(history!)
  const end = period ? period.to - 1 : view.timeline!.end
  const shares = new Map<string, { email: string; heat: number }>()
  let top: { email: string; heat: number } | undefined
  let previous: unknown
  contributions?.work({ path, period }, (c) => {
    // Visited once per File, and also after the end.
    const time = c.date.getTime()
    if (c === previous || time > end) return
    previous = c
    const who = shares.get(c.email) ?? { email: c.email, heat: 0 }
    shares.set(c.email, who)
    who.heat += weight(time)
    if (!top || who.heat > top.heat) top = who
  })
  topOf = { key, name: top && contributions!.author(top.email).name }
  return topOf.name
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
  return `${path || '(root)'}\n${file ? 'File' : 'Directory'}${date}${by ? ` · lately ${by}` : ''}`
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

function tapAt(at: Point) {
  const id = pick(at)
  const node = id === undefined ? undefined : { path: placed.paths[id]!, file: id >= (built?.directories ?? 0) }
  const tap = tapSelect(node, lastTap)
  if (tap.path !== view.path) choose(view.author, tap.path)
  lastTap = tap.last
}

/** Stops a pan or zoom from leaving the canvas empty. */
function keepInView() {
  const [width, height] = [app.screen.width, app.screen.height]
  const [cx, cy] = [width / 2, height / 2]
  // Where the Nodes are without pan and zoom: the opposite of `toDrawing`.
  const points = placed.points.map((p) => ({ x: cx + (p.x - cx) * fit, y: cy + (p.y - cy) * fit }))
  gestures.keep(points, width, height)
}

const canvas = app.canvas
const where = (e: MouseEvent): Point => {
  const box = canvas.getBoundingClientRect()
  return { x: e.clientX - box.left, y: e.clientY - box.top }
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId)
  gestures.down(e.pointerId, where(e))
})
canvas.addEventListener('pointermove', (e) => {
  if (gestures.move(e.pointerId, where(e))) {
    keepInView()
    draw()
  } else if (e.pointerType === 'mouse' && e.buttons === 0) {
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
    // Where the page can scroll, a plain wheel scrolls it. A trackpad pinch arrives with ctrlKey set.
    if (page.scrollHeight > page.clientHeight && !e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    gestures.wheel(where(e), e.deltaY)
    keepInView()
    draw()
  },
  { passive: false },
)

function show(json: unknown) {
  history = loadHistory(json)
  hovered = built = wedge = info = topOf = lastTap = undefined
  motion = new Motion(buildLayouts(history.paths()))
  contributions = buildContributions(history)
  heatOf = buildHeat(history, contributions)
  shown.colors = authorColors(contributions.colorOrder)
  view.author = undefined
  view.path = ''
  view.period = undefined
  gestures.reset()
  view.playing = false
  behind = false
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
  // A large history takes long to answer, so during a drag it is asked less often.
  else if (behind && performance.now() - caughtUp >= 5 * askMs) {
    follow()
    caughtUp = performance.now()
  }
  const moving = motion.moving(performance.now()) || effects.live(performance.now()).length > 0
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

/** Counts the choices: only the latest one counts, so one that answers late is ignored. */
let latest = 0

/** Reads and shows a History File, or says that it could not. The old view stays whole until it has loaded. */
async function load(repo: string, name: string, read: () => Promise<unknown>) {
  const choice = ++latest
  view.loading = repo || undefined
  try {
    const json = await read()
    if (choice !== latest) return
    show(json)
    view.repo = repo
    view.repoName = repo || name.replace(/(\.history)?\.json$/, '')
    view.error = undefined
  } catch (e) {
    if (choice !== latest) return
    console.error(e)
    view.error = { name, own: repo === OWN }
  }
  view.loading = undefined
}

async function showFile(file: File | undefined) {
  if (file) await load(OWN, file.name, async () => JSON.parse(await file.text()))
}

async function showExample(name: string) {
  await load(name, name, async () => {
    mark('fetch-start')
    const res = await fetch(urls[`../examples/${name}.history.json`] ?? '')
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const json: unknown = await res.json()
    mark('fetch-done')
    return json
  })
}

actions.openRepo = (name) => {
  if (name !== view.repo) return void showExample(name)
  // Back to what is shown: gives up what is loading.
  latest++
  view.loading = undefined
}
actions.chooseFile = () => {
  // So that choosing the same file again, after making it anew, reads it again.
  picker.value = ''
  picker.click()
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
