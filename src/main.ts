import { Application, Graphics } from 'pixi.js'
import { loadHistory, type History } from './history'

const RADIUS = 200

const app = new Application()
await app.init({ resizeTo: window, background: '#101418', antialias: true })
document.body.appendChild(app.canvas)

const slider = document.querySelector<HTMLInputElement>('#slider')!
const label = document.querySelector<HTMLElement>('#label')!
const picker = document.querySelector<HTMLInputElement>('#picker')!
const dots = new Graphics()
app.stage.addChild(dots)

let history: History | undefined

function draw() {
  if (!history) return
  const index = Number(slider.value)
  const files = history.filesAt(index)
  const commit = history.commits[index]
  label.textContent = commit ? `${commit.date.toISOString().slice(0, 10)} · ${files.length} files` : ''
  dots.clear()
  const cx = app.screen.width / 2
  const cy = app.screen.height / 2
  files.forEach((f, i) => {
    const angle = (2 * Math.PI * i) / files.length
    dots.circle(cx + RADIUS * Math.cos(angle), cy + RADIUS * Math.sin(angle), 5).fill('#7fd1ae')
  })
}

function show(json: unknown) {
  history = loadHistory(json)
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
