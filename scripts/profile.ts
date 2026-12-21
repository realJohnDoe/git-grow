/**
 * Profiles stepping through one Example Repo and prints where the frame time goes.
 *
 *   pnpm run profile [repo]             (default: django; THROTTLE=4, SECONDS=15)
 *
 * The same page, throttling and stepping as `scripts/measure.ts`, with the CDP
 * sampling profiler on the page's main thread and a trace of the GPU process.
 * Prints the inclusive time of the app's and Pixi's main phases, the top
 * functions by self time, and how busy the main thread and the GPU process were.
 * Reads an unminified build in `dist-profile/`, which `pnpm run profile` makes first,
 * so the function names are not mangled. The numbers depend on the machine.
 */
import { chromium } from 'playwright'
import { preview } from 'vite'

const THROTTLE = Number(process.env.THROTTLE ?? 4)
const STEP_MS = 250
const SECONDS = Number(process.env.SECONDS ?? 15)

const name = process.argv[2] ?? 'django'
const outDir = process.argv[3] ?? 'dist-profile'

interface CallFrame {
  functionName: string
  url: string
  lineNumber: number
}
interface ProfileNode {
  id: number
  callFrame: CallFrame
  children?: number[]
}
interface Profile {
  nodes: ProfileNode[]
  samples: number[]
  timeDeltas: number[]
  startTime: number
  endTime: number
}
interface TraceEvent {
  name: string
  ph: string
  pid: number
  tid: number
  ts: number
  dur?: number
  args?: { name?: string }
}

const server = await preview({ build: { outDir }, preview: { port: 0, open: false }, logLevel: 'error' })
const url = server.resolvedUrls?.local[0]
if (!url) throw new Error('No preview URL')
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
})

