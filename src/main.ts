import { mount } from 'svelte'
import { Application, Graphics, UPDATE_PRIORITY } from 'pixi.js'
import { lastCommits, placeAuthors } from './authors'
import { Effects } from './effects'
import { mark, startFps, timed } from './fps.ts'
import { buildHeat, heatColor, type Heat } from './heat'
import { loadHistory, type History } from './history'
import type { Layout } from './layout'
import { Motion } from './layout/motion.ts'
import { Gestures, Grid, PICK_RADIUS, type Point } from './select'
import { advance, buildTimeline } from './timeline'
import { Scene } from './scene'
import { buildTree, type Tree } from './tree'
import Controls from './ui/Controls.svelte'
import { actions, view } from './ui/state.svelte.ts'

const app = new Application()
await app.init({ resizeTo: window, background: '#0c0f13', antialias: true })
document.body.appendChild(app.canvas)

const picker = document.querySelector<HTMLInputElement>('#picker')!
const repoMenu = document.querySelector<HTMLSelectElement>('#repo')!
const panel = document.querySelector<HTMLElement>('#panel')!
const scene = new Scene(app.renderer)
const ring = new Graphics()
scene.root.addChild(ring)
app.stage.addChild(scene.root)

let history: History | undefined
let tree: Tree | undefined
let heat: Heat | undefined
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
let selected: string | undefined
let hovered: string | undefined
let info: { key: string; text: string } | undefined
/** A draw is due: the ticker draws, so a Commit step never builds a frame Pixi won't render. */
let dirty = false
mount(Controls, { target: document.querySelector('#ui')! })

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

actions.seek = (time) => {
  view.playing = false
  seek(time)
}
actions.toggle = () => {
  const timeline = view.timeline
  if (!timeline) return
  // Playing from the end starts over.
  if (!view.playing && view.time >= timeline.end) seek(timeline.start)
  view.playing = !view.playing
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
    const dirs = built.directories
    scene.tint(built.paths.map((path, i) => heatColor(i < dirs ? heat!.directory(path, view.time) : heat!.file(ids.get(path)!, view.time))))
    tinted = view.time
  }
  scene.root.position.set(gestures.view.x, gestures.view.y)
  scene.root.scale.set(gestures.view.k)
  const shown = motion.at(performance.now())
  const [cx, cy] = [app.screen.width / 2, app.screen.height / 2]
  const now = performance.now()
  scene.place(shown, cx, cy, effects.live(now), now)
  if (lastOf?.index !== view.index) lastOf = { index: view.index, last: lastCommits(history, view.index) }
  scene.drawAuthors(placeAuthors(history, heat, lastOf.last, scene.ids, shown, view.time), effects.liveBeams(now), cx, cy)
  placed = { paths: scene.paths, points: scene.nodes }
  grid = undefined
  ring.clear()
  const node = selected === undefined ? undefined : scene.nodes[scene.paths.indexOf(selected)]
  if (node) ring.circle(node.x, node.y, 9).stroke({ width: 2 / gestures.view.k, color: '#ffd166' })
  else selected = undefined
  showPanel()
}

/** The Commit Date of the last Change to a File, or to anything under a Directory. */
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
  return `${path || '(root)'}\n${file ? 'File' : 'Directory'}${date}`
}

function showPanel() {
  const path = hovered ?? selected
  if (path === undefined) {
    panel.hidden = true
    return
  }
  const key = `${view.index}:${path}`
  if (info?.key !== key) info = { key, text: describe(path) }
  panel.textContent = info.text
  panel.hidden = false
}

/** The Path of the Node nearest to a screen point, if one is within reach. */
function pick(at: Point): string | undefined {
  const k = gestures.view.k
  grid ??= new Grid(placed.points)
  const id = grid.nearest(gestures.toWorld(at), PICK_RADIUS / k)
  return placed.paths[id]
}

const where = (e: MouseEvent): Point => ({ x: e.clientX, y: e.clientY })
const canvas = app.canvas
canvas.style.touchAction = 'none'
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId)
  gestures.down(e.pointerId, where(e))
})
canvas.addEventListener('pointermove', (e) => {
  if (gestures.move(e.pointerId, where(e))) draw()
  else if (e.pointerType === 'mouse' && e.buttons === 0) {
    const over = pick(where(e))
    if (over !== hovered) {
      hovered = over
      draw()
    }
  }
})
canvas.addEventListener('pointerup', (e) => {
  const tap = gestures.up(e.pointerId)
  if (tap) selected = pick(tap)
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
  selected = hovered = built = lastOf = undefined
  tree = buildTree(history)
  heat = buildHeat(history)
  mark('parse-done')
  const timeline = buildTimeline(history.commits.map((c) => c.date.getTime()))
  view.playing = false
  view.timeline = timeline
  view.total = history.commits.length
  view.index = -2 // so the first seek always lays out
  seek(timeline.end, -Infinity)
  // Utility priority runs after the renderer, so this is when the frame is on screen.
  app.ticker.addOnce(() => mark('first-frame'), undefined, UPDATE_PRIORITY.UTILITY)
}

app.ticker.add((ticker) => {
  if (view.playing && view.timeline) {
    seek(advance(view.timeline, view.time, ticker.deltaMS))
    if (view.time >= view.timeline.end) view.playing = false
  }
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

repoMenu.append(
  ...__EXAMPLES__.map(({ name, release }) => new Option(`${name} ${release}`, name)),
  new Option('Your own History File…', OWN),
)

async function showFile(file: File | undefined) {
  if (file) show(JSON.parse(await file.text()))
}

async function showExample(name: string) {
  mark('fetch-start')
  const res = await fetch(urls[`../examples/${name}.history.json`] ?? '')
  if (!res.ok) return
  const json: unknown = await res.json()
  mark('fetch-done')
  show(json)
}

repoMenu.addEventListener('change', () => {
  if (repoMenu.value === OWN) picker.click()
  else void showExample(repoMenu.value)
})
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
    // The screen point of the Node nearest the middle of the canvas, to tap in scripts/measure.ts.
    centreNode: () => {
      const cx = app.screen.width / 2
      const cy = app.screen.height / 2
      const near = placed.points.reduce((a, b) => (Math.hypot(b.x - cx, b.y - cy) < Math.hypot(a.x - cx, a.y - cy) ? b : a))
      return { x: gestures.view.x + near.x * gestures.view.k, y: gestures.view.y + near.y * gestures.view.k }
    },
  })
}
if (__EXAMPLES__[0]) await showExample(__EXAMPLES__[0].name)
