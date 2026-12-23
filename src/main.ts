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
import { buildLayouts, type Box, type Layout, type Rule } from './layout'
import { Motion, TWEEN_MS } from './layout/motion.ts'
import { buildDirHeat, type DirHeatAt } from './prototype/dirheat.ts'
import { BUNDLE, lookOf, planLayout, type Plan } from './prototype/plan.ts'
import { proto, protoActions } from './prototype/state.svelte.ts'
import Switcher from './prototype/Switcher.svelte'
import { Gestures, Grid, PICK_RADIUS, type Point } from './select'
import { advance, buildTimeline, type Period, type Timeline } from './timeline'
import { Scene } from './scene'
import Controls from './ui/Controls.svelte'
import { actions, shown, view } from './ui/state.svelte.ts'
import { parentOf, personColor, rgb, shortPath, tapSelect } from './ui/words.ts'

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
/** PROTOTYPE: rings and arcs, under everything. */
const shape = new Graphics()
scene.root.addChild(ring)
scene.root.addChildAt(shape, 0)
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

// PROTOTYPE (#118) from here to the next blank line but one.
/** How long the way to another Directory takes. */
const ZOOM_MS = 650
/** The closest the zoom to a Directory goes. */
const MAX_FOCUS_FIT = 3
/** Room kept free around a Directory zoomed to. */
const FOCUS_ROOM = 26
/** The height of the details panel, which is one line in the variants, and is kept clear of the tree. */
const PANEL = 38
const DIM_STYLE = new TextStyle({ fontSize: 12, fontWeight: '500', fill: '#8294a6', stroke: { color: '#0c0f13', width: 4 } })
const MIN_TAP = 44
/** What is shown: the point of the tree in the middle of the canvas, and tree units per CSS px. */
interface Camera { x: number; y: number; u: number }
let camera: Camera | undefined
let cameraFrom: Camera | undefined
let cameraStart = 0
let cameraMs = 1
/** The Box the camera goes to, whether it is a Directory's, and what it was worked out for. */
let aim: { box: Box; near: boolean; path: string; layout: Layout } | undefined
/** The names on the canvas, to tap. */
let tappable: { path: string; box: Box }[] = []
let everyPath = new Set<string>()
let dirHeatOf: ((author: string | undefined) => DirHeatAt) | undefined
let labelsOf: { layout: Layout; focus: number; kids: number[]; around: number[] } | undefined

/** The Directory the tree makes room for: the selected one, or the one the selected File is in. */
const focusPath = () => (everyPath.has(view.path) ? parentOf(view.path) : view.path)
/** The Directory the camera goes to. */
const cameraPath = () => ''
const fresh = () => proto.variant !== 'before'
/** Room for the names around the tree and the details under it. */
const ROOM_AROUND = 20
const rule = (): Rule | Plan => {
  if (!fresh()) return { limit: 100, focus: focusPath(), unfold: true }
  // In steps, so that a small change of the canvas does not change the tree.
  const room = Math.floor((Math.min(app.screen.width, app.screen.height - PANEL) / 2 - ROOM_AROUND) / 8) * 8
  return { focus: focusPath(), room: Math.max(60, room), centre: proto.centre, levels: proto.levels, size: proto.size }
}
/** The rule the layout shown was made with. */
let ruled = ''

/** Lays the same Commit out again, when the selection or a setting changes which Nodes it shows. */
function relayout() {
  if (!history || view.index < -1 || !view.timeline) return
  const next = rule()
  if (JSON.stringify(next) === ruled) return
  ruled = JSON.stringify(next)
  effects.clear()
  built = undefined
  motion.go(history.filesAt(view.index), reducedMotion.matches ? -Infinity : performance.now(), ZOOM_MS, next)
}

/** Makes the zoom done by hand part of the camera, so that it leaves from what is on screen. */
function takeOver() {
  if (!camera) return
  const [cx, cy] = [app.screen.width / 2, app.screen.height / 2]
  const at = toDrawing({ x: cx, y: cy })
  camera = { x: camera.x + at.x - cx, y: camera.y + at.y - cy, u: camera.u / gestures.view.k }
  gestures.reset()
}

protoActions.changed = () => {
  takeOver()
  built = undefined
  relayout()
  tinted = undefined
  dirty = true
}

