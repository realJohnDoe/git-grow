import { mount } from 'svelte'
import { Application, CanvasTextMetrics, Container, Graphics, Text, TextStyle, UPDATE_PRIORITY } from 'pixi.js'
import { authorColors } from './colors'
import { isDrawn, shows } from './detail'
import { Effects } from './effects'
import { mark, startFps, timed } from './fps.ts'
import { buildContributions, type Author, type Contributions } from './contributions'
import { buildDirHeat, buildHeat, heatColor, NONE_COLOR, type DirHeatAt, type FileHeat, type HeatAt, weigher } from './heat'
import { loadHistory, type History } from './history'
import { buildLayouts, type Box, type Layout } from './layout'
import { Motion, type Circle, type Circles } from './layout/motion.ts'
import { placeNames, type NameSize } from './names'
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
/** The names of places, in screen space. */
const names = new Container()
app.stage.addChild(names)
/**
 * A soft shadow in the background's colour, stacked so that a name reads on the brightest circle: one
 * copy leaves 1.4:1 next to the letters on white, `HALOS` of them more than 4.5:1.
 */
const HALOS = 4
function nameStyles(fontSize: number, fontWeight: '500' | '600' | '700', fill: string) {
  const font = { fontSize, fontWeight, fontFamily: ['system-ui', 'sans-serif'] }
  return {
    ink: new TextStyle({ ...font, fill }),
    halo: new TextStyle({ ...font, fill: '#0c0f13', padding: 6, dropShadow: { color: '#0c0f13', alpha: 1, blur: 3, distance: 0 } }),
  }
}
const NAME_STYLES: Record<NameSize, ReturnType<typeof nameStyles>> = {
  large: nameStyles(17, '700', '#ffffff'),
  medium: nameStyles(14, '600', '#e3eaf0'),
  small: nameStyles(12, '600', '#e3eaf0'),
  file: nameStyles(12, '500', '#e3eaf0'),
}
/** The label of each name drawn lately, by size and Path: giving one another text is slow. */
const labels = new Map<string, Container>()
/** How many labels are kept before the hidden ones are dropped. */
const MAX_LABELS = 500
/** The width of each name in each size, as measuring a text is slow. */
const widths = new Map<string, number>()
/** Kept free around the tree, in CSS px. */
const MARGIN = 10
/** Between a name and a button, in CSS px. */
const GAP = 4
const MAX_FIT = 1.5
/** The closest a zoom by hand comes, in CSS px per unit: a File's circle is then 80 px wide. */
const MAX_SCALE = 8

let history: History | undefined
/** The Heat of each File, counting what is selected. */
let fileHeat: HeatAt | undefined
/** The Heat of each Directory, likewise. */
let dirHeat: DirHeatAt | undefined
let motion = new Motion(buildLayouts([]))
const gestures = new Gestures()
const effects = new Effects()
/** The Paths of the Nodes as last drawn, and where in the drawing and in the layout; a Node's id is its index. */
let placed: { paths: string[]; points: Point[]; circles: Circles } = { paths: [], points: [], circles: motion.layout }
/** The layout the scene's particles are built for. */
let built: Layout | undefined
/** The time the scene's colours are for, or during a drag were last worked out for. */
let tinted: number | undefined
/** The colour of each File coloured since then, by File id, and of each Directory, by Path. */
const colors = new Map<number | string, number>()
let grid: Grid | undefined
let contributions: Contributions | undefined
let heatOf: ReturnType<typeof buildHeat> | undefined
let dirHeatOf: ReturnType<typeof buildDirHeat> | undefined
/** The drawing is scaled about the middle of the canvas, where the middle of the tree is, to fit it; `fit` is that scale. */
let fit = 1
/** CSS px per unit of the layout. */
const scaleNow = () => gestures.view.k * fit
/** Whether a circle is large enough on screen to be drawn. */
const isLarge = ({ r }: Circle) => isDrawn(shows(r, scaleNow()))
let hovered: string | undefined
let info: { key: string; text: string } | undefined
/** A draw is due: the ticker draws, so a Commit step never builds a frame Pixi won't render. */
let dirty = false

