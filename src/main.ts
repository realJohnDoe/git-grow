import { mount } from 'svelte'
// PROTOTYPE: so that it also runs on a page whose policy forbids eval.
import 'pixi.js/unsafe-eval'
import { Application, Container, Graphics, Text, TextStyle, UPDATE_PRIORITY } from 'pixi.js'
import { authorColors } from './colors'
import { Effects } from './effects'
import { mark, startFps, timed } from './fps.ts'
import { buildContributions, type Author, type Contributions } from './contributions'
import { buildHeat, heatColor, NONE_COLOR, type HeatAt, weigher } from './heat'
import { loadHistory, type History, type HistoryChange } from './history'
import { buildLayouts, type Box, type Layout } from './layout'
import { Motion, TWEEN_MS } from './layout/motion.ts'
import { buildDirHeat, type DirHeatAt } from './prototype/dirheat.ts'
import { mapLayout, ramp, roomOf, withRoom } from './prototype/map.ts'
import { proto, protoActions } from './prototype/state.svelte.ts'
import Switcher from './prototype/Switcher.svelte'
import { Gestures, PICK_RADIUS, type Point } from './select'
import { advance, buildTimeline, type Period, type Timeline } from './timeline'
import { Scene } from './scene'
import Controls from './ui/Controls.svelte'
import { actions, shown, view } from './ui/state.svelte.ts'
import { parentOf, personColor, rgb } from './ui/words.ts'

// Before the first paint, as Pixi takes a while to start.
view.loading = __EXAMPLES__[0]?.name
mount(Controls, { target: document.querySelector('#ui')! })
mount(Switcher, { target: document.body })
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
const scene = new Scene(app.renderer)
const ring = new Graphics()
scene.root.addChild(ring)
/** PROTOTYPE: the circles of the Directories, under everything. */
const land = new Graphics()
scene.root.addChildAt(land, 0)
app.stage.addChild(scene.root)
/** The names of the top-level Directories around the tree, in screen space. */
const names = new Container()
app.stage.addChild(names)
/** Kept free around the outermost Nodes' centres, in the drawing's units. */
const PAD = 8
const MAX_FIT = 1.5

// PROTOTYPE (#118): the camera, the names and the circles.
/** How long the way to another place takes. */
const FLY_MS = 900
const MAX_NEAR_FIT = 3
/** The height of the details panel, which is one line, and is kept clear of the tree. */
const PANEL = 38
/** Around what the camera shows, in CSS px. */
const MARGIN = 10
const MIN_TAP = 44
/** What is shown: the point of the tree in the middle of the canvas, and tree units per CSS px. */
interface Camera { x: number; y: number; u: number }
let camera: Camera | undefined
let cameraFrom: Camera | undefined
let cameraStart = 0
let cameraMs = 1
let aim: { box: Box; near: boolean; path: string; layout: Layout } | undefined
let tappable: { path: string; box: Box }[] = []
let everyPath = new Set<string>()
let dirHeatOf: ((author: string | undefined) => DirHeatAt) | undefined

/** The Directory the camera goes to: the selected one, or the one the selected File is in. */
const focusPath = () => (everyPath.has(view.path) ? parentOf(view.path) : view.path)
const scaleNow = () => gestures.view.k * fit
/** Whether what is in a Directory shows. */
const isOpen = (id: number) => ramp(roomOf(built)!.child[id]! * scaleNow() * proto.detail) > 0.4

/** Makes the zoom done by hand part of the camera, so that it leaves from what is on screen. */
function takeOver() {
  if (!camera) return
  const [cx, cy] = [app.screen.width / 2, app.screen.height / 2]
  const at = toDrawing({ x: cx, y: cy })
  camera = { x: camera.x + at.x - cx, y: camera.y + at.y - cy, u: camera.u / gestures.view.k }
  gestures.reset()
}

let laidOut = proto.variant
protoActions.changed = () => {
  if (history && laidOut !== proto.variant) {
    laidOut = proto.variant
    effects.clear()
    gestures.reset()
    motion.go(history.filesAt(view.index), -Infinity)
    camera = aim = undefined
  }
  dirty = true
}