/** The Box around a Directory and everything shown under it. */
function boxOf(layout: Layout, id: number): Box {
  const { xy, parents, paths } = layout
  const inside = new Uint8Array(paths.length)
  const box = { x0: xy[2 * id]!, x1: xy[2 * id]!, y0: xy[2 * id + 1]!, y1: xy[2 * id + 1]! }
  inside[id] = 1
  // A parent comes before its children.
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

/** Moves the camera towards what is selected, and says where it is. */
function look(now: number, width: number, height: number): Camera {
  const layout = built!
  const path = cameraPath()
  if (aim?.layout !== layout || aim.path !== path) {
    const id = path ? layout.find(path) : 0
    const near = id > 0
    const turned = aim?.path !== path || aim.near !== near
    if (turned || !near) aim = { box: near ? boxOf(layout, id) : layout.box, near, path, layout }
    else aim = { ...aim!, layout }
    // As long as the Nodes take, and at once when they move at once.
    cameraFrom = reducedMotion.matches || (!turned && !motion.moving(now)) ? undefined : camera
    cameraStart = now
    cameraMs = turned ? ZOOM_MS : TWEEN_MS
  }
  const { box, near } = aim
  const [w, h] = [box.x1 - box.x0 + 2 * PAD, box.y1 - box.y0 + 2 * PAD]
  const tight = near || fresh() || view.path !== ''
  const [roomX, roomY] = tight ? [fresh() ? ROOM_AROUND : FOCUS_ROOM, fresh() ? ROOM_AROUND : FOCUS_ROOM] : [ROOM_X, ROOM_Y]
  const scale = Math.min(near ? MAX_FOCUS_FIT : MAX_FIT, Math.max(0.05, Math.min((width - 2 * roomX) / w, (height - (tight ? PANEL : 0) - 2 * roomY) / h)))
  const to = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 + (tight ? PANEL / 2 / scale : 0), u: 1 / scale }
  const t = Math.min(1, (now - cameraStart) / cameraMs)
  if (!cameraFrom || t >= 1) {
    cameraFrom = undefined
    return (camera = to)
  }
  // Slow at both ends for a way the eye has to follow; as the Nodes for the rest.
  const e = cameraMs === ZOOM_MS ? t * t * (3 - 2 * t) : t * (2 - t)
  const mix = (a: number, b: number) => a + (b - a) * e
  return (camera = { x: mix(cameraFrom.x, to.x), y: mix(cameraFrom.y, to.y), u: mix(cameraFrom.u, to.u) })
}

/** While zoomed, writes the names of the Directories in the focus at their Nodes, and dimmer those around it, on the edge if need be. */
function drawNamesInside(width: number, height: number) {
  const layout = built!
  const focus = Math.max(0, layout.find(focusPath()))
  if (labelsOf?.layout !== layout || labelsOf.focus !== focus) {
    const { parents, spans, directories } = layout
    const wide = (i: number) => spans[2 * i + 1]! - spans[2 * i]!
    const kids: number[] = []
    const around: number[] = []
    const beside = new Set<number>()
    for (let i = focus; i; i = parents[i]!) beside.add(parents[i]!)
    for (let i = 1; i < directories; i++) {
      if (parents[i] === focus) kids.push(i)
      else if (i !== focus && beside.has(parents[i]!) && layout.find(focusPath()) !== i && !`${focusPath()}/`.startsWith(layout.paths[i]! + '/')) around.push(i)
    }
    const byWidth = (a: number, b: number) => wide(b) - wide(a)
    labelsOf = { layout, focus, kids: kids.sort(byWidth).slice(0, 40), around: around.sort(byWidth).slice(0, 12) }
  }
  const { x: ox, y: oy } = scene.root.position
  const scale = scene.root.scale.x
  const wanted = [
    ...(focus ? [{ id: focus, kind: 'picked' }] : []),
    ...labelsOf.kids.map((id) => ({ id, kind: 'kid' })),
    ...labelsOf.around.map((id) => ({ id, kind: 'around' })),
  ]
  // Kept clear: the two buttons at the top.
  const taken: Box[] = [...stage.querySelectorAll<HTMLElement>('.whole')].map((b) => ({ x0: b.offsetLeft, y0: b.offsetTop, x1: b.offsetLeft + b.offsetWidth, y1: b.offsetTop + b.offsetHeight }))
  const bottom = height - (panel.hidden ? 0 : panel.offsetHeight + 4)
  let used = 0
  for (const { id, kind } of wanted) {
    const node = scene.nodes[id]!
    const r = scene.radius(id) * scale
    let [x, y] = [ox + node.x * scale, oy + node.y * scale]
    const seen = x > 0 && y > 0 && x < width && y < height
    if (!seen && kind !== 'around') continue
    const label = (names.children[used] as Text | undefined) ?? names.addChild(new Text({ text: '' }))
    const path = layout.paths[id]!
    label.text = kind === 'around' ? path : shortPath(path, focusPath()) || path
    label.style = kind === 'picked' ? PICKED_STYLE : kind === 'kid' ? NAME_STYLE : DIM_STYLE
    const [w, h] = [label.width, label.height]
    if (seen) y -= r + h / 2 + 1
    else {
      // On the edge, in its direction from the middle.
      const [dx, dy] = [x - width / 2, y - height / 2]
      const f = Math.min((width / 2 - w / 2 - 4) / Math.abs(dx), (height / 2 - h / 2 - 2) / Math.abs(dy))
      ;[x, y] = [width / 2 + dx * f, height / 2 + dy * f]
    }
    x = Math.max(4, Math.min(width - w - 4, x - w / 2))
    y = Math.max(2, Math.min(bottom - h - 2, y - h / 2))
    const box = { x0: x, x1: x + w, y0: y, y1: y + h }
    if (taken.some((t) => box.x0 < t.x1 + 3 && t.x0 < box.x1 + 3 && box.y0 < t.y1 && t.y0 < box.y1)) continue
    taken.push(box)
    label.position.set(x, y)
    label.visible = true
    tappable.push({ path, box })
    used++
  }
  for (let i = used; i < names.children.length; i++) names.children[i]!.visible = false
}

