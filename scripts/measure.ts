/**
 * Measures the built app on Example Repos and prints a Markdown table.
 *
 *   pnpm run build && pnpm run measure [repo ...]      (default: excalidraw)
 *
 * Headless Chromium with 4x CPU throttling stands in for weak hardware. Per repo:
 * Commits and Files, History File size, load time (fetch, parse, first frame),
 * fps while stepping through the Commits at a fixed rate, the JS heap, the latency
 * of a tap that selects a Node, the time from a Timeline jump to a settled frame, and the time
 * from a tap on a person or a Directory in the lists to the lists and the tree showing it.
 * Then, at full CPU speed, the fps and the work per move while the Timeline is dragged.
 * The numbers depend on the machine that runs this, so compare runs from one machine.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { chromium, type Page } from 'playwright'
import { preview } from 'vite'
import { mergeHistories, readProjectFile } from '../src/project/index.ts'

const THROTTLE = 4
const STEP_MS = 250 // 4 Commits per second, so a tween (350 ms) is always running
const STEP_SECONDS = 30
const TAPS = 5
const JUMPS = 6 // alternating between the first and the last Commit
const PICKS = 5
const DRAG_MOVES = 300 // one per frame
const DRAG_FROM = 0.6 // back and forth between here and the end of the Timeline, where django is largest
const DRAG_SWEEP = 75 // moves from one end of that stretch to the other

const SHOW_ALL = { name: /^Show (all|everything)$/ } // short on a phone

interface Samples {
  frame: number[]
  layout: number[]
  effects: number[]
  draw: number[]
}

interface Drag {
  fps: number
  /** Mean ms per move. */
  layout: number
  effects: number
  draw: number
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const percentile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * p)] ?? 0
const ms = (x: number) => `${x.toFixed(1)} ms`
const median = (xs: number[]) => percentile(xs, 0.5)

/**
 * Taps the middle of the canvas with a touch (so nothing hovers first) and times from the
 * pointer-up to its Path under the headline, then taps empty space to go back out. Median of TAPS.
 */
async function selectMs(page: Page): Promise<number> {
  // Records the pointer-up time, then the first time a Path is written under the headline after it.
  await page.evaluate(() => {
    const w = window as unknown as { __tap: { up?: number; shown?: number } }
    w.__tap = {}
    window.addEventListener('pointerup', () => (w.__tap = { up: performance.now() }), { capture: true })
    const words = document.querySelector('.words')!
    new MutationObserver(() => {
      if (w.__tap.up !== undefined && w.__tap.shown === undefined && words.querySelector('.path')) w.__tap.shown = performance.now()
    }).observe(words, { childList: true, characterData: true, subtree: true })
  })
  const point = (fx: number, fy: number) =>
    page.evaluate(
      ([fx, fy]) => {
        const r = document.querySelector('#stage canvas')!.getBoundingClientRect()
        return { x: r.left + r.width * fx, y: r.top + r.height * fy }
      },
      [fx, fy] as const,
    )
  const times: number[] = []
  for (let i = 0; i < TAPS; i++) {
    await page.waitForFunction(() => !(window as unknown as { __gitGrow: { moving(): boolean } }).__gitGrow.moving())
    const middle = await page.evaluate(() => (window as unknown as { __gitGrow: { centreNode(): { x: number; y: number } } }).__gitGrow.centreNode())
    await page.evaluate(() => ((window as unknown as { __tap: object }).__tap = {}))
    await page.touchscreen.tap(middle.x, middle.y)
    await page.waitForFunction(() => (window as unknown as { __tap: { shown?: number } }).__tap.shown !== undefined)
    times.push(
      await page.evaluate(async () => {
        const t = (window as unknown as { __tap: { up: number } }).__tap
        await new Promise((r) => requestAnimationFrame(r)) // to the frame that shows it
        return performance.now() - t.up
      }),
    )
    // Back out: a tap in a corner, which is empty space at this zoom.
    const corner = await point(0.05, 0.95)
    await page.touchscreen.tap(corner.x, corner.y)
    await page.waitForFunction(() => !(window as unknown as { __gitGrow: { moving(): boolean } }).__gitGrow.moving())
  }
  return median(times)
}

/**
 * Picks the first unselected row of the Who (or Where) list with a tap, and times from the pointer-up
 * to the first DOM change that shows the pick (`lists`), then to the next frame, which draws the tree (`tree`). Each pick is cleared, untimed. Median of PICKS.
 */