/** The Box around a Directory and everything under it. */
function boxOf(layout: Layout, id: number): Box {
  const { xy, parents, paths } = layout
  const map = roomOf(layout)!
  if (map.kind !== 'rings') {
    const [x, y, r] = [xy[2 * id]! + map.offset[2 * id]!, xy[2 * id + 1]! + map.offset[2 * id + 1]!, map.room[id]! / 2]
    return { x0: x - r, y0: y - r, x1: x + r, y1: y + r }
  }
  const inside = new Uint8Array(paths.length)
  const box = { x0: xy[2 * id]!, x1: xy[2 * id]!, y0: xy[2 * id + 1]!, y1: xy[2 * id + 1]! }
  inside[id] = 1
  for (let i = id + 1; i < paths.length; i++) {
    if (!inside[parents[i]!]) continue
    inside[i] = 1
    box.x0 = Math.min(box.x0, xy[2 * i]!)
    box.x1 = Math.max(box.x1, xy[2 * i]!)
    box.y0 = Math.min(box.y0, xy[2 * i + 1]!)
    box.y1 = Math.max(box.y1, xy[2 * i + 1]!)
  }
  return box
}

/** Flies the camera to what is selected, and says where it is. */
function look(now: number, width: number, height: number): Camera {
  const layout = built!
  const path = focusPath()
  if (aim?.layout !== layout || aim.path !== path) {
    const id = path ? layout.find(path) : 0
    const near = id > 0
    const turned = !aim || aim.path !== path || aim.near !== near
    aim = { box: near ? boxOf(layout, id) : layout.box, near, path, layout }
    cameraFrom = reducedMotion.matches || (!turned && !motion.moving(now)) ? undefined : camera
    cameraStart = now
    cameraMs = turned ? FLY_MS : TWEEN_MS
  }
  const { box, near } = aim
  const [w, h] = [box.x1 - box.x0 + 2 * PAD, box.y1 - box.y0 + 2 * PAD]
  const low = near ? PANEL : 0
  const scale = Math.min(near ? MAX_NEAR_FIT : MAX_FIT, Math.min((width - 2 * MARGIN) / w, (height - low - 2 * MARGIN) / h))
  const to = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 + low / 2 / scale, u: 1 / scale }
  const t = Math.min(1, (now - cameraStart) / cameraMs)
  if (!cameraFrom || t >= 1) {
    cameraFrom = undefined
    return (camera = to)
  }
  const e = cameraMs === FLY_MS ? t * t * (3 - 2 * t) : t * (2 - t)
  // The zoom changes by the same factor all the time, and what it goes to or comes from moves in a straight line.
  const from = cameraFrom
  const u = from.u * (to.u / from.u) ** e
  const s = Math.abs(to.u / from.u - 1) > 0.05 ? (u - from.u) / (to.u - from.u) : e
  return (camera = { x: from.x + (to.x - from.x) * s, y: from.y + (to.y - from.y) * s, u })
}

/** The smallest open Directory whose circle is at a point of the canvas. */
function circleAt(at: Point): string | undefined {
  const map = roomOf(built)!
  if (map.kind === 'rings') return undefined
  const p = toDrawing(at)
  let best: number | undefined
  for (let i = 1; i < map.directories; i++) {
    const node = scene.nodes[i]!
    if (!(scene.shows[i]! > 0.4) || Math.hypot(node.x + map.offset[2 * i]! - p.x, node.y + map.offset[2 * i + 1]! - p.y) > map.room[i]! / 2) continue
    if (best === undefined || map.room[i]! < map.room[best]!) best = i
  }
  return best === undefined ? undefined : map.paths[best]
}

