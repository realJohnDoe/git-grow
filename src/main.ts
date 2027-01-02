import '@fontsource/ibm-plex-mono/400.css'
import '@fontsource/ibm-plex-mono/600.css'
import '@fontsource/ibm-plex-sans/400.css'
import '@fontsource/ibm-plex-sans/500.css'
import '@fontsource/ibm-plex-sans/600.css'
import './ui/theme.css'
import { flushSync, mount } from 'svelte'
import { Application, CanvasTextMetrics, Container, Graphics, Text, TextStyle, UPDATE_PRIORITY } from 'pixi.js'
import { Flight, frame, MARGIN } from './camera'
import { isDrawn, shows } from './detail'
import { Effects } from './effects'
import { mark, startFps, timed } from './fps.ts'
import { buildContributions, leads, type Author, type Contributions } from './contributions'
import { buildDirHeat, buildHeat, heatColor, NONE_COLOR, type DirHeatAt, type HeatAt, weigher } from './heat'
import { loadHistory, OtherVersionError, type History } from './history'
import { buildLayouts, type Box, type Layout } from './layout'
import { Motion, type Circle, type Circles } from './layout/motion.ts'
import { readLink, writeLink, type Link } from './link'
import { placeNames, type Name, type NameSize } from './names'
import { addRepos, FileError, isProjectFile, mergeHistories, movedPath, PROJECT_NAME, projectFile, readProjectFile, repoName, repoRow, SameNameError } from './project'
import { Gestures, MIN_ZOOM, nodeAt, targetAt, type Point, type Spot } from './select'
import { advance, buildTimeline, lastStretch, type Period, type Timeline } from './timeline'
import { Scene } from './scene'
import Controls from './ui/Controls.svelte'
import { screen } from './ui/screen.svelte.ts'
import { actions, shown, view } from './ui/state.svelte.ts'
import { colorFor, parentOf, rgb } from './ui/words.ts'
import { filling, out, step } from './zoom'

/** One of the user's own History Files. */
interface Repo {
  name: string
  file: string
  read: () => Promise<unknown>
  /** Its End Date, as `YYYY-MM-DD`. */
  end?: string
}
/**
 * One own History File, or several as a Project. It is only in memory, so that an address or a reload never has it.
 * A change to its repositories makes another one, which shares the Project's name.
 */
interface Own {
  repos: Repo[]
  project: { name: string }
}
/** What an entry of the browser's history shows: an own History File, or else the Example Repo of the link. */
interface Target {
  link: Link
  own?: Own
}
/** The entries with an own History File, by the key in the entry's state: their addresses say nothing of it. */
const ownEntries = new Map<number, Target>()

/** What the browser's current history entry shows. A link to an unknown repository opens the first one. */
function targetNow(): Target {
  const own = ownEntries.get((window.history.state as { own?: number } | null)?.own ?? NaN)
  if (own) return own
  const link = readLink(location.hash.slice(1))
  if (!link.repo) return { link: { ...link, repo: __EXAMPLES__[0]?.name } }
  return { link: __EXAMPLES__.some(({ name }) => name === link.repo) ? link : { repo: __EXAMPLES__[0]?.name } }
}