try {
  const page = await browser.newPage({ viewport: { width: 412, height: 915 } })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  await page.goto(`${url}?fps`)
  await page.waitForFunction(() => performance.getEntriesByName('first-frame').length > 0)
  if ((await page.inputValue('#repo')) !== name) {
    await page.evaluate(() => performance.clearMarks())
    await page.selectOption('#repo', name)
    await page.waitForFunction(() => performance.getEntriesByName('first-frame').length > 0)
  }
  const total = await page.evaluate(() => (window as unknown as { __gitGrow: { total(): number } }).__gitGrow.total())

  await page.evaluate(() => {
    const g = (window as unknown as { __gitGrow: { samples: Record<string, number[]> } }).__gitGrow.samples
    for (const list of Object.values(g)) list.length = 0
  })
  const browserCdp = await browser.newBrowserCDPSession()
  const events: TraceEvent[] = []
  browserCdp.on('Tracing.dataCollected', (e: { value: TraceEvent[] }) => events.push(...e.value))
  const traced = new Promise<void>((done) => browserCdp.once('Tracing.tracingComplete', () => done()))
  await browserCdp.send('Tracing.start', {
    traceConfig: { includedCategories: ['toplevel', '__metadata', 'gpu', 'disabled-by-default-devtools.timeline'] },
    transferMode: 'ReportEvents',
  })
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 })
  await cdp.send('Profiler.start')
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
    [total, STEP_MS, SECONDS] as const,
  )
  const { profile } = (await cdp.send('Profiler.stop')) as unknown as { profile: Profile }
  await browserCdp.send('Tracing.end')
  await traced
  const samples = await page.evaluate(
    () => (window as unknown as { __gitGrow: { samples: Record<string, number[]> } }).__gitGrow.samples,
  )

  // Self and inclusive time per function, from the sampled stacks.
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  const parent = new Map<number, number>()
  for (const n of profile.nodes) for (const c of n.children ?? []) parent.set(c, n.id)
  const file = (u: string) => u.replace(/^.*\//, '').replace(/\?.*$/, '') || '(native)'
  const key = (f: CallFrame) => `${f.functionName || '(anonymous)'} ${file(f.url)}:${f.lineNumber + 1}`
  const self = new Map<string, number>()
  const incl = new Map<string, number>()
  const inclByName = new Map<string, number>()
  let wall = 0
  let idle = 0
  profile.samples.forEach((id, i) => {
    const dt = (profile.timeDeltas[i + 1] ?? 0) / 1000
    wall += dt
    const node = byId.get(id)!
    if (node.callFrame.functionName === '(idle)') {
      idle += dt
      return
    }
    self.set(key(node.callFrame), (self.get(key(node.callFrame)) ?? 0) + dt)
    const seen = new Set<string>()
    const seenNames = new Set<string>()
    for (let cur: number | undefined = id; cur !== undefined; cur = parent.get(cur)) {
      const f = byId.get(cur)!.callFrame
      const k = key(f)
      if (!seen.has(k)) {
        incl.set(k, (incl.get(k) ?? 0) + dt)
        seen.add(k)
      }
      if (!seenNames.has(f.functionName)) {
        inclByName.set(f.functionName, (inclByName.get(f.functionName) ?? 0) + dt)
        seenNames.add(f.functionName)
      }
    }
  })

  // Time in `fn` while `caller` is on the stack too (drawNow under commit).
  const under = (fn: string, caller: string) => {
    let t = 0
    profile.samples.forEach((id, i) => {
      const names = new Set<string>()
      for (let cur: number | undefined = id; cur !== undefined; cur = parent.get(cur)) names.add(byId.get(cur)!.callFrame.functionName)
      if (names.has(fn) && names.has(caller)) t += (profile.timeDeltas[i + 1] ?? 0) / 1000
    })
    return t
  }
  const frames = samples.frame?.length ?? 0
  const perFrame = (x: number) => `${(x / frames).toFixed(1)} ms/frame`
  const pct = (x: number) => `${((100 * x) / wall).toFixed(1)}%`
  console.log(`## ${name}: ${SECONDS} s stepping ${1000 / STEP_MS} Commits/s, CPU throttled ${THROTTLE}x`)
  console.log(`\n${frames} frames (${((frames * 1000) / wall).toFixed(1)} fps), ${samples.layout?.length ?? 0} Commit steps.`)
  console.log(`Main thread: ${wall.toFixed(0)} ms profiled, ${(wall - idle).toFixed(0)} ms busy (${pct(wall - idle)}).`)

  const drawInCommit = under('drawNow', 'commit')
  console.log(
    `${samples.draw?.length ?? 0} draws; drawNow under commit (redrawn by the ticker before the frame is rendered): ` +
      `${drawInCommit.toFixed(0)} ms (${pct(drawInCommit)}).`,
  )
  console.log('\n### Phases (inclusive, by function name)\n')
  console.log('| Phase | Function | Total | Share of wall | Per frame |')
  console.log('|---|---|---|---|---|')
  const phases: [string, string][] = [
    ['Commit step (layout)', 'commit'],
    ['  layoutAt', 'layoutAt'],
    ['  Motion.go', 'go'],
    ['  filesAt', 'filesAt'],
    ['Draw (build Graphics)', 'drawNow'],
    ['  Motion.at, and the Directories and edges of a Commit (both `at`)', 'at'],
    ['  pos (Position lookup)', 'pos'],
    ['  Graphics.circle', 'circle'],
    ['  Graphics.stroke', 'stroke'],
    ['  Graphics.fill', 'fill'],
    ['Pixi render', 'render'],
    ['  tessellate Graphics (buildContextBatches)', 'buildContextBatches'],
    ['  batcher', 'break'],
    ['  GL upload / draw', 'execute'],
    ['GC', '(garbage collector)'],
  ]
  for (const [label, fn] of phases) {
    const t = inclByName.get(fn) ?? 0
    console.log(`| ${label} | \`${fn}\` | ${t.toFixed(0)} ms | ${pct(t)} | ${perFrame(t)} |`)
  }

  console.log('\n### Top 30 functions by self time\n')
  console.log('| Function | Self | Share of wall | Inclusive |')
  console.log('|---|---|---|---|')
  for (const [k, t] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 30))
    console.log(`| \`${k}\` | ${t.toFixed(0)} ms | ${pct(t)} | ${(incl.get(k) ?? 0).toFixed(0)} ms |`)

  console.log('\n### Top 40 functions by inclusive time\n')
  console.log('| Function | Inclusive | Share of wall |')
  console.log('|---|---|---|')
  for (const [k, t] of [...incl].sort((a, b) => b[1] - a[1]).slice(0, 40))
    console.log(`| \`${k}\` | ${t.toFixed(0)} ms | ${pct(t)} |`)

  // The GPU process: how busy its main thread was over the same stretch.
  const procName = new Map<number, string>()
  const threadName = new Map<string, string>()
  for (const e of events) {
    if (e.ph === 'M' && e.name === 'process_name') procName.set(e.pid, e.args?.name ?? '')
    if (e.ph === 'M' && e.name === 'thread_name') threadName.set(`${e.pid}:${e.tid}`, e.args?.name ?? '')
  }
  const busy = new Map<string, number>()
  let t0 = Infinity
  let t1 = 0
  for (const e of events) {
    if (e.ph !== 'X' || !e.dur || e.name !== 'ThreadControllerImpl::RunTask') continue
    const k = `${procName.get(e.pid) ?? e.pid} / ${threadName.get(`${e.pid}:${e.tid}`) ?? e.tid}`
    busy.set(k, (busy.get(k) ?? 0) + e.dur / 1000)
    t0 = Math.min(t0, e.ts)
    t1 = Math.max(t1, e.ts + e.dur)
  }
  const span = (t1 - t0) / 1000
  console.log(`\n### Busy threads (top-level tasks, ${span.toFixed(0)} ms traced)\n`)
  console.log('| Process / thread | Busy | Share |')
  console.log('|---|---|---|')
  for (const [k, t] of [...busy].sort((a, b) => b[1] - a[1]).slice(0, 8))
    console.log(`| ${k} | ${t.toFixed(0)} ms | ${((100 * t) / span).toFixed(1)}% |`)

  // What the page's main thread and the GPU process spend their tasks on, by trace event.
  const named = new Map<string, number>()
  for (const e of events) {
    if (e.ph !== 'X' || !e.dur || e.name === 'ThreadControllerImpl::RunTask') continue
    const thread = threadName.get(`${e.pid}:${e.tid}`)
    if (thread !== 'CrRendererMain' && thread !== 'CrGpuMain') continue
    const k = `${thread} / ${e.name}`
    named.set(k, (named.get(k) ?? 0) + e.dur / 1000)
  }
  console.log('\n### Trace events on the main thread and the GPU main thread (inclusive, may nest)\n')
  console.log('| Thread / event | Total | Share |')
  console.log('|---|---|---|')
  for (const [k, t] of [...named].sort((a, b) => b[1] - a[1]).slice(0, 25))
    console.log(`| ${k} | ${t.toFixed(0)} ms | ${((100 * t) / span).toFixed(1)}% |`)
} finally {
  await browser.close()
  await server.close()
}
