import { mount } from 'svelte'
import { Application, Graphics, UPDATE_PRIORITY } from 'pixi.js'
import { mark, startFps, timed } from './fps.ts'
import { loadHistory, type History } from './history'
import { Motion } from './layout/motion.ts'
import { advance, buildTimeline } from './timeline'
import { buildTree, type Tree } from './tree'
import Controls from './ui/Controls.svelte'
import { actions, view } from './ui/state.svelte.ts'

const app = new Application()
await app.init({ resizeTo: window, background: '#101418', antialias: true })
document.body.appendChild(app.canvas)

const picker = document.querySelector<HTMLInputElement>('#picker')!
const repoMenu = document.querySelector<HTMLSelectElement>('#repo')!
const dots = new Graphics()
app.stage.addChild(dots)

let history: History | undefined
let tree: Tree | undefined
const motion = new Motion()
mount(Controls, { target: document.querySelector('#ui')! })

/** Shows the tree at the latest Commit not after `time`; the layout moves only when the Commit changes. */
function seek(time: number) {
  const timeline = view.timeline
  if (!history || !timeline) return
  view.time = Math.min(timeline.end, Math.max(timeline.start, time))
  const index = timeline.commitAt(view.time)
  if (index === view.index) return
  view.index = index
  view.files = history.filesAt(index).length
  timed('layout', () => motion.go(history!.filesAt(index), performance.now()))
  draw()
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
  if (!history || !tree) return
  const index = view.index
  const files = history.filesAt(index)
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
  const timeline = buildTimeline(history.commits.map((c) => c.date.getTime()))
  view.playing = false
  view.timeline = timeline
  view.total = history.commits.length
  view.index = -2 // so the first seek always lays out
  seek(timeline.end)
  motion.go(history.filesAt(view.index), -Infinity)
  draw()
  // Utility priority runs after the renderer, so this is when the frame is on screen.
  app.ticker.addOnce(() => mark('first-frame'), undefined, UPDATE_PRIORITY.UTILITY)
}

app.ticker.add((ticker) => {
  if (view.playing && view.timeline) {
    seek(advance(view.timeline, view.time, ticker.deltaMS))
    if (view.time >= view.timeline.end) view.playing = false
  }
  if (motion.moving(performance.now())) draw()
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
  })
}
if (__EXAMPLES__[0]) await showExample(__EXAMPLES__[0].name)
