<script lang="ts">
  import { barEnd, barMonths } from '../timeline'
  import ShadeKey from './ShadeKey.svelte'
  import { screen } from './screen.svelte.ts'
  import { lifted, sheet } from './sheet.svelte.ts'
  import { actions, anySelected, shown, view } from './state.svelte.ts'
  import { colorFor, count } from './words.ts'

  /** The bar under the mouse on the Timeline and its count. */
  let tip = $state('')

  let width = $state(0)
  let canvas = $state<HTMLCanvasElement>()
  let bar = $state<HTMLDivElement>()

  const height = $derived(screen.layout === 'low' ? 44 : 60)
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const fraction = $derived(
    view.timeline && view.timeline.end > view.timeline.start
      ? (view.time - view.timeline.start) / (view.timeline.end - view.timeline.start)
      : 0,
  )
  /** How many months a bar covers. */
  const months = $derived(view.timeline ? barMonths(view.timeline) : 3)

  // The Timeline: a bar per quarter, or per month in a young repository.
  $effect(() => {
    const tl = view.timeline
    const ctx = canvas?.getContext('2d')
    if (!tl || !canvas || !ctx || !width) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = width * dpr
    canvas.height = height * dpr
    ctx.scale(dpr, dpr)
    const bars = shown.answer?.bars ?? []
    const span = tl.end - tl.start
    const x = (ms: number) => Math.min(1, Math.max(0, span > 0 ? (ms - tl.start) / span : 0)) * width
    const max = Math.max(1, ...bars.map((b) => b.count))
    const scale = (height - 4) / max
    ctx.fillStyle = colorFor(anySelected())
    for (const b of bars) {
      if (!b.count) continue
      const from = x(b.from)
      const w = Math.max(1, x(b.to) - from - 1)
      const h = Math.max(1, b.count * scale)
      ctx.fillRect(from, height - 2 - h, w, h)
    }
  })

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
  const barName = (from: number) => {
    const [year, month] = [new Date(from).getUTCFullYear(), new Date(from).getUTCMonth()]
    return months === 1 ? `${MONTHS[month]} ${year}` : `Q${month / 3 + 1} ${year}`
  }

  // A label where there is room for one: of a year, or with monthly bars also of months, where January shows its year.
  const ticks = $derived.by(() => {
    const tl = view.timeline
    if (!tl || tl.end <= tl.start || !width) return []
    const perMonth = (width * 365.25 * 86_400_000) / 12 / (tl.end - tl.start)
    const fits = Math.ceil(44 / perMonth)
    const step = (months === 1 && [1, 2, 3, 6].find((n) => n >= fits)) || 12 * Math.ceil(fits / 12)
    const out: { time: number; text: string; left: number }[] = []
    // Counted from the year 0, so that the years labelled are multiples of the step.
    const first = new Date(tl.start)
    for (let m = Math.ceil((first.getUTCFullYear() * 12 + first.getUTCMonth()) / step) * step; ; m += step) {
      const [year, month] = [Math.floor(m / 12), m % 12]
      const time = Date.UTC(year, month, 1)
      if (time > tl.end) return out
      const f = (time - tl.start) / (tl.end - tl.start)
      if (f > 0.04 && f < 0.96) out.push({ time, text: month ? MONTHS[month]! : String(year), left: f * 100 })
    }
  })

  /** The pointer that is dragging the end of the period. */
  let dragging: number | undefined

  function timeAt(x: number) {
    const tl = view.timeline!
    const box = bar!.getBoundingClientRect()
    return tl.start + Math.min(1, Math.max(0, (x - box.left) / box.width)) * (tl.end - tl.start)
  }

  // A tap or a drag ends the period at the pointer.
  function onDown(e: PointerEvent) {
    if (!view.timeline || !bar || !e.isPrimary || e.button !== 0) return
    bar.setPointerCapture(e.pointerId)
    dragging = e.pointerId
    view.dragging = true
    actions.moveEnd(timeAt(e.clientX))
  }

  function hover(x: number) {
    const time = timeAt(x)
    const b = shown.answer?.bars.find((b) => b.from <= time && time < b.to)
    tip = b ? `${barName(b.from)}: ${count(b.count, 'contribution')}` : ''
  }

  function onMove(e: PointerEvent) {
    if (view.timeline && e.pointerType === 'mouse') hover(e.clientX)
    if (dragging === e.pointerId) actions.moveEnd(timeAt(e.clientX))
  }

  function onUp(e: PointerEvent) {
    if (dragging !== e.pointerId) return
    dragging = undefined
    // Before the drag counts as over, so that only the headline it ends on is said.
    actions.catchUp()
    view.dragging = false
  }

  // The keys of a slider: the arrows move the end of the period by one Commit, the Page keys by one bar.
  function onKey(e: KeyboardEvent) {
    const tl = view.timeline
    // With a modifier, the key is the browser's, such as Alt+Left for Back.
    if (!tl || e.altKey || e.ctrlKey || e.metaKey) return
    // Back goes past every Commit with the same time, which cannot be shown apart.
    const back = () => tl.timeOf(tl.commitAt(tl.timeOf(view.index) - 1))
    const on = () => tl.timeOf(Math.min(view.total - 1, view.index + 1))
    // By time, so that a bar without Commits is passed too.
    const keys: Record<string, () => number> = {
      ArrowLeft: back,
      ArrowDown: back,
      ArrowRight: on,
      ArrowUp: on,
      PageDown: () => barEnd(view.time, months, -1),
      PageUp: () => barEnd(view.time, months, 1),
      Home: () => tl.start,
      End: () => tl.end,
    }
    const to = keys[e.key]
    if (!to) return
    e.preventDefault()
    actions.moveEnd(to())
  }

  function jump(e: Event & { currentTarget: HTMLInputElement }) {
    const ms = Date.parse(e.currentTarget.value)
    // The end is the last millisecond of the chosen UTC day, so that its Commits are included.
    // It stays in that day, so the date field keeps showing it.
    if (!Number.isNaN(ms) && view.timeline) actions.moveEnd(ms + 86_400_000 - 1)
  }