/** Where each arc is, to move it from there to its next place. */
let arcsFrom = new Map<string, { a0: number; a1: number; d: number }>()
let arcsNow = new Map<string, { a0: number; a1: number; d: number }>()

/** Draws faint rings, one per level, and the Directories as arcs. */
function drawShape(cx: number, cy: number, now: number) {
  shape.clear()
  const look = lookOf(built)
  if (!built || !look) return
  const { spans, directories, closed } = built
  if (!scene.arcs) {
    look.rings.forEach((d, i) => shape.circle(cx, cy, d).stroke({ width: 1, color: 0x8294a6, alpha: Math.max(0.1, 0.26 - 0.07 * i) }))
    return
  }
  const e = motion.eased(now)
  for (let i = 1; i < directories; i++) {
    const to = { a0: spans[2 * i]!, a1: spans[2 * i + 1]!, d: look.distance[i]! }
    const mid = (to.a0 + to.a1) / 2
    const from = arcsFrom.get(built.paths[i]!) ?? { a0: mid, a1: mid, d: to.d }
    const at = { a0: from.a0 + (to.a0 - from.a0) * e, a1: from.a1 + (to.a1 - from.a1) * e, d: from.d + (to.d - from.d) * e }
    arcsNow.set(built.paths[i]!, at)
    const level = look.levels[i]!
    // Open ones are thick outlines of what they hold, thinner with every level; closed ones are solid and coloured.
    const width = closed[i] ? (level < 0 ? 5 : 13) : level < 0 ? 3 : Math.max(3, 9 - 2 * level)
    const space = Math.min(1.5 / at.d, (at.a1 - at.a0) / 4)
    const [a0, a1] = [at.a0 + space - Math.PI / 2, at.a1 - space - Math.PI / 2]
    if (a1 <= a0) continue
    shape.moveTo(cx + at.d * Math.cos(a0), cy + at.d * Math.sin(a0)).arc(cx, cy, at.d, a0, a1).stroke({ width, color: scene.color(i) })
  }
  shape.circle(cx, cy, 5).fill(0xf2f6fa)
}

const LEVEL_STYLES = [
  new TextStyle({ fontSize: 15, fontWeight: '700', fill: '#ffffff', stroke: { color: '#0c0f13', width: 4 } }),
  new TextStyle({ fontSize: 13, fontWeight: '600', fill: '#dbe4ec', stroke: { color: '#0c0f13', width: 4 } }),
  new TextStyle({ fontSize: 11, fontWeight: '500', fill: '#9fb0c0', stroke: { color: '#0c0f13', width: 3 } }),
]