// Before the first paint, as Pixi takes a while to start.
view.loading = targetNow().link.repo
mount(Controls, { target: document.querySelector('#ui')! })
/** The top left of the colour key, which except in the wide layout is in the canvas's bottom right corner. */
let key: Point = { x: Infinity, y: Infinity }
/** The whole page: where not everything fits, it scrolls. */
const page = document.querySelector<HTMLElement>('#app')!
const stage = document.querySelector<HTMLElement>('#stage')!
const app = new Application()
await app.init({ resizeTo: stage, background: '#13171d', antialias: true, resolution: Math.min(window.devicePixelRatio, 2), autoDensity: true })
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
/** How much of the bottom of the canvas the sheet covers, and how much of it the camera keeps off. */
let cover = 0
let framed = 0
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
function nameStyles(fontSize: number, fontWeight: '500' | '600', fill: string) {
  const font = { fontSize, fontWeight, fontFamily: ['IBM Plex Sans', 'system-ui', 'sans-serif'] }
  return {
    ink: new TextStyle({ ...font, fill }),
    halo: new TextStyle({ ...font, fill: '#13171d', padding: 6, dropShadow: { color: '#13171d', alpha: 1, blur: 3, distance: 0 } }),
  }
}
const NAME_STYLES: Record<NameSize, ReturnType<typeof nameStyles>> = {
  large: nameStyles(17, '600', '#ffffff'),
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
/** Between a name and a button, in CSS px. */
const GAP = 4
/** The closest the whole tree and a selected Directory are shown, in CSS px per unit. */
const MAX_FIT = 1.5
const MAX_NEAR_FIT = 3
/** The closest a zoom by hand comes, in CSS px per unit: a File's circle is then 80 px wide. */
const MAX_SCALE = 8

let history: History | undefined
/** For each entry of the history, how many Commits there are up to it. */
let numbers: number[] = []
/** The Path of every File of the whole history. */
let filePaths = new Set<string>()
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
/** The Nodes as they can be tapped, worked out when first needed after a draw. */
let spots: Spot[] | undefined
/** The names as last drawn. */
let labelled: Name[] = []
/** The Path that was under the pointer as it went down, as the tree can change before it goes up. */
let pressed: string | undefined
let contributions: Contributions | undefined
let heatOf: ReturnType<typeof buildHeat> | undefined
let dirHeatOf: ReturnType<typeof buildDirHeat> | undefined
/** The drawing is scaled about the middle of the canvas by `fit`, which puts what the camera shows on it. */
let fit = 1
let flight = new Flight()
/** The Directory the camera shows, `''` for the whole tree; `aimed` is the same, but unset to fly there anew. */
let inside = ''
let aimed: string | undefined
/** CSS px per unit of the layout. */
const scaleNow = () => gestures.view.k * fit
/** Whether a circle is large enough on screen to be drawn. */
const isLarge = ({ r }: Circle) => isDrawn(shows(r, scaleNow()))
let hovered: string | undefined
let info: { key: string; text: string } | undefined
/** A draw is due: the ticker draws, so a Commit step never builds a frame Pixi won't render. */
let dirty = false

/** The most Files a Commit of the first load's playback can change and still have effects: more flash the whole tree. */
const INTRO_EFFECTS_MAX = 100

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
  view.commit = numbers[index] ?? 0
  timed('layout', () => {
    const files = filesAt(index)
    view.files = files.length
    motion.go(files, now)
  })
  if (forward && !(view.intro !== undefined && changesAt(index).length > INTRO_EFFECTS_MAX)) {
    timed('effects', () => effects.start(changesAt(index), motion, now, isLarge))
    shown.landed = { paths: effects.changed, at: now }
  } else effects.clear()
  dirty = true
}

/** How long the last answer took. */
let askMs = 0

const selected = () => ({ author: view.author?.email, path: view.path, period: view.period })

/** The text in the field of Where. */
let sought = ''
function find() {
  shown.found = sought && contributions ? contributions.find(sought, selected()) : undefined
}
actions.find = (text) => {
  sought = text
  find()
}

/** Answers who contributed, where and when for the selection; lists change on a selection, not on every frame. */
function ask() {
  if (!contributions || !heatOf || !dirHeatOf) return
  const start = performance.now()
  const selection = selected()
  shown.answer = contributions.query(selection)
  // At the end of the period, as the tree may not be there yet.
  shown.changed = view.path ? lastChange(view.path, view.timeline!.commitAt(view.period ? view.period.to - 1 : view.timeline!.end)) : undefined
  find()
  fileHeat = heatOf(selection)
  dirHeat = dirHeatOf(selection)
  askMs = performance.now() - start
  tinted = undefined
  dirty = true
}

/** Makes the zoom by hand part of the camera and flies from there to what is selected. */
function flyFromHere() {
  const camera = flight.camera
  if (camera) {
    const [x, y] = [app.screen.width / 2, app.screen.height / 2]
    const at = toDrawing({ x, y })
    flight.camera = { x: camera.x + at.x - x, y: camera.y + at.y - y, u: camera.u / gestures.view.k }
    gestures.reset()
  }
  aimed = undefined
  framed = cover
  // What was under the mouse has moved away: its next move says what is there now.
  hovered = undefined
  dirty = true
}

/** Moves what the camera shows into what the sheet leaves of the canvas. A tree moved by hand stays where it is. */
function uncover() {
  cover = view.covered
  if (view.moved) dirty = true
  else flyFromHere()
}