/**
 * Shows the tree at the latest Commit not after `time`; the layout moves only when the Commit changes.
 * A tween that starts at `now = -Infinity` has already ended, so the new layout shows at once,
 * without effects, as it always does with Reduce Motion.
 */
function seek(time: number, now = reducedMotion.matches ? -Infinity : performance.now()) {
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
    timed('effects', () => effects.start(changesAt(index), motion, now, isLarge))
    shown.landed = { paths: effects.changed, at: now }
  } else effects.clear()
  dirty = true
}

/** How long the last answer took. */
let askMs = 0

/** Answers who contributed, where and when for the selection; lists change on a selection, not on every frame. */
function ask() {
  if (!contributions || !heatOf || !dirHeatOf) return
  const start = performance.now()
  const selection = { author: view.author?.email, path: view.path, period: view.period }
  shown.answer = contributions.query(selection)
  fileHeat = heatOf(selection)
  dirHeat = dirHeatOf(selection)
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
  const step = Math.min(YEAR_MS, (timeline.end - timeline.start) / 10)
  seek(calm ? view.time + step : advance(timeline, view.time, ms))
  const done = view.time >= timeline.end
  // A large history takes long to answer, so it is asked less often.
  if (!done && !calm && waited < Math.max(ANSWER_MS, 5 * askMs)) return
  waited = 0
  follow()
  if (done) view.playing = false
}

const colorOf = (hit: FileHeat | undefined) =>
  hit ? heatColor(rgb(personColor(hit.email, shown.answer!.top, shown.colors, view.author?.email)), hit.heat) : NONE_COLOR

/** Whether a Directory is the selected Path, in it or around it. What has moved out of the Path is not. */
const isSelected = (path: string) => !view.path || path === view.path || path.startsWith(view.path + '/') || view.path.startsWith(path + '/')

/** The colour at the time shown of a File, given its id, or of a closed Directory, given its Path. */
function colorAt(node: number | string) {
  let color = colors.get(node)
  if (color === undefined) {
    if (typeof node === 'number') color = colorOf(fileHeat!(node, view.time))
    else color = isSelected(node) ? colorOf(dirHeat!(node, view.time)) : NONE_COLOR
    colors.set(node, color)
  }
  return color
}

function draw() {
  timed('draw', drawNow)
}

function drawNow() {
  if (!history) return
  const rebuilt = built !== motion.layout
  if (rebuilt) scene.rebuild((built = motion.layout))
  // During a drag the colours catch up together with the lists, which ask for it by clearing
  // `tinted`. Until then only Nodes that have no colour yet get one.
  const recolour = tinted === undefined || (!behind && tinted !== view.time)
  if (recolour) {
    colors.clear()
    tinted = view.time
  }
  if (recolour || rebuilt) scene.tint(colorAt, colorAt)
  const [width, height] = [app.screen.width, app.screen.height]
  const [cx, cy] = [width / 2, height / 2]
  const now = performance.now()
  const at = motion.at(now)
  // Fit the tree to the canvas.
  const box = motion.box(now)
  fit = Math.min(MAX_FIT, Math.max(1, Math.min(width, height) - 2 * MARGIN) / (box.x1 - box.x0))
  gestures.maxZoom = MAX_SCALE / fit
  // Where the Root goes for the middle of the tree to be in the middle of the canvas.
  const root = { x: cx - (box.x0 + box.x1) / 2, y: cy - (box.y0 + box.y1) / 2 }
  const k = gestures.view.k
  scene.root.position.set(gestures.view.x + k * (1 - fit) * cx, gestures.view.y + k * (1 - fit) * cy)
  const scale = scaleNow()
  scene.root.scale.set(scale)
  // One finger scrolls the page at the normal zoom and pans the tree once zoomed in. Read when a finger goes down.
  app.canvas.style.touchAction = k > 1 ? 'none' : 'pan-y'
  view.moved = k !== 1 || gestures.view.x !== 0 || gestures.view.y !== 0
  scene.place(at, root.x, root.y, scale, effects.live(now), now)
  placed = { paths: built!.paths, points: scene.nodes, circles: at }
  grid = undefined
  drawSelection(scale)
  drawNames(width, height, { x: scene.root.x + root.x * scale, y: scene.root.y + root.y * scale }, scale)
  showPanel()
}