/** Draws the circles of the open Directories that are on the canvas. */
function drawLand(width: number, height: number) {
  land.clear()
  const map = roomOf(built)!
  view.inside = ''
  const scale = scaleNow()
  let shows = 0
  for (const s of scene.shows) if (s > 0.4) shows++
  proto.facts = `${shows.toLocaleString('en-US')} of ${map.paths.length.toLocaleString('en-US')} Nodes are large enough to show.`
  if (map.kind === 'rings') return
  const { x: ox, y: oy } = scene.root.position
  for (let i = 0; i < map.directories; i++) {
    const r = map.room[i]! / 2
    const open = ramp(map.child[i]! * scale * proto.detail) * scene.shows[i]!
    if (!open && !(map.kind === 'circles' && r * scale > 5 && scene.shows[i]! > 0.4)) continue
    const node = scene.nodes[i]!
    const [x, y] = [node.x + map.offset[2 * i]!, node.y + map.offset[2 * i + 1]!]
    const [sx, sy] = [ox + x * scale, oy + y * scale]
    if (sx + r * scale < 0 || sy + r * scale < 0 || sx - r * scale > width || sy - r * scale > height) continue
    // The view is in the last one that it does not reach out of.
    if (i && r * scale > Math.min(width, height) / 2 && Math.hypot(sx - width / 2, sy - height / 2) < r * scale) view.inside = map.paths[i]!
    if (map.kind === 'tree' && !proto.outlines) continue
    if (map.kind === 'circles') land.circle(x, y, r).fill({ color: 0x8fa9c2, alpha: 0.05 * open })
    land.circle(x, y, r).stroke({ width: 1 / scale, color: 0x8fa9c2, alpha: map.kind === 'tree' ? 0.16 * open : 0.4 })
  }
}

const style = (fontSize: number, fontWeight: '500' | '600' | '700', fill: string) => new TextStyle({ fontSize, fontWeight, fill, fontFamily: getComputedStyle(document.body).fontFamily, padding: 6, dropShadow: { color: '#0c0f13', alpha: 0.9, blur: 4, distance: 0, angle: 0 } })
/** The names of large, medium and small places, and of Files. */
const PLACES = [style(17, '700', '#ffffff'), style(14, '600', '#dbe4ec'), style(12, '600', '#e3eaf0')] as const
const FILE_STYLE = style(12, '500', '#cfd9e2')
/** The width of each name in each style, as measuring it draws it. */
const widths = new Map<string, number>()

