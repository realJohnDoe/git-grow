/**
 * Measures the built app on Example Repos and prints a Markdown table.
 *
 *   pnpm run build && pnpm run measure [repo ...]      (default: structra)
 *
 * Headless Chromium with 4x CPU throttling stands in for weak hardware. Per repo:
 * Commits and Files, History File size, load time (fetch, parse, first frame),
 * fps while stepping through the Commits at a fixed rate, and the JS heap.
 * The numbers depend on the machine that runs this, so compare runs from one machine.
 */
import { statSync } from 'node:fs'
import { chromium } from 'playwright'
import { preview } from 'vite'

const THROTTLE = 4
const STEP_MS = 250 // 4 Commits per second, so a tween (350 ms) is always running
const STEP_SECONDS = 30

interface Samples {
  frame: number[]
  layout: number[]
  draw: number[]
}

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)
const percentile = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * p)] ?? 0
const ms = (x: number) => `${x.toFixed(1)} ms`

const names = process.argv.slice(2)
if (names.length === 0) names.push('structra')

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
    const page = await browser.newPage({ viewport: { width: 412, height: 915 } }) // Pixel 7a-ish
    const cdp = await page.context().newCDPSession(page)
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
    const file = statSync(`examples/${name}.history.json`).size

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

    const fps = (1000 / mean(samples.frame)).toFixed(1)
    const p95 = percentile(samples.frame, 0.95)
    // Files: distinct Files over the whole history (File ids), read from the History File.
    const history = (await import(`../examples/${name}.history.json`, { with: { type: 'json' } })).default as {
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
    ])
    const frameMean = mean(samples.frame)
    layoutNotes.push(
      `- ${name}: layout recompute ${ms(mean(samples.layout))} mean, ${ms(percentile(samples.layout, 0.95))} p95 per Commit step; ` +
        `draw ${ms(mean(samples.draw))} mean, ${ms(percentile(samples.draw, 0.95))} p95 per frame, ` +
        `${((100 * mean(samples.draw)) / frameMean).toFixed(0)}% of a ${ms(frameMean)} frame.`,
    )
    await page.close()
  }
} finally {
  await browser.close()
  await server.close()
}

console.log('| Repo | Commits | Files | History File | Load | fps | JS heap |')
console.log('|---|---|---|---|---|---|---|')
for (const row of rows) console.log(`| ${row.join(' | ')} |`)
console.log(`\nStepping ${1000 / STEP_MS} Commits/s for ${STEP_SECONDS} s, CPU throttled ${THROTTLE}x.\n`)
console.log(layoutNotes.join('\n'))