/** The own History File shown, if it is not an Example Repo. */
let own: Own | undefined
/** `own`, or what is being loaded to take its place: what a change to the repositories is made to. */
let wanted: Own | undefined
/** The link last written for what is shown, or `undefined` while the browser's current history entry is not for it. */
let written: string | undefined
/** What the browser's current history entry shows is still being loaded, over what was there before. */
let opening = true

const linkNow = (): Link => ({
  repo: view.repo,
  path: view.path,
  author: view.author && contributions!.linkName(view.author.email),
  until: view.time < view.timeline!.end ? view.time : undefined,
})

/** Writes what is shown to the browser's history, as a new entry or over the current one. */
function write(entry: 'new' | 'same') {
  if (!view.timeline || opening) return
  const link = linkNow()
  const text = writeLink(link)
  if (text === written) return
  const page = location.pathname + location.search
  let state: { own: number } | null = null
  if (own) {
    // Random, as an entry from before a reload can still have a key.
    state = { own: Math.random() }
    ownEntries.set(state.own, { link, own })
  }
  const url = own ? page : `${page}#${text}`
  if (entry === 'new' || written === undefined) window.history.pushState(state, '', url)
  else window.history.replaceState(state, '', url)
  written = text
}

/** Brings the current entry up to date before a new one, as the Timeline may have moved since. */
function settle() {
  if (written !== undefined) write('same')
}

/** How long the Timeline is still before its place is written: browsers limit how often that may be done. */
const REST_MS = 500
let resting: ReturnType<typeof setTimeout> | undefined
function writeAtRest() {
  clearTimeout(resting)
  resting = setTimeout(() => !view.playing && write('same'), REST_MS)
}

/** Whether a Path is that of a File: at the Commit shown, or if nothing is there, at any. */
function isFile(path: string) {
  const { directories, find } = motion.layout
  const id = find(path)
  return id < 0 ? filePaths.has(path) : id >= directories
}

/** A File has nothing under it, so selecting one opens Who. Without it, the tab is again the one people came from. */
function setPath(path: string) {
  if (path === view.path) return
  view.path = path
  view.file = isFile(path)
  if (view.file && view.tab === 'where') {
    view.tab = 'who'
    view.sent = true
  } else if (!view.file && view.sent) {
    view.tab = 'where'
    view.sent = false
  }
}

