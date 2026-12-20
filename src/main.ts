import { Application, Graphics } from 'pixi.js'
import { loadHistory, type History } from './history'
import { buildTree, type Tree } from './tree'

const app = new Application()
await app.init({ resizeTo: window, background: '#101418', antialias: true })
document.body.appendChild(app.canvas)

const slider = document.querySelector<HTMLInputElement>('#slider')!
const label = document.querySelector<HTMLElement>('#label')!
const picker = document.querySelector<HTMLInputElement>('#picker')!
const dots = new Graphics()
app.stage.addChild(dots)

let history: History | undefined
let tree: Tree | undefined

function draw() {
  if (!history || !tree) return
  const index = Number(slider.value)
  const files = history.filesAt(index)
  const commit = history.commits[index]
  label.textContent = commit ? `${commit.date.toISOString().slice(0, 10)} · ${files.length} files` : ''
  dots.clear()
  const cx = app.screen.width / 2
  const cy = app.screen.height / 2
  const pos = (path: string) => {
    const p = tree!.positions.get(path) ?? { x: 0, y: 0 }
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
  slider.max = String(Math.max(0, history.commits.length - 1))
  slider.value = slider.max
  draw()
}

slider.addEventListener('input', draw)
app.renderer.on('resize', draw)
picker.addEventListener('change', async () => {
  const file = picker.files?.[0]
  if (file) show(JSON.parse(await file.text()))
})

// `pnpm run fixture:history` writes this into public/ for local development.
const res = await fetch('fixture.history.json')
if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) show(await res.json())