/** Writes names as a map does: the larger a place is on the screen, the larger its name, until it is so large that you are in it. */
function drawNames(width: number, height: number) {
  const map = roomOf(built)!
  const scale = scaleNow()
  const { x: ox, y: oy } = scene.root.position
  const side = Math.min(width, height)
  const wanted: { i: number; px: number; x: number; y: number; r: number }[] = []
  for (let i = 1; i < map.paths.length; i++) {
    const px = map.room[i]! * scale
    const file = i >= map.directories
    if (!(scene.shows[i]! > 0.4) || px < (file ? 34 : 24)) continue
    const node = scene.nodes[i]!
    const [x, y] = [ox + node.x * scale, oy + node.y * scale]
    if (x < 0 || y < 0 || x > width || y > height) continue
    if (!file && map.kind !== 'rings' && px > 2.2 * side) continue
    wanted.push({ i, px: file ? 0 : px, x, y, r: scene.radius(i) * scale })
  }
  // In the rings, what is on an inner ring is larger.
  wanted.sort((a, b) => b.px - a.px || a.i - b.i)
  tappable = []
  const taken: Box[] = [...stage.querySelectorAll<HTMLElement>('.whole')].map((b) => ({ x0: b.offsetLeft, y0: b.offsetTop, x1: b.offsetLeft + b.offsetWidth, y1: b.offsetTop + b.offsetHeight }))
  if (key.x < width) taken.push({ x0: key.x, y0: key.y, x1: width, y1: height })
  const bottom = height - (panel.hidden ? 0 : panel.offsetHeight + 4)
  // Names keep off the Nodes, but for the small ones; in Circles they may cover what is in the circle.
  const dots: { i: number; x: number; y: number; r: number }[] = []
  for (let i = 0; map.kind !== 'circles' && i < map.paths.length; i++) {
    const r = scene.radius(i) * scale
    if (r < 2.5 || !(scene.shows[i]! > 0.4)) continue
    const [x, y] = [ox + scene.nodes[i]!.x * scale, oy + scene.nodes[i]!.y * scale]
    if (x > 0 && y > 0 && x < width && y < height) dots.push({ i, x, y, r: r - 1 })
  }
  let used = 0
  for (const { i, px, x, y, r } of wanted) {
    if (used >= 60) break
    const path = map.paths[i]!
    const file = i >= map.directories
    const size = px > 0.45 * side ? 0 : px > 0.2 * side ? 1 : 2
    const label = (names.children[used] as Text | undefined) ?? names.addChild(new Text({ text: '' }))
    label.text = path.slice(path.lastIndexOf('/') + 1)
    label.style = file ? FILE_STYLE : PLACES[size]
    const id = `${size}${file}${label.text}`
    const w = widths.get(id) ?? label.width
    widths.set(id, w)
    const h = file ? 15 : [22, 19, 17][size]!
    // A File only has a name when it fits its place, or neighbours would share it.
    if (file && w > 2.6 * map.room[i]! * scale) continue
    const top = map.kind === 'circles' && !file && isOpen(i) ? y - (map.room[i]! / 2) * scale + h / 2 + 2 : undefined
    // An open circle is named at its top edge or, when that is out of view, not at all: you are in it.
    const options = top !== undefined ? [top] : map.kind === 'circles' && !file ? [y] : [y - r - h / 2 - 1, y + r + h / 2 + 1, y, y]
    // A large place is named in any case, over small Nodes if need be.
    if (size < 2 && options.length === 4) options.push(options[0]!, options[1]!)
    for (const [n, at] of options.entries()) {
      // Above, below, right or left.
      const mid = n === 2 ? x + r + w / 2 + 3 : n === 3 ? x - r - w / 2 - 3 : x
      const x0 = Math.max(3, Math.min(width - w - 3, mid - w / 2))
      const y0 = at - h / 2
      if (y0 < 1 || y0 + h > bottom - 1) continue
      const box = { x0, x1: x0 + w, y0, y1: y0 + h }
      if (n < 4 && dots.some((d) => d.i !== i && Math.hypot(d.x - Math.max(box.x0, Math.min(box.x1, d.x)), d.y - Math.max(box.y0, Math.min(box.y1, d.y))) < d.r)) continue
      if (taken.some((t) => box.x0 < t.x1 + 4 && t.x0 < box.x1 + 4 && box.y0 < t.y1 && t.y0 < box.y1)) continue
      taken.push(box)
      label.position.set(x0, y0)
      label.visible = true
      tappable.push({ path, box })
      used++
      break
    }
  }
  for (let i = used; i < names.children.length; i++) names.children[i]!.visible = false
}

/** The Path whose name is at a point: right on it, or with `near` within a finger's reach of it. */
function nameAt(at: Point, near: boolean): string | undefined {
  let best: { path: string; d: number } | undefined
  for (const { path, box } of tappable) {
    const [mx, my] = near ? [Math.max(0, (MIN_TAP - (box.x1 - box.x0)) / 2), Math.max(0, (MIN_TAP - (box.y1 - box.y0)) / 2)] : [0, 0]
    if (at.x < box.x0 - mx || at.x > box.x1 + mx || at.y < box.y0 - my || at.y > box.y1 + my) continue
    const d = Math.abs(at.y - (box.y0 + box.y1) / 2)
    if (!best || d < best.d) best = { path, d }
  }
  return best?.path
}

