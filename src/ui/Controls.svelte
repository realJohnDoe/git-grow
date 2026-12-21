<script lang="ts">
  import { actions, view } from './state.svelte.ts'

  let width = $state(0)
  let canvas = $state<HTMLCanvasElement>()
  let bar = $state<HTMLDivElement>()

  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const fraction = $derived(
    view.timeline && view.timeline.end > view.timeline.start
      ? (view.time - view.timeline.start) / (view.timeline.end - view.timeline.start)
      : 0,
  )

  // One tick per Commit.
  $effect(() => {
    const tl = view.timeline
    const ctx = canvas?.getContext('2d')
    if (!tl || !canvas || !ctx) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = width * dpr
    canvas.height = 24 * dpr
    ctx.scale(dpr, dpr)
    ctx.fillStyle = '#5d7088'
    for (let i = 0; i < view.total; i++) ctx.fillRect(Math.round(tl.fractionOf(i) * (width - 1)), 6, 1, 12)
  })

  function scrub(e: PointerEvent) {
    const tl = view.timeline
    if (!tl || !bar) return
    const box = bar.getBoundingClientRect()
    const f = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
    actions.seek(tl.start + f * (tl.end - tl.start))
  }

  function onDown(e: PointerEvent) {
    bar?.setPointerCapture(e.pointerId)
    scrub(e)
  }

  // Arrow keys step one Commit, to the time of that Commit's tick.
  function onKey(e: KeyboardEvent) {
    const tl = view.timeline
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!tl || !step) return
    const i = Math.min(view.total - 1, Math.max(0, view.index + step))
    actions.seek(tl.start + tl.fractionOf(i) * (tl.end - tl.start))
  }

  function jump(e: Event & { currentTarget: HTMLInputElement }) {
    const ms = Date.parse(e.currentTarget.value)
    if (!Number.isNaN(ms) && view.timeline) actions.seek(Math.min(view.timeline.end, Math.max(view.timeline.start, ms)))
  }
</script>

<button type="button" onclick={actions.toggle} aria-label={view.playing ? 'Pause' : 'Play'} disabled={!view.timeline}>
  {view.playing ? '⏸' : '▶'}
</button>
<div
  id="timeline"
  bind:this={bar}
  bind:clientWidth={width}
  role="slider"
  tabindex="0"
  aria-label="Timeline"
  aria-valuemin={view.timeline?.start}
  aria-valuemax={view.timeline?.end}
  aria-valuenow={view.time}
  aria-valuetext={view.timeline ? day(view.time) : ''}
  onpointerdown={onDown}
  onpointermove={(e) => e.buttons && scrub(e)}
  onkeydown={onKey}
>
  <canvas bind:this={canvas} style:width="{width}px" height="24"></canvas>
  <div class="head" style:left="{fraction * 100}%"></div>
</div>
{#if view.timeline}
  <input
    type="date"
    aria-label="Jump to date"
    value={day(view.time)}
    min={day(view.timeline.start)}
    max={day(view.timeline.end)}
    onchange={jump}
  />
{/if}
<span id="label">
  {view.timeline && view.index >= 0 ? `${day(view.time)} · ${view.index + 1} / ${view.total} · ${view.files} files` : ''}
</span>

<style>
  button {
    font: inherit;
    width: 2.2em;
  }
  #timeline {
    position: relative;
    flex: 1;
    height: 24px;
    touch-action: none;
    cursor: pointer;
    background: #1a2028;
    border-radius: 4px;
  }
  canvas {
    position: absolute;
    inset: 0;
    height: 24px;
  }
  .head {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: #7fd1ae;
  }
</style>