</script>

<div class="when" bind:offsetHeight={sheet.when} style:transform={lifted(sheet.push)}>
  <!-- On a phone on its side there is no room: the colour key is over the tree. -->
  {#if screen.layout !== 'low'}
    <div class="when-head">
      <h2>When</h2>
      {#if screen.wide}<span class="tip">{tip}</span>{/if}
      <ShadeKey />
    </div>
  {/if}

  <div class="time">
    <button type="button" class="play" onclick={actions.toggle} aria-label={view.playing ? 'Pause' : 'Play'} disabled={!view.timeline}>
      <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round" aria-hidden="true">
        <path d={view.playing ? 'M4.5 3.5h2.5v11h-2.5zM11 3.5h2.5v11h-2.5z' : 'M5.5 3.5l9 5.5-9 5.5z'} />
      </svg>
    </button>
    <div class="line">
      <div
        id="timeline"
        style:height="{height}px"
        bind:this={bar}
        bind:clientWidth={width}
        role="slider"
        tabindex="0"
        aria-label="Timeline"
        aria-valuemin={view.timeline?.start}
        aria-valuemax={view.timeline?.end}
        aria-valuenow={view.time}
        aria-valuetext={!view.timeline ? '' : view.period ? `${day(view.period.from)} to ${day(view.time)}` : day(view.time)}
        onpointerdown={onDown}
        onpointermove={onMove}
        onpointerup={onUp}
        onpointercancel={onUp}
        onpointerleave={() => (tip = '')}
        onkeydown={onKey}
      >
        <canvas bind:this={canvas} style:width="{width}px" style:height="{height}px"></canvas>
        <div class="veil" style:left="{fraction * 100}%"></div>
        <div class="head" style:left="{fraction * 100}%"></div>
      </div>
      <div class="ticks" aria-hidden="true">
        {#each ticks as t (t.time)}<span style:left="{t.left}%">{t.text}</span>{/each}
      </div>
    </div>
  </div>
  <div class="date">
    {#if view.timeline}
      <input type="date" class="control" aria-label="Jump to date" value={day(view.time)} min={day(view.timeline.start)} max={day(view.timeline.end)} onchange={jump} />
    {/if}
    <span id="label">
      {view.timeline && view.index >= 0 ? `Commit ${view.index + 1} / ${view.total} · ${view.files} files` : ''}
    </span>
  </div>
</div>

<style>
  /* Above the canvas, and under the sheet. */
  :global(#app.phone) .when {
    position: relative;
    z-index: 2;
    flex: none;
    background: var(--bg);
  }
  .time {
    flex: none;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 0 var(--gutter-phone);
  }
  .play {
    flex: none;
    width: 44px;
    height: 44px;
    margin-top: 8px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: 50%;
    background: var(--accent);
    color: var(--on-accent);
    cursor: pointer;
  }
  .play:disabled {
    opacity: 0.4;
  }
  .line {
    flex: 1;
    min-width: 0;
  }
  #timeline {
    position: relative;
    touch-action: none;
    cursor: ew-resize;
    border-bottom: 1px solid var(--line);
  }
  canvas {
    position: absolute;
    inset: 0;
  }
  .veil {
    position: absolute;
    top: 0;
    bottom: 0;
    right: 0;
    background: #13171db3;
    pointer-events: none;
  }
  .head {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    border-radius: 1px;
    background: var(--accent);
    pointer-events: none;
  }
  .ticks {
    position: relative;
    height: 20px;
    font-size: var(--small-size);
    line-height: 20px;
    color: var(--muted);
  }
  .ticks span {
    position: absolute;
    transform: translateX(-50%);
  }
  .date {
    flex: none;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 0 var(--gutter-phone) 6px;
    font-size: var(--small-size);
    color: var(--muted);
  }
  #label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  :global(.wide) .when {
    grid-area: when;
    display: block;
    min-width: 0;
  }
  h2 {
    margin: 0;
    font-size: var(--text-size);
    font-weight: 600;
  }
  .when-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 6px 24px;
    padding: 0 var(--gutter-phone) 6px;
  }
  .tip {
    flex: 1;
    min-width: 160px;
    font-size: var(--small-size);
    color: var(--text-2);
  }
  .when-head > :global(.shades) {
    position: static;
  }
  :global(.low) .when {
    grid-area: when;
  }
  :global(.low) .play {
    margin-top: 0;
  }
  :global(.low) .ticks {
    height: 18px;
    line-height: 18px;
  }
  :global(.low) .date {
    padding-bottom: 4px;
  }
  :global(.wide) :is(.when-head, .time) {
    padding-inline: 0;
  }
  :global(.wide) .time,
  :global(.wide) .date {
    padding: 0;
  }
</style>