async function pickMs(page: Page, tab: 'who' | 'where'): Promise<{ lists: number; tree: number }> {
  const lists: number[] = []
  const tree: number[] = []
  for (let i = 0; i < PICKS; i++) {
    await page.getByRole('button', { name: new RegExp(`^${tab}`, 'i') }).click()
    await page.evaluate(() => {
      const w = window as unknown as { __pick: { up?: number; lists?: number; frame?: number } }
      w.__pick = {}
      window.addEventListener('pointerup', () => (w.__pick = { up: performance.now() }), { capture: true, once: true })
      // The pick sets the answer synchronously, so the first DOM change after the tap is the lists; the tree is drawn in the next frame.
      new MutationObserver((_, observer) => {
        if (w.__pick.up === undefined) return
        w.__pick.lists = performance.now()
        observer.disconnect()
        requestAnimationFrame(() => (w.__pick.frame = performance.now()))
      }).observe(document.body, { attributes: true, childList: true, characterData: true, subtree: true })
    })
    await page.locator('.lists [role=option][aria-selected=false]').first().click()
    await page.waitForFunction(() => (window as unknown as { __pick: { frame?: number } }).__pick.frame !== undefined)
    const t = await page.evaluate(() => (window as unknown as { __pick: { up: number; lists: number; frame: number } }).__pick)
    lists.push(t.lists - t.up)
    tree.push(t.frame - t.up)
    await page.getByRole('button', SHOW_ALL).click()
    await page.getByRole('button', SHOW_ALL).waitFor({ state: 'detached' })
  }
  return { lists: median(lists), tree: median(tree) }
}

/** Jumps the Timeline between the first and the last Commit; times from the call to the first frame after the tween. Median of JUMPS. */
async function jumpMs(page: Page, total: number): Promise<number> {
  const times: number[] = []
  for (let i = 0; i < JUMPS; i++) {
    const target = i % 2 ? total - 1 : 0
    times.push(
      await page.evaluate(async (target) => {
        const probe = (window as unknown as { __gitGrow: { goTo(i: number): void; moving(): boolean } }).__gitGrow
        const t0 = performance.now()
        probe.goTo(target)
        do await new Promise((r) => requestAnimationFrame(r))
        while (probe.moving())
        return performance.now() - t0
      }, target),
    )
  }
  return median(times)
}

/** Drags the end of the period back and forth, one move per frame, unthrottled. */
async function drag(page: Page): Promise<Drag> {
  const { seconds, samples } = await page.evaluate(
    async ([moves, from, sweep]) => {
      const { samples } = (window as unknown as { __gitGrow: { samples: Samples } }).__gitGrow
      const bar = document.querySelector('#timeline')!
      const box = bar.getBoundingClientRect()
      let start = 0
      for (let i = 0; i <= moves; i++) {
        const at = 1 - (1 - from) * (1 - Math.abs(1 - ((i / sweep) % 2)))
        // Pointer 1 is the mouse's, the one that can be captured without a real event.
        const init = { pointerId: 1, isPrimary: true, bubbles: true, clientX: box.left + at * box.width }
        bar.dispatchEvent(new PointerEvent(i ? 'pointermove' : 'pointerdown', init))
        await new Promise((r) => requestAnimationFrame(r))
        if (i) continue
        for (const list of [samples.layout, samples.effects, samples.draw]) list.length = 0
        start = performance.now()
      }
      const seconds = (performance.now() - start) / 1000
      bar.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }))
      return { seconds, samples }
    },
    [DRAG_MOVES, DRAG_FROM, DRAG_SWEEP] as const,
  )
  const perMove = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / DRAG_MOVES
  return { fps: DRAG_MOVES / seconds, layout: perMove(samples.layout), effects: perMove(samples.effects), draw: perMove(samples.draw) }
}

const names = process.argv.slice(2)
if (names.length === 0) names.push('excalidraw')

const server = await preview({ preview: { port: 0, open: false }, logLevel: 'error' })
const url = server.resolvedUrls?.local[0]
if (!url) throw new Error('No preview URL')
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})