function choose(author: Author | undefined, path: string) {
  settle()
  if (path !== view.path) flyFromHere()
  view.author = author
  setPath(path)
  ask()
  write('new')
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
  const paused = view.playing
  if (!paused && end === view.time) return
  view.playing = false
  // The tree follows at once, so that a drag is smooth; the ticker asks for the rest.
  seek(end)
  behind = true
  dirty = true
  // Whoever hears the headline at the pause hears the one for where the tree now is.
  if (paused) follow()
  writeAtRest()
}
actions.catchUp = () => {
  if (behind) follow()
}
actions.showTree = () => {
  if (view.path) choose(view.author, '')
  else flyFromHere()
}
actions.goBack = flyFromHere
actions.reset = () => {
  flyFromHere()
  // One entry for both, and before the Timeline moves, so that Back also undoes that.
  choose(undefined, '')
  if (view.timeline) actions.moveEnd(view.timeline.end)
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

/** Plays the last stretch of the Timeline, up to all time. */
function startIntro(timeline: Timeline) {
  const stretch = lastStretch(timeline)
  if (!stretch) return
  view.period = until(timeline, stretch.from)
  ask()
  seek(stretch.from, -Infinity)
  view.intro = stretch.speed
  waited = 0
  view.playing = true
}

/** Stops the first load's playback at all time. */
function endIntro() {
  if (view.intro === undefined) return
  view.intro = undefined
  view.playing = false
  view.period = undefined
  seek(view.timeline!.end, -Infinity)
  // The lists catch up in the next frame: a list keeps its order under a pointer only once it has heard of it.
  behind = true
}

/** A tap, key, drag or scroll has been seen. */
let touched = false
/** Any input ends the first load's playback, before what the input is for happens. */
function onInput(e: Event) {
  touched = true
  // The play button, which says Pause meanwhile, ends it in `toggle`, so that it doesn't then play.
  const pressesPlay = e.target instanceof Element && e.target.closest('.play') && (!(e instanceof KeyboardEvent) || e.key === 'Enter' || e.key === ' ')
  if (!pressesPlay) endIntro()
}
// A screen reader can click without a pointer.
for (const type of ['pointerdown', 'keydown', 'wheel', 'click']) window.addEventListener(type, onInput, { capture: true, passive: true })

actions.toggle = () => {
  const timeline = view.timeline
  if (!timeline) return
  if (view.intro !== undefined) return endIntro()
  if (view.playing) {
    view.playing = false
    follow()
    writeAtRest()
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
  seek(calm ? view.time + step : advance(timeline, view.time, ms, view.intro))
  const done = view.time >= timeline.end
  // A large history takes long to answer, so it is asked less often.
  if (!done && !calm && waited < Math.max(ANSWER_MS, 5 * askMs)) return
  waited = 0
  follow()
  if (!done) return
  view.playing = false
  view.intro = undefined
  writeAtRest()
}

// Only what is selected is counted, so with a selection every lit Node is part of it.
const colorOf = (heat: number | undefined) => (heat === undefined ? NONE_COLOR : heatColor(rgb(colorFor(view.author !== undefined || view.path !== '')), heat))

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

const wholeTree = (now: number, width: number, height: number) => frame({ x: 0, y: 0, r: motion.box(now).x1 }, width, height, framed, MAX_FIT)

/** The Camera that shows the selected Directory, or the one of the selected File; else, also while it does not exist, the whole tree. */
function look({ xy, radii }: Circles, now: number, width: number, height: number) {
  const layout = built!
  const id = view.path ? layout.find(isFile(view.path) ? parentOf(view.path) : view.path) : -1
  inside = id > 0 ? layout.paths[id]! : ''
  if (inside !== aimed && !reducedMotion.matches) flight.go(now)
  aimed = inside
  if (id > 0) return flight.at(frame({ x: xy[2 * id]!, y: xy[2 * id + 1]!, r: radii[id]! }, width, height, framed + height - Math.min(height, panelTop), MAX_NEAR_FIT), now)
  return flight.at(wholeTree(now, width, height), now)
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
  // The panel is over the bottom of the canvas, so it must be up to date for the camera to keep off it.
  showPanel()
  const camera = look(at, now, width, height)
  fit = 1 / camera.u
  gestures.maxZoom = MAX_SCALE / fit
  // However far in the camera is, a zoom by hand gets back out to the whole tree and beyond.
  gestures.minZoom = MIN_ZOOM * Math.min(1, 1 / (fit * wholeTree(now, width, height).u))
  // Where the Root goes for what the camera shows to be in the middle of the canvas.
  const root = { x: cx - camera.x, y: cy - camera.y }
  const k = gestures.view.k
  scene.root.position.set(gestures.view.x + k * (1 - fit) * cx, gestures.view.y + k * (1 - fit) * cy)
  const scale = scaleNow()
  scene.root.scale.set(scale)
  // One finger scrolls the page at the normal zoom and pans the tree once zoomed in. Read when a finger goes down.
  app.canvas.style.touchAction = k > 1 || inside ? 'none' : 'pan-y'
  view.moved = k !== 1 || gestures.view.x !== 0 || gestures.view.y !== 0
  // In the wide layout Where has a row that leads up from a File; elsewhere this is the only way up.
  const from = screen.wide ? inside : view.path
  view.up = from && out(built!, from)
  // So that the buttons are there for the names to keep off.
  flushSync()
  scene.place(at, root.x, root.y, scale, effects.live(now), now)
  placed = { paths: built!.paths, points: scene.nodes, circles: at }
  spots = undefined
  drawSelection(scale)
  drawNames(width, height, originNow(), scale)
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
  const taken: Box[] = [{ x0: key.x, y0: key.y - cover, x1: Infinity, y1: Infinity }]
  for (const b of stage.querySelectorAll<HTMLElement>('.whole'))
    taken.push({ x0: b.offsetLeft - GAP, y0: 0, x1: b.offsetLeft + b.offsetWidth + GAP, y1: b.offsetTop + b.offsetHeight + GAP })
  // The panel of a selection stays, but one for the Node under the mouse must not push names about.
  const bottom = (screen.wide && view.path ? Math.min(height, panelTop) : height) - cover
  for (const label of labels.values()) label.visible = false
  labelled = placeNames(built!, placed.circles, origin, scale, { width, height, bottom, taken }, measureName)
  for (const { path, text, size, box } of labelled) {
    const id = `${size} ${path}`
    let label = labels.get(id)
    if (!label) labels.set(id, (label = newLabel(text, size)))
    label.visible = true
    label.position.set((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2)
  }
  if (labels.size > MAX_LABELS) dropLabels(false)
}

/** The last answer of `byWhom`, kept while only the Commit shown changes, as playing does often. */
let saidBy: { key: string; text: string } | undefined

/**
 * When the selected Author last changed a Path, or that they never did. Without one, the name of who has the
 * largest share of its Heat, a bot only if no person worked there. Both at the end of the selected period.
 */
function byWhom(path: string): string {
  const { author, period } = view
  const key = `${author?.email}:${period?.from}:${period?.to}:${path}`
  if (saidBy?.key === key) return saidBy.text
  const weight = weigher(history!)
  const end = period ? period.to - 1 : view.timeline!.end
  const shares = new Map<string, { author: Author; heat: number }>()
  let top: { author: Author; heat: number } | undefined
  let last: Date | undefined
  let previous: unknown
  contributions?.work({ author: author?.email, path, period }, (c) => {
    // Visited once per File, and also after the end.
    const time = c.date.getTime()
    if (c === previous || time > end) return
    previous = c
    // Oldest first.
    last = c.date
    const who = shares.get(c.email) ?? { author: contributions!.author(c.email), heat: 0 }
    shares.set(c.email, who)
    who.heat += weight(time)
    if (!top || leads(who, top)) top = who
  })
  let text = top ? `lately ${top.author.name}` : ''
  if (author) text = `${author.name} ${last ? `last changed it ${day(last)}` : period ? 'had not changed it yet' : 'never changed it'}`
  saidBy = { key, text }
  return text
}

const day = (date: Date) => date.toISOString().slice(0, 10)

/** The Commit Date of the last Change up to the Commit `index` to what is at a Path or anything under it. */
function lastChange(path: string, index: number): string | undefined {
  const { filesAt, changesAt, commits } = history!
  const file = filesAt(index).find((f) => f.path === path)
  for (let i = index; i >= 0; i--) {
    // A repository leaving the Project is not a Change to it.
    if (commits[i]!.left) continue
    const hit = changesAt(i).some((c) => (file ? c.file === file.id : !path || c.path === path || c.path.startsWith(`${path}/`)))
    if (hit) return day(commits[i]!.date)
  }
}

/** A Node's Path and, if it is there at the time shown, when it was last changed and by whom. */
function describe(path: string): string {
  const head = `${path || '(root)'}\n${isFile(path) ? 'File' : 'Directory'}`
  if (motion.layout.find(path) < 0) return `${head} · Not here on ${day(new Date(view.time))}.`
  // With an Author selected, the last Change by anyone would read as theirs.
  const last = view.author ? undefined : lastChange(path, view.index)
  const by = byWhom(path)
  return `${head}${last ? ` · last changed ${last}` : ''}${by ? ` · ${by}` : ''}`
}

/** On a phone, on its side too, the lines under the headline say what is selected; what is under a mouse is said wherever there is room. */
function showPanel() {
  const path = screen.phone ? undefined : (hovered ?? ((screen.wide && view.path) || undefined))
  if (path === undefined) {
    panel.hidden = true
    return
  }
  const key = `${view.author?.email}:${view.index}:${view.period?.from}:${view.period?.to}:${path}`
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

/** Where the Root is on the canvas. */
function originNow(): Point {
  const k = gestures.view.k
  const [cx, cy] = [app.screen.width / 2, app.screen.height / 2]
  const camera = flight.camera!
  return { x: gestures.view.x + k * (cx - camera.x * fit), y: gestures.view.y + k * (cy - camera.y * fit) }
}

/** The drawn Nodes, but for the Root, as they can be tapped. */
function spotsNow(): Spot[] {
  if (spots) return spots
  const { directories, largest } = built!
  const scale = scaleNow()
  const { x: ox, y: oy } = scene.root.position
  spots = []
  for (let i = 1; i < placed.paths.length; i++) {
    if (!wasDrawn(i)) continue
    const node = scene.nodes[i]!
    const r = placed.circles.radii[i]! * scale
    const at = { path: placed.paths[i]!, x: ox + node.x * scale, y: oy + node.y * scale }
    if (i >= directories) spots.push({ ...at, disc: (node.scaleX / 2) * scale })
    else spots.push({ ...at, circle: r, disc: isDrawn(shows(largest[i]!, scale)) ? undefined : r })
  }
  return spots
}

function tapAt() {
  const layout = built!
  const path = pressed
  let here = inside
  // After a zoom by hand, the levels count from where that led.
  if (view.moved) {
    const [width, height] = [app.screen.width, app.screen.height]
    const full = Math.min(width, Math.min(height, panelTop) - framed) - 2 * MARGIN - 1
    here = filling(layout, { origin: originNow(), scale: scaleNow(), width, height, full }, inside, gestures.view.k < 1)
  }
  if (path === undefined && !here) return
  const to = step(layout, here, path)
  // Back to what is selected, after moving away by hand.
  if (to === view.path) flyFromHere()
  else choose(view.author, to)
}

/** Stops a pan or zoom from leaving the canvas empty. */
function keepInView() {
  const [width, height] = [app.screen.width, app.screen.height]
  // Without pan and zoom, the drawing is scaled about the middle of the canvas.
  gestures.keep(placed.points, width, height - cover, { x: (width / 2) * (1 - fit), y: (height / 2) * (1 - fit), k: fit })
}

const canvas = app.canvas
const where = (e: MouseEvent): Point => {
  const box = canvas.getBoundingClientRect()
  return { x: e.clientX - box.left, y: e.clientY - box.top }
}
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId)
  pressed = built && targetAt(where(e), labelled, spotsNow())
  gestures.down(e.pointerId, where(e))
})
canvas.addEventListener('pointermove', (e) => {
  if (gestures.move(e.pointerId, where(e))) {
    keepInView()
    draw()
  } else if (e.pointerType === 'mouse' && e.buttons === 0) {
    const over = nodeAt(where(e), spotsNow())
    if (over !== hovered) {
      hovered = over
      draw()
    }
  }
})
canvas.addEventListener('pointerup', (e) => {
  if (gestures.up(e.pointerId)) tapAt()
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

/** Selects what a link says, leaving out what is not in the repository. Returns the end of its Period, where the tree is to be shown. */
function select({ path = '', author, until: end = Infinity }: Link): number {
  const timeline = view.timeline!
  const known = filePaths.has(path) || [...filePaths].some((file) => file.startsWith(path + '/'))
  view.author = author === undefined ? undefined : contributions!.linked(author)
  setPath(known ? path : '')
  const time = end >= timeline.start && end < timeline.end ? end : timeline.end
  view.period = until(timeline, time)
  view.playing = false
  view.intro = undefined
  behind = false
  ask()
  return time
}

/**
 * Loads what the names are drawn in, before their widths are measured and kept. Each script has its own font file,
 * so it goes by the text. Without them the names are in the fallback font.
 */
async function loadFonts(paths: Set<string>) {
  const text = [...new Set([...paths].join(''))].join('')
  await Promise.all([500, 600].map((weight) => document.fonts.load(`${weight} 12px "IBM Plex Sans"`, text))).catch(console.warn)
}

function show(next: History, link: Link) {
  history = next
  framed = cover
  built = info = saidBy = aimed = undefined
  flight = new Flight()
  filePaths = history.paths()
  motion = new Motion(buildLayouts(filePaths))
  dropLabels(true)
  contributions = buildContributions(history)
  heatOf = buildHeat(history, contributions)
  dirHeatOf = buildDirHeat(history, contributions)
  shown.opened++
  gestures.reset()
  view.timeline = buildTimeline(history.commits.map((c) => c.date.getTime()))
  const time = select(link)
  mark('parse-done')
  view.total = history.commits.length
  let commits = 0
  numbers = history.commits.map((c) => (c.left ? commits : ++commits))
  view.commits = commits
  view.index = -2 // so the first seek always lays out
  seek(time, -Infinity)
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
  if (view.covered !== cover) uncover()
  const moving = motion.moving(performance.now()) || effects.live(performance.now()).length > 0 || flight.flying
  if (dirty || moving) {
    draw()
    // Stay due while moving, so the first tick after the tween draws its end state.
    dirty = moving
  }
})
app.renderer.on('resize', draw)
const urls = import.meta.glob<string>('../examples/*.{history,project}.json', { query: '?url', import: 'default', eager: true })
const OWN = ''
view.repos = __EXAMPLES__

/** Counts the choices: only the latest one counts, so one that answers late is ignored. */
let latest = 0

/**
 * Reads and shows a repository, or says that it could not. The old view stays whole until it has loaded.
 * `opened` is the name of the Project file that is being opened.
 */
async function load(target: Target, entry: 'new' | 'same', opened?: string) {
  const choice = ++latest
  const { link } = target
  const repo = target.own ? OWN : link.repo!
  const files = target.own?.repos
  const ownName = files && (files.length > 1 ? target.own!.project.name : files[0]!.name)
  const name = ownName ?? repo
  wanted = target.own
  // What the current entry shows is given up for a new one.
  if (entry === 'new') opening = false
  view.loading = repo || undefined
  try {
    const { json, rows, title } = target.own ? await readOwn(target.own) : await readExample(repo)
    if (choice !== latest) return
    const next = loadHistory(json)
    await loadFonts(next.paths())
    if (choice !== latest) return
    if (entry === 'new') settle()
    show(next, link)
    written = undefined
    own = target.own
    view.own = rows
    view.repo = repo
    // It can have been renamed while loading.
    view.repoName = files && files.length > 1 ? target.own!.project.name : (title ?? name)
    view.error = undefined
    opening = false
    if (entry === 'new') write('new')
    else written = writeLink(linkNow())
  } catch (e) {
    if (choice !== latest) return
    console.error(e)
    // One of several files is named itself.
    const [bad, cause] = e instanceof FileError ? [e.file, e.cause] : [name, e]
    const otherVersion = cause instanceof OtherVersionError
    view.error = opened
      ? { name: opened, own: true, otherVersion, project: 'bad' }
      : e instanceof SameNameError
        ? { name: e.message, own: true, otherVersion: false, twice: true }
        : { name: bad, own: repo === OWN, otherVersion }
    opening = false
    wanted = own
  }
  view.loading = undefined
}

async function readOwn({ repos }: Own) {
  const files = await Promise.all(
    repos.map(async ({ file, read, end }) => ({
      name: file,
      end,
      json: await read().catch((e: unknown) => {
        throw new FileError(file, e)
      }),
    })),
  )
  const json = mergeHistories(files)
  return { json, rows: files.map((f) => repoRow(f.name, f.json, f.end)).sort((a, b) => (a.name < b.name ? -1 : 1)), title: undefined }
}

/** Shows these repositories in place of those shown, keeping what is selected and where the Timeline is. */
function change(repos: Repo[]) {
  const names = (list: Repo[]) => list.map((repo) => repo.name)
  const link: Link = {}
  // While something else is loading, what is selected is still of what is shown.
  if (own && view.timeline) {
    link.path = movedPath(view.path, names(own.repos), names(repos))
    link.author = view.author?.email
    if (view.period) link.until = view.time
  }
  void load({ link, own: { repos, project: wanted!.project } }, 'new')
}

/** One of the chosen files, and what is in it, unless it could not be read. */
async function readChosen(file: File) {
  // A copy, as Back can ask for it again after the file has been made anew.
  let copy: Blob | undefined
  const parse = async (): Promise<unknown> => JSON.parse(await (copy ??= new Blob([await file.arrayBuffer()])).text())
  const json = await parse().catch(() => undefined)
  // The first read takes what is parsed already.
  let parsed = json
  const read = async () => {
    const next = parsed ?? (await parse())
    parsed = undefined
    return next
  }
  return { json, repo: { name: repoName(file.name), file: file.name, read } satisfies Repo }
}

/** Opens a Project file, or History Files, which are added to the user's own files that are shown. */
async function openFiles(files: File[]) {
  const chosen = await Promise.all(files.map(readChosen))
  const project = chosen.find(({ json }) => isProjectFile(json))
  if (!project) {
    const added = chosen.map(({ repo }) => repo)
    if (wanted) change(addRepos(wanted.repos, added))
    else void load({ link: {}, own: { repos: added, project: { name: PROJECT_NAME } } }, 'new')
    return
  }
  const { file } = project.repo
  if (chosen.length > 1) {
    view.error = { name: file, own: true, otherVersion: false, project: 'alone' }
    return
  }
  try {
    const { name, repos } = readProjectFile(project.json)
    const own: Own = {
      project: { name },
      repos: repos.map(({ name, end, history }) => ({ name, end, file: `${name}.history.json`, read: async () => history })),
    }
    void load({ link: {}, own }, 'new', file)
  } catch (e) {
    console.error(e)
    view.error = { name: file, own: true, otherVersion: e instanceof OtherVersionError, project: 'bad' }
  }
}

/** The files chosen so far, opened in the order they were chosen in, however long each takes to read. */
let choosing = Promise.resolve()
function showFiles(chosen: Iterable<File> = []) {
  // Copied at once, as the list of a drop or of the picker does not last.
  const files = Array.from(chosen)
  if (files.length) choosing = choosing.then(() => openFiles(files)).catch(console.error)
}

actions.saveProject = async () => {
  const { repos, project } = own!
  const saved = await Promise.all(repos.map(async ({ name, end, read }) => ({ name, end, history: await read() })))
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(projectFile(project.name, saved))], { type: 'application/json' }))
  link.download = `${project.name}.project.json`
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href))
}