/** The Changes as they can be seen at this zoom: one too small to show rings the Directory it is in. */
function visibleChanges(changes: readonly HistoryChange[], layout: Layout): HistoryChange[] {
  const map = roomOf(layout)!
  const out: HistoryChange[] = []
  const rung = new Set<string>()
  const shows = (path: string) => {
    const i = layout.find(path)
    return i === 0 || (i > 0 && ramp(map.room[i]! * scaleNow() * proto.detail) > 0.4)
  }
  for (const c of changes) {
    if (c.kind === 'deleted' || shows(c.path)) out.push(c)
    else {
      let path = parentOf(c.path)
      while (!shows(path)) path = parentOf(path)
      if (path && !rung.has(path)) out.push({ ...c, kind: 'modified', path })
      rung.add(path)
    }
  }
  return out
}

let history: History | undefined
/** The Heat of each File, counting what is selected. */
let fileHeat: HeatAt | undefined
let motion = new Motion((files) => withRoom(buildLayouts([])(files)))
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
  if (forward) timed('effects', () => effects.start(visibleChanges(changesAt(index), motion.layout), motion, now))
  else effects.clear()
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

function choose(author: Author | undefined, path: string) {
  if (path !== view.path) takeOver()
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
  takeOver()
  aim = undefined
  if (view.path) choose(view.author, '')
  dirty = true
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

/** PROTOTYPE: the colour of a closed Directory, from the work under it. */
function closedColor(path: string): number {
  // Only the work in the selected Path counts, as for Files.
  if (view.path && !path.startsWith(view.path + '/') && path !== view.path) return NONE_COLOR
  const hit = dirHeatOf!(view.author?.email)(path, view.time)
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
    }, closedColor)
  }
  const [width, height] = [app.screen.width, app.screen.height]
  const [cx, cy] = [width / 2, height / 2]
  const now = performance.now()
  const at = motion.at(now)
  // Fit the tree to the canvas, leaving room for the names.
  const box = motion.box(now)
  const eye = look(now, width, height)
  fit = 1 / eye.u
  // Where the Root goes for the middle of the tree to be in the middle of the canvas.
  const root = { x: cx - eye.x, y: cy - eye.y }
  const k = gestures.view.k
  scene.root.position.set(gestures.view.x + k * (1 - fit) * cx, gestures.view.y + k * (1 - fit) * cy)
  scene.root.scale.set(k * fit)
  // One finger scrolls the page at the normal zoom and pans the tree once zoomed in. Read when a finger goes down.
  app.canvas.style.touchAction = k > 1 || view.path ? 'none' : 'pan-y'
  view.moved = k !== 1 || gestures.view.x !== 0 || gestures.view.y !== 0
  scene.zoom(k * fit, proto.detail)
  scene.place(at, root.x, root.y, effects.live(now), now)
  placed = { paths: built!.paths, points: scene.nodes }
  drawSelection(root.x, root.y, box, k * fit)
  drawLand(width, height)
  drawNames(width, height)
  showPanel()
}

