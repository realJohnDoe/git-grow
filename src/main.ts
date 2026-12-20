import { Application, Graphics } from 'pixi.js'
import { loadHistory, type History } from './history'

const RADIUS = 200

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
  const res = await fetch(urls[`../examples/${name}.history.json`] ?? '')
  if (res.ok) show(await res.json())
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

if (__EXAMPLES__[0]) await showExample(__EXAMPLES__[0].name)