actions.removeRepo = (name) => change(wanted!.repos.filter((repo) => repo.name !== name))
actions.setEnd = (name, end) => change(wanted!.repos.map((repo) => (repo.name === name ? { ...repo, end } : repo)))
actions.renameProject = (name) => {
  own!.project.name = view.repoName = name.trim() || PROJECT_NAME
  info = undefined
  dirty = true
}

/** An Example Repo's History File, or an Example Project's repositories merged, with its name as `title`. */
async function readExample(name: string) {
  mark('fetch-start')
  const res = await fetch(urls[`../examples/${name}.history.json`] ?? urls[`../examples/${name}.project.json`] ?? '')
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const json: unknown = await res.json()
  mark('fetch-done')
  if (!isProjectFile(json)) return { json, rows: undefined, title: undefined }
  const { name: title, repos } = readProjectFile(json)
  return { json: mergeHistories(repos.map(({ name, end, history }) => ({ name, end, json: history }))), rows: undefined, title }
}

/** Gives up what is loading. */
function stay() {
  latest++
  wanted = own
  view.loading = undefined
  opening = false
}

/** Shows what the browser's current history entry says. */
async function open() {
  const target = targetNow()
  clearTimeout(resting)
  written = undefined
  if (!view.timeline || target.own !== own || (!own && target.link.repo !== view.repo)) {
    opening = true
    return load(target, 'same')
  }
  stay()
  view.error = undefined
  if ((target.link.path ?? '') !== view.path) flyFromHere()
  seek(select(target.link))
  written = writeLink(linkNow())
}