/** Outlines the circle of the selected Directory, or rings the selected File, also while it is too small to be drawn. */
function drawSelection(scale: number) {
  ring.clear()
  const id = view.path && built ? built.find(view.path) : -1
  if (id < 0 || !built) return
  const r = placed.circles.radii[id]! * scale
  const { x, y } = scene.nodes[id]!
  ring.circle(x, y, (id < built.directories ? Math.max(r, 5) : Math.min(r, 16) + 4) / scale).stroke({ width: 2 / scale, color: '#f2f6fa' })
}

function measureName(text: string, size: NameSize) {
  const key = `${size} ${text}`
  let width = widths.get(key)
  if (width === undefined) widths.set(key, (width = CanvasTextMetrics.measureText(text, NAME_STYLES[size].ink).width))
  return width
}

function newLabel(text: string, size: NameSize) {
  const { halo, ink } = NAME_STYLES[size]
  const label = new Container()
  for (const style of [...Array<TextStyle>(HALOS).fill(halo), ink]) label.addChild(new Text({ text, style, anchor: 0.5 }))
  return names.addChild(label)
}

function dropLabels(all: boolean) {
  for (const [key, label] of labels) {
    if (!all && label.visible) continue
    label.destroy({ children: true })
    labels.delete(key)
  }
}

/** Writes the names of the places large enough on screen, keeping off what lies over the canvas. */
function drawNames(width: number, height: number, origin: Point, scale: number) {
  const taken: Box[] = [{ x0: key.x, y0: key.y, x1: Infinity, y1: Infinity }]
  if (view.moved) {
    if (!whole) {
      const button = stage.querySelector<HTMLElement>('.whole')
      if (button) whole = { width: width - button.offsetLeft + GAP, height: button.offsetTop + button.offsetHeight + GAP }
      // The button comes only after this draw.
      else dirty = true
    }
    if (whole) taken.push({ x0: width - whole.width, y0: 0, x1: width, y1: whole.height })
  }
  // The panel of a selection stays, but one for the Node under the mouse must not push names about.
  const bottom = view.path ? Math.min(height, panelTop) : height
  for (const label of labels.values()) label.visible = false
  for (const { path, text, size, box } of placeNames(built!, placed.circles, origin, scale, { width, height, bottom, taken }, measureName)) {
    const id = `${size} ${path}`
    let label = labels.get(id)
    if (!label) labels.set(id, (label = newLabel(text, size)))
    label.visible = true
    label.position.set((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2)
  }
  if (labels.size > MAX_LABELS) dropLabels(false)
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

/** Whether a Node was large enough to be drawn, by id. */
const wasDrawn = (id: number) => id === 0 || isDrawn(shows(placed.circles.radii[id]!, scaleNow()))

/** The id of the drawn Node nearest to a point of the canvas, if one is within reach. */
function pick(at: Point): number | undefined {
  // Every draw starts a new grid, so it is for the zoom shown.
  const reach = PICK_RADIUS / scaleNow()
  grid ??= new Grid(placed.points, reach, wasDrawn)
  const id = grid.nearest(toDrawing(at), reach)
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
  // Without pan and zoom, the drawing is scaled about the middle of the canvas.
  gestures.keep(placed.points, width, height, { x: (width / 2) * (1 - fit), y: (height / 2) * (1 - fit), k: fit })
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
  hovered = built = info = topOf = lastTap = undefined
  motion = new Motion(buildLayouts(history.paths()))
  dropLabels(true)
  contributions = buildContributions(history)
  heatOf = buildHeat(history, contributions)
  dirHeatOf = buildDirHeat(history, contributions)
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
      const near = placed.points.filter((_, id) => id > 0 && id < (built?.directories ?? 0) && wasDrawn(id)).reduce((a, b) => (Math.hypot(b.x - cx, b.y - cy) < Math.hypot(a.x - cx, a.y - cy) ? b : a))
      const at = scene.root.toGlobal(near)
      const box = canvas.getBoundingClientRect()
      return { x: box.left + at.x, y: box.top + at.y }
    },
  })
}
if (__EXAMPLES__[0]) await showExample(__EXAMPLES__[0].name)
