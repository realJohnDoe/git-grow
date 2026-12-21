import { Application, Graphics, UPDATE_PRIORITY } from 'pixi.js'
import { mark, startFps, timed } from './fps.ts'
import { loadHistory, type History } from './history'
import { Motion } from './layout/motion.ts'
import { Gestures, Grid, PICK_RADIUS, type Point } from './select'
import { buildTree, type Tree } from './tree'

const app = new Application()
await app.init({ resizeTo: window, background: '#101418', antialias: true })
document.body.appendChild(app.canvas)

const slider = document.querySelector<HTMLInputElement>('#slider')!
const label = document.querySelector<HTMLElement>('#label')!
const picker = document.querySelector<HTMLInputElement>('#picker')!
const repoMenu = document.querySelector<HTMLSelectElement>('#repo')!
const panel = document.querySelector<HTMLElement>('#panel')!
const dots = new Graphics()
app.stage.addChild(dots)

let history: History | undefined
let tree: Tree | undefined
const motion = new Motion()
const gestures = new Gestures()
/** The Paths of the Nodes as last drawn, and where; a Node's id is its index. */
let placed: { paths: string[]; points: Point[] } = { paths: [], points: [] }
let grid: Grid | undefined
let selected: string | undefined
let hovered: string | undefined
let info: { key: string; text: string } | undefined

function commit() {
  if (!history) return
  const files = history.filesAt(Number(slider.value))
  timed('layout', () => motion.go(files, performance.now()))
  draw()
}

function draw() {
  timed('draw', drawNow)
}

function drawNow() {
  if (!history || !tree) return
  const index = Number(slider.value)
  const files = history.filesAt(index)
  const commit = history.commits[index]
  label.textContent = commit ? `${commit.date.toISOString().slice(0, 10)} · ${files.length} files` : ''
  dots.clear()
  dots.position.set(gestures.view.x, gestures.view.y)
  dots.scale.set(gestures.view.k)
  const cx = app.screen.width / 2
  const cy = app.screen.height / 2
  const shown = motion.at(performance.now())
  const pos = (path: string) => {
    const p = shown.get(path) ?? { x: 0, y: 0 }
    return { x: cx + p.x, y: cy + p.y }
  }
  for (const e of tree.edgesAt(index)) {
    const from = pos(e.parent)
    const to = pos(e.child)
    dots.moveTo(from.x, from.y).lineTo(to.x, to.y).stroke({ width: 1, color: '#3a4652' })
  }
  for (const path of tree.directoriesAt(index)) dots.circle(pos(path).x, pos(path).y, 4).fill('#6b86a8')
  for (const f of files) dots.circle(pos(f.path).x, pos(f.path).y, 5).fill('#7fd1ae')
  placed = { paths: [...shown.keys()], points: [...shown.keys()].map(pos) }
  grid = undefined
  if (selected !== undefined && !shown.has(selected)) selected = undefined
  if (selected !== undefined) {
    const { x, y } = pos(selected)
    dots.circle(x, y, 9).stroke({ width: 2 / gestures.view.k, color: '#ffd166' })
  }
  showPanel()
}

/** The Commit Date of the last Change to a File, or to anything under a Directory. */
function describe(path: string): string {
  if (!history) return ''
  const index = Number(slider.value)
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
  const key = `${slider.value}:${path}`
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
  selected = hovered = undefined
  tree = buildTree(history)
  mark('parse-done')
  slider.max = String(Math.max(0, history.commits.length - 1))
  slider.value = slider.max
  motion.go(history.filesAt(Number(slider.value)), -Infinity)
  draw()
  // Utility priority runs after the renderer, so this is when the frame is on screen.
  app.ticker.addOnce(() => mark('first-frame'), undefined, UPDATE_PRIORITY.UTILITY)
}

slider.addEventListener('input', commit)
app.ticker.add(() => motion.moving(performance.now()) && draw())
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
if (__EXAMPLES__[0]) await showExample(__EXAMPLES__[0].name)