/** Names what is directly in the selected Directory, larger, and then what is in that, smaller, where there is room. */
function drawNamesByLevel(width: number, height: number) {
  const layout = built!
  const look = lookOf(layout)!
  const wanted: number[] = []
  for (let i = 0; i < layout.directories; i++) if (look.levels[i]! >= 0 && look.levels[i]! <= 2 && layout.paths[i]) wanted.push(i)
  wanted.sort((a, b) => look.levels[a]! - look.levels[b]! || look.counts[b]! - look.counts[a]!)
  const { x: ox, y: oy } = scene.root.position
  const scale = scene.root.scale.x
  const taken: Box[] = [...stage.querySelectorAll<HTMLElement>('.whole')].map((b) => ({ x0: b.offsetLeft, y0: b.offsetTop, x1: b.offsetLeft + b.offsetWidth, y1: b.offsetTop + b.offsetHeight }))
  if (key.x < width) taken.push({ x0: key.x, y0: key.y, x1: width, y1: height })
  const bottom = height - (panel.hidden ? 0 : panel.offsetHeight + 4)
  const [mx, my] = [ox + scene.nodes[0]!.x * scale, oy + scene.nodes[0]!.y * scale]
  const dots = scene.nodes.map((n, id) => ({ id, x: ox + n.x * scale, y: oy + n.y * scale, r: look.levels[id]! < 0 ? 0 : (scene.arcs && id < layout.directories ? 6 : scene.radius(id)) * scale }))
  let used = 0
  for (const id of wanted) {
    const level = look.levels[id]!
    const node = scene.nodes[id]!
    const [x, y] = [ox + node.x * scale, oy + node.y * scale]
    if (x < 0 || y < 0 || x > width || y > height) continue
    const path = layout.paths[id]!
    const bundle = look.bundles.get(path)
    // The headline names the selected Directory, and its name would cover the middle of the tree.
    if (level === 0) {
      tappable.push({ path, box: { x0: x - 8, x1: x + 8, y0: y - 8, y1: y + 8 } })
      continue
    }
    const label = (names.children[used] as Text | undefined) ?? names.addChild(new Text({ text: '' }))
    label.text = bundle?.label ?? path.slice(path.lastIndexOf('/') + 1)
    label.style = LEVEL_STYLES[bundle ? 2 : level]!
    const [w, h] = [label.width, label.height]
    const r = (scene.arcs ? 7 : scene.radius(id)) * scale + 2
    // Away from the middle for what ends there, else above or below; the first place that is free.
    const far = Math.hypot(x - mx, y - my) || 1
    const [dx, dy] = [(x - mx) / far, (y - my) / far]
    const out = r + (Math.abs(dx) * w + Math.abs(dy) * h) / 2
    const places = [[x + dx * out, y + dy * out], [x, y - r - h / 2], [x, y + r + h / 2], [x - dx * out, y - dy * out]]
    if (layout.closed[id]) places.pop()
    else places.push(places.shift()!)
    if (!layout.closed[id] && level === 1) {
      // The heading of its part of the circle, outside of everything in it.
      const [a0, a1] = [layout.spans[2 * id]!, layout.spans[2 * id + 1]!]
      let edge = 0
      layout.paths.forEach((p, i) => {
        if (p.startsWith(path + '/')) edge = Math.max(edge, look.distance[i]!)
      })
      const rim = edge * scale + 9
      const outside = [0.5, 0.3, 0.7, 0.1, 0.9].map((f) => {
        const [sx, sy] = [Math.sin(a0 + f * (a1 - a0)), -Math.cos(a0 + f * (a1 - a0))]
        const reach = rim + (Math.abs(sx) * w + Math.abs(sy) * h) / 2
        return [mx + sx * reach, my + sy * reach]
      })
      places.unshift(...outside)
    }
    let box: Box | undefined
    for (const [px, py] of places as [number, number][]) {
      const x0 = Math.max(3, Math.min(width - w - 3, px - w / 2))
      const y0 = Math.max(1, Math.min(bottom - h - 1, py - h / 2))
      const b = { x0, x1: x0 + w, y0, y1: y0 + h }
      if (taken.some((t) => b.x0 < t.x1 + 2 && t.x0 < b.x1 + 2 && b.y0 < t.y1 && t.y0 < b.y1)) continue
      // Not over another Node either.
      if (dots.some((c) => c.id !== id && Math.hypot(c.x - Math.max(b.x0, Math.min(b.x1, c.x)), c.y - Math.max(b.y0, Math.min(b.y1, c.y))) < c.r)) continue
      box = b
      break
    }
    if (!box) continue
    taken.push(box)
    label.position.set(box.x0, box.y0)
    label.visible = true
    tappable.push({ path, box })
    used++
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

/** The Changes as the Nodes shown can play them: one in a closed Directory rings that Directory. */
function visibleChanges(changes: readonly HistoryChange[], layout: Layout): HistoryChange[] {
  const out: HistoryChange[] = []
  const rung = new Set<string>()
  for (const c of changes) {
    let path = c.path
    while (path && layout.find(path) < 0) {
      path = parentOf(path)
      // It may be in the "+N" Node there.
      if (layout.find(path) >= 0 && layout.find(path + BUNDLE) >= 0 && !layout.closed[layout.find(path)]) path += BUNDLE
    }
    if (!layout.closed[layout.find(path)]) out.push(c)
    else if (!rung.has(path)) {
      rung.add(path)
      out.push({ ...c, kind: 'modified', path })
    }
  }
  return out
}


let history: History | undefined
/** The Heat of each File, counting what is selected. */
let fileHeat: HeatAt | undefined
let motion = new Motion<Rule | Plan>(buildLayouts([]) as never)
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
    ruled = JSON.stringify(rule())
    motion.go(files, now, TWEEN_MS, rule())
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

/** The Path of the Node last tapped, forgotten when the selection changes any other way. */
let lastTap: string | undefined

function choose(author: Author | undefined, path: string) {
  lastTap = undefined
  const moves = path !== view.path
  if (moves) takeOver()
  view.author = author
  view.path = path
  info = undefined
  if (moves) relayout()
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
  if (view.focused) return choose(view.author, '')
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

/** PROTOTYPE: the colour of a closed Directory, from the work under it. */
function closedColor(path: string): number {
  // A "+N" Node has the colour of the hottest thing in it.
  const bundle = path.endsWith(BUNDLE) ? lookOf(motion.layout)?.bundles.get(path) : undefined
  if (bundle) {
    if (view.path && !path.startsWith(view.path + '/')) return NONE_COLOR
    let [best, heat] = [NONE_COLOR, 0]
    const heats = dirHeatOf!(view.author?.email)
    for (const id of bundle.files) {
      const h = fileHeat!(id, view.time)?.heat ?? 0
      if (h > heat) [best, heat] = [fileColor(id), h]
    }
    for (const dir of bundle.dirs) {
      const h = heats(dir, view.time)?.heat ?? 0
      if (h > heat) [best, heat] = [closedColor(dir), h]
    }
    return best
  }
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
  if (rebuilt) {
    arcsFrom = arcsNow
    arcsNow = new Map()
    scene.arcs = fresh() && proto.arcs
    scene.rebuild((built = motion.layout))
    let closed = 0
    for (const n of built.closed) if (n) closed++
    proto.facts = `${built.paths.length.toLocaleString('en-US')} Nodes shown, ${closed} of them closed Directories. The tree has ${view.files.toLocaleString('en-US')} Files.`
  }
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
  const [w, h] = [box.x1 - box.x0 + 2 * PAD, box.y1 - box.y0 + 2 * PAD]
  const eye = look(now, width, height)
  fit = 1 / eye.u
  // Where the Root goes for the middle of the tree to be in the middle of the canvas.
  const root = { x: cx - eye.x, y: cy - eye.y }
  const k = gestures.view.k
  scene.root.position.set(gestures.view.x + k * (1 - fit) * cx, gestures.view.y + k * (1 - fit) * cy)
  scene.root.scale.set(k * fit)
  // One finger scrolls the page at the normal zoom and pans the tree once zoomed in. Read when a finger goes down.
  app.canvas.style.touchAction = k > 1 ? 'none' : 'pan-y'
  view.focused = view.path !== ''
  view.moved = k !== 1 || gestures.view.x !== 0 || gestures.view.y !== 0
  scene.place(at, root.x, root.y, effects.live(now), now)
  placed = { paths: built!.paths, points: scene.nodes }
  grid = undefined
  drawSelection(root.x, root.y, box, k * fit)
  const [halfW, halfH] = [(w * fit) / 2, (h * fit) / 2]
  tappable = []
  drawShape(root.x, root.y, now)
  if (fresh()) drawNamesByLevel(width, height)
  else if (view.focused || view.moved || cameraFrom) drawNamesInside(width, height)
  else drawNames(width, height, { x: cx + (root.x - cx) * fit, y: cy + (root.y - cy) * fit }, { x0: cx - halfW, y0: cy - halfH, x1: cx + halfW, y1: cy + halfH })
  showPanel()
}

/** Outlines the selected Directory's wedge around the Root at `(cx, cy)`, within `box`, or rings the selected File. */
function drawSelection(cx: number, cy: number, box: Box, scale: number) {
  ring.clear()
  // Colour and size say what is selected, without an outline; only a File still gets its ring.
  const id = view.path && built && (!fresh() || everyPath.has(view.path)) ? built.find(view.path) : -1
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

/**
 * Writes the names of the top-level Directories, and of the selected one, just outside `tree`,
 * each in its Directory's direction from the Root. Both are where the tree is at the normal zoom.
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
  const taken: { x0: number; x1: number; y0: number; y1: number }[] = []
  let used = 0
  for (const { path, angle, picked } of wanted) {
    const label = (names.children[used] as Text | undefined) ?? names.addChild(new Text({ text: '' }))
    label.text = path
    label.style = picked ? PICKED_STYLE : NAME_STYLE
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
    if (taken.some((t) => box.x0 < t.x1 && t.x0 < box.x1 && box.y0 < t.y1 && t.y0 < box.y1)) continue
    taken.push(box)
    label.position.set(x, y)
    label.visible = true
    tappable.push({ path, box })
    used++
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

/** PROTOTYPE: the details of the selected Path in one line, with the number a closed Directory's size cannot say. */
let briefed: string | undefined
function brief(path: string) {
  const [, rest = ''] = info!.text.split('\n')
  const n = view.index < 0 || everyPath.has(path) ? 0 : history!.filesAt(view.index).reduce((sum, f) => sum + (f.path.startsWith(path + '/') ? 1 : 0), 0)
  return (n ? rest.replace('Directory', `${n.toLocaleString('en-US')} ${n === 1 ? 'File' : 'Files'}`) : rest).replace(/ · lately .*/, '')
}

function showPanel() {
  const path = hovered ?? (view.path || undefined)
  if (path === undefined) {
    panel.hidden = true
    return
  }
  const key = `${view.index}:${view.period?.from}:${view.period?.to}:${path}`
  if (info?.key !== key) {
    info = { key, text: describe(path) }
    briefed = undefined
  }
  // The headline and the list already say which Directory it is, and the tree needs the room.
  panel.textContent = view.focused && hovered === undefined ? (briefed ??= brief(path)) : info.text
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

/** Selects a Directory. The one selected already leads up, and a "+N" Node to the Directory it is in. */
function enter(path: string) {
  const to = path.endsWith(BUNDLE) ? path.slice(0, -BUNDLE.length) : path
  if (to !== view.path) choose(view.author, to)
  else if (to === path && to) choose(view.author, parentOf(to))
}

/** The Path of the arc at a point of the canvas. */
function arcAt(at: Point): string | undefined {
  const look = lookOf(built)
  if (!look || !proto.arcs) return undefined
  const p = toDrawing(at)
  const [dx, dy] = [p.x - scene.nodes[0]!.x, p.y - scene.nodes[0]!.y]
  const d = Math.hypot(dx, dy)
  const a = (Math.atan2(dx, -dy) + 2 * Math.PI) % (2 * Math.PI)
  let best: { path: string; off: number } | undefined
  for (let i = 1; i < built!.directories; i++) {
    const off = Math.abs(look.distance[i]! - d)
    if (off < 14 && a >= built!.spans[2 * i]! && a <= built!.spans[2 * i + 1]! && (!best || off < best.off)) best = { path: built!.paths[i]!, off }
  }
  return best?.path
}

function tapAt(at: Point) {
  // Right on a name, then on a Node, then beside a name.
  const id = pick(at)
  const name = (nameAt(at, false) ?? arcAt(at) ?? (id === undefined ? nameAt(at, true) : undefined))
  if (name !== undefined) return enter(name)
  if (fresh() && id !== undefined && id < built!.directories) return enter(placed.paths[id]!)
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
  everyPath = history.paths()
  const plain = buildLayouts(everyPath)
  motion = new Motion<Rule | Plan>((files, rule) => (rule && 'room' in rule ? planLayout(files, rule) : plain(files, rule)))
  dirHeatOf = buildDirHeat(history)
  camera = cameraFrom = aim = labelsOf = undefined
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
app.renderer.on('resize', () => {
  relayout()
  draw()
})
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
Object.assign(window, { protoNames: () => tappable })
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