actions.openRepo = (name) => {
  if (name === view.repo) {
    // Back to what is shown, which the current entry may not be for.
    stay()
    write('new')
  } else if (written === undefined && targetNow().link.repo === name) void open()
  else void load({ link: { repo: name } }, 'new')
}
// Back and Forward, and a link pasted over the address.
window.addEventListener('popstate', () => void open())
actions.chooseFile = () => {
  // So that choosing the same file again, after making it anew, reads it again.
  picker.value = ''
  picker.click()
}
picker.addEventListener('change', () => showFiles(picker.files ?? []))
// Dropped files are read in the browser and never uploaded.
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => {
  e.preventDefault()
  showFiles(e.dataTransfer?.files)
})

startFps()
// For scripts/measure.ts: jump to a Commit by index.
const probe = (window as unknown as { __gitGrow?: object }).__gitGrow
if (probe) {
  Object.assign(probe, {
    goTo: (index: number) => view.timeline && seek(view.timeline.start + view.timeline.fractionOf(index) * (view.timeline.end - view.timeline.start)),
    total: () => view.total,
    index: () => view.index,
    moving: () => motion.moving(performance.now()) || flight.flying,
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
if (__EXAMPLES__[0]) {
  await open()
  // Once, and only where nobody has chosen anything: not by a link, not while it loaded, and not against Reduce Motion.
  // Never for scripts/measure.ts, which measures the finished tree.
  if (view.timeline && !probe && !touched && !reducedMotion.matches && !view.author && !view.path && !view.period) startIntro(view.timeline)
}
