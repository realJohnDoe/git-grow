/**
 * The `?fps` overlay: frames per second and the milliseconds the layout and the
 * drawing take, so the same numbers can be read on a phone. Also the samples
 * `scripts/measure.ts` reads, as `window.__gitGrow`. Does nothing without `?fps`.
 */

const enabled = new URLSearchParams(location.search).has('fps')
const KEEP = 20_000

/** Milliseconds per sample, by name: `frame`, `layout` and `effects` (per Commit) and `draw` (per frame). */
const samples: Record<string, number[]> = { frame: [], layout: [], effects: [], draw: [] }

function record(name: string, ms: number) {
  const list = (samples[name] ??= [])
  list.push(ms)
  if (list.length > KEEP) list.splice(0, KEEP / 2)
}

/** Runs `fn`, recording how long it took under `name` when `?fps` is set. */
export function timed<T>(name: string, fn: () => T): T {
  if (!enabled) return fn()
  const start = performance.now()
  try {
    return fn()
  } finally {
    record(name, performance.now() - start)
  }
}

/** Marks a point in the load (`fetch-start`, `fetch-done`, `parse-done`, `first-frame`). */
export const mark = (name: string) => performance.mark(name)

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0)

export function startFps() {
  if (!enabled) return
  ;(window as unknown as { __gitGrow: unknown }).__gitGrow = { samples }
  const box = document.createElement('div')
  box.style.cssText =
    'position:fixed;bottom:8px;left:8px;padding:4px 8px;background:#000a;color:#7fd1ae;font:12px monospace;pointer-events:none;white-space:pre'
  document.body.appendChild(box)

  let last = performance.now()
  let since = last
  let frames = 0
  const seen: Record<string, number> = {}
  const update = (now: number) => {
    record('frame', now - last)
    last = now
    frames++
    if (now - since >= 500) {
      const recent = (name: string) => {
        const list = samples[name] ?? []
        const fresh = list.slice(Math.min(seen[name] ?? 0, list.length))
        seen[name] = list.length
        return mean(fresh)
      }
      box.textContent = `${Math.round((frames * 1000) / (now - since))} fps\nlayout ${recent('layout').toFixed(1)} ms\ndraw ${recent('draw').toFixed(1)} ms`
      since = now
      frames = 0
    }
    requestAnimationFrame(update)
  }
  requestAnimationFrame(update)
}