const rows: string[][] = []
const layoutNotes: string[] = []
try {
  for (const name of names) {
    // Pixel 7a-ish; touch, so a tap does not hover first.
    const context = await browser.newContext({ viewport: { width: 412, height: 915 }, hasTouch: true })
    const page = await context.newPage()
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
    await cdp.send('Performance.enable')
    await page.goto(`${url}?fps`)
    await page.waitForFunction(() => performance.getEntriesByName('first-frame').length > 0)
    // The first Example Repo loads on its own; any other is picked from the menu.
    if ((await page.inputValue('#repo')) !== name) {
      await page.evaluate(() => performance.clearMarks())
      await page.selectOption('#repo', name)
      await page.waitForFunction(() => performance.getEntriesByName('first-frame').length > 0)
    }
    const marks = await page.evaluate(() =>
      Object.fromEntries(performance.getEntriesByType('mark').map((m) => [m.name, m.startTime])),
    )
    const [start, fetched, parsed, frame] = ['fetch-start', 'fetch-done', 'parse-done', 'first-frame'].map((m) => marks[m] ?? NaN)
    const own = `examples/${name}.history.json`
    const source = existsSync(own) ? own : `examples/${name}.project.json`
    const file = statSync(source).size

    // The app opens on the last Commit.
    const files = await page.evaluate(() => Number(document.querySelector('#label')?.textContent?.match(/(\d+) files/)?.[1] ?? 0))

    // Step through the Commits back and forth at a fixed rate.
    const total = await page.evaluate(() => (window as unknown as { __gitGrow: { total(): number } }).__gitGrow.total())
    await page.evaluate(() => {
      const g = (window as unknown as { __gitGrow: { samples: Samples } }).__gitGrow.samples
      for (const list of Object.values(g)) list.length = 0
    })
    await page.evaluate(
      ([count, stepMs, seconds]) =>
        new Promise<void>((done) => {
          const probe = (window as unknown as { __gitGrow: { goTo(i: number): void; index(): number } }).__gitGrow
          let index = probe.index()
          let dir = -1
          const t0 = performance.now()
          const timer = setInterval(() => {
            if (performance.now() - t0 >= seconds * 1000) {
              clearInterval(timer)
              done()
              return
            }
            if (index + dir < 0 || index + dir >= count) dir = -dir
            index += dir
            probe.goTo(index)
          }, stepMs)
        }),
      [total, STEP_MS, STEP_SECONDS] as const,
    )
    const samples = await page.evaluate(() => (window as unknown as { __gitGrow: { samples: Samples } }).__gitGrow.samples)
    await cdp.send('HeapProfiler.collectGarbage') // so the heap is what is live, not what is waiting for a collection
    const metrics = await cdp.send('Performance.getMetrics')
    const heap = metrics.metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0
    const select = await selectMs(page)
    const jump = await jumpMs(page, total)
    const person = await pickMs(page, 'who')
    const directory = await pickMs(page, 'where')
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    const dragged = await drag(page)

    const fps = (1000 / mean(samples.frame)).toFixed(1)
    const p95 = percentile(samples.frame, 0.95)
    // Files: distinct Files over the whole history (File ids), read from the History File.
    const json = JSON.parse(readFileSync(source, 'utf8')) as unknown
    const history = (source === own ? json : mergeHistories(readProjectFile(json).repos.map((r) => ({ name: r.name, json: r.history })))) as {
      commits: { changes: { file: number }[] }[]
    }
    const distinct = new Set(history.commits.flatMap((c) => c.changes.map((ch) => ch.file))).size
    rows.push([
      name,
      String(total),
      `${distinct} (${files} at the last Commit)`,
      `${(file / 1024).toFixed(0)} KiB`,
      `${(frame! - start!).toFixed(0)} ms (fetch ${(fetched! - start!).toFixed(0)}, parse ${(parsed! - fetched!).toFixed(0)}, first frame ${(frame! - parsed!).toFixed(0)})`,
      `${fps} (p95 frame ${ms(p95)})`,
      `${(heap / 1024 / 1024).toFixed(1)} MiB`,
      ms(select),
      ms(jump),
      `${ms(person.lists)} / ${ms(person.tree)}`,
      `${ms(directory.lists)} / ${ms(directory.tree)}`,
      `${dragged.fps.toFixed(1)} fps; ${ms(dragged.layout + dragged.effects + dragged.draw)} (layout ${dragged.layout.toFixed(1)}, effects ${dragged.effects.toFixed(1)}, draw ${dragged.draw.toFixed(1)})`,
    ])
    const frameMean = mean(samples.frame)
    layoutNotes.push(
      `- ${name}: layout recompute ${ms(mean(samples.layout))} mean, ${ms(percentile(samples.layout, 0.95))} p95 per Commit step; ` +
        `draw ${ms(mean(samples.draw))} mean, ${ms(percentile(samples.draw, 0.95))} p95 per frame, ` +
        `${((100 * mean(samples.draw)) / frameMean).toFixed(0)}% of a ${ms(frameMean)} frame.`,
    )
    await context.close()
  }
} finally {
  await browser.close()
  await server.close()
}

console.log('| Repo | Commits | Files | History File | Load | fps | JS heap | Select | Jump | Pick person (lists / tree) | Pick Directory (lists / tree) | Drag (work per move) |')
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|')
for (const row of rows) console.log(`| ${row.join(' | ')} |`)
console.log(
  `\nStepping ${1000 / STEP_MS} Commits/s for ${STEP_SECONDS} s, CPU throttled ${THROTTLE}x. ` +
    `Select: median of ${TAPS} taps on the middle of the canvas, pointer-up to its Path under the headline. ` +
    `Jump: median of ${JUMPS} Timeline jumps between the first and last Commit, call to the first frame after the tween. ` +
    `Pick: median of ${PICKS} taps on the first unselected row of the Who or Where list, pointer-up to the first DOM change it causes (lists) and to the next frame (tree). ` +
    `Drag: ${DRAG_MOVES} Timeline moves, one per frame, over the last ${Math.round(100 * (1 - DRAG_FROM))}% of the Timeline, at full CPU speed.\n`,
)
console.log(layoutNotes.join('\n'))
