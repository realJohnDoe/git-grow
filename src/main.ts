import { Application, Graphics, UPDATE_PRIORITY } from 'pixi.js'
import { mark, startFps, timed } from './fps.ts'
import { loadHistory, type History } from './history'
import { Motion } from './layout/motion.ts'
import { buildTree, type Tree } from './tree'

const app = new Application()
await app.init({ resizeTo: window, background: '#101418', antialias: true })
document.body.appendChild(app.canvas)

const slider = document.querySelector<HTMLInputElement>('#slider')!
const label = document.querySelector<HTMLElement>('#label')!
const picker = document.querySelector<HTMLInputElement>('#picker')!
const repoMenu = document.querySelector<HTMLSelectElement>('#repo')!
const dots = new Graphics()
app.stage.addChild(dots)

let history: History | undefined
let tree: Tree | undefined
const motion = new Motion()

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
}

function show(json: unknown) {
  history = loadHistory(json)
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