/** Outlines the selected Directory's wedge around the Root at `(cx, cy)`, within `box`, or rings the selected File. */
function drawSelection(cx: number, cy: number, box: Box, scale: number) {
  ring.clear()
  const id = view.path && built ? built.find(view.path) : -1
  if (id < 0 || !built) return
  const stroke = { width: 2 / scale, color: '#f2f6fa' }
  const map = roomOf(built)!
  if (id < built.directories && map.kind !== 'rings') {
    const node = scene.nodes[id]!
    ring.circle(node.x + map.offset[2 * id]!, node.y + map.offset[2 * id + 1]!, map.room[id]! / 2 + 2 / scale).stroke({ width: 1.5 / scale, color: '#f2f6fa', alpha: 0.7 })
    return
  }
  if (id >= built.directories) {
    const node = scene.nodes[id]!
    ring.circle(node.x, node.y, scene.radius(id) + 3 / scale).stroke(stroke)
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

/** PROTOTYPE: the details of the selected Directory in one line. */
function brief(path: string) {
  const [, rest = ''] = info!.text.split('\n')
  const n = roomOf(built)!.counts[built!.find(path)] ?? 0
  return rest.replace('Directory', n ? `${n.toLocaleString('en-US')} ${n === 1 ? 'File' : 'Files'}` : 'Not there at this time').replace(/ · lately .*/, '')
}

function showPanel() {
  const path = hovered ?? (view.path || undefined)
  if (path === undefined) {
    panel.hidden = true
    return
  }
  const key = `${view.index}:${view.period?.from}:${view.period?.to}:${path}`
  if (info?.key !== key) info = { key, text: describe(path) }
  // The headline and the list already say which Directory it is, and the tree needs the room.
  panel.textContent = hovered === undefined && !everyPath.has(path) ? brief(path) : info.text
  panel.hidden = false
}

/** The point of the drawing under a point of the canvas: undoes the pan and zoom, then the fit. */
function toDrawing(at: Point): Point {
  const p = gestures.toWorld(at)
  const [cx, cy] = [app.screen.width / 2, app.screen.height / 2]
  return { x: (p.x - cx) / fit + cx, y: (p.y - cy) / fit + cy }
}

/** The id of the Node drawn nearest to a point of the canvas, if one is within reach. */
function pick(at: Point, reach = PICK_RADIUS): number | undefined {
  const { x, y } = toDrawing(at)
  const scale = gestures.view.k * fit
  let [best, near] = [-1, reach / scale]
  for (let i = 0; i < placed.points.length; i++) {
    if (!(scene.shows[i]! > 0.4)) continue
    // An open circle has no Node to tap.
    if (proto.variant === 'circles' && i < built!.directories && isOpen(i)) continue
    const p = placed.points[i]!
    const d = Math.max(0, Math.hypot(p.x - x, p.y - y) - scene.radius(i))
    if (d < near) [best, near] = [i, d]
  }
  return best < 0 ? undefined : best
}

/** The only thing in a Directory, if that is a Directory too: its circle is hardly smaller, so a step goes past it. */
function lone(path: string): string | undefined {
  const map = roomOf(built)!
  const id = map.find(path)
  let only: number | undefined
  for (let i = id + 1; i < map.paths.length; i++) {
    if (map.parents[i] !== id) continue
    if (only !== undefined || i >= map.directories) return undefined
    only = i
  }
  return only === undefined ? undefined : map.paths[only]
}

/** Where a tap on a Path leads: one level in, towards it, or one level out when it is not in the Directory shown. */
function step(path: string | undefined): string {
  // After a zoom by hand, the levels count from where that led.
  const here = view.moved && proto.variant !== 'rings' ? view.inside : focusPath()
  if (path !== undefined && (path === here || !here || path.startsWith(here + '/'))) {
    if (path === here) return here
    let to = path.slice(0, (path + '/').indexOf('/', here ? here.length + 1 : 0))
    for (let next = lone(to); next !== undefined; next = lone(to)) to = next
    return to
  }
  let up = parentOf(here)
  while (up && lone(up) !== undefined) up = parentOf(up)
  return up
}

function tapAt(at: Point) {
  const layout = built!
  const id = pick(at, 6)
  const name = nameAt(at, false)
  // Right on a name, on a Node, near a Node, near a name, or in the circle of a Directory.
  const path = name ?? (id !== undefined ? layout.paths[id] : undefined) ?? placed.paths[pick(at) ?? -1] ?? nameAt(at, true) ?? circleAt(at)
  const to = step(path)
  if (to === view.path) {
    // Back to it, after moving away by hand.
    takeOver()
    aim = undefined
    dirty = true
  } else choose(view.author, to)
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
  hovered = built = wedge = info = topOf = undefined
  everyPath = history.paths()
  const rings = buildLayouts(everyPath)
  motion = new Motion((files) => (proto.variant === 'rings' ? withRoom(rings(files)) : mapLayout(files, proto.variant)))
  dirHeatOf = buildDirHeat(history)
  camera = cameraFrom = aim = undefined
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
  const moving = motion.moving(performance.now()) || effects.live(performance.now()).length > 0 || cameraFrom !== undefined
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
// PROTOTYPE: where the names are, for scripts that tap them.
Object.assign(window, { protoNames: () => tappable, protoScale: () => scene.root.scale.x })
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
