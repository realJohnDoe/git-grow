<script lang="ts">
  import { MediaQuery } from 'svelte/reactivity'
  import { shades } from '../heat'
  import { quarters, yearPeriod, type Period } from '../timeline'
  import List, { type Row } from './List.svelte'
  import { actions, shown, view } from './state.svelte.ts'
  import { OTHERS_COLOR, PICKED_COLOR, TOP_COLORS, count, headlineText, parentOf, periodText, personColor, rgb, shortPath, subText } from './words.ts'

  /** From this width, Who, where and when show side by side; below it, one list at a time. */
  const wide = new MediaQuery('min-width: 768px')
  /** The quarter under the mouse on the Timeline and its count. */
  let tip = $state('')

  let width = $state(0)
  let canvas = $state<HTMLCanvasElement>()
  let bar = $state<HTMLDivElement>()

  const HEIGHT = 60
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const fraction = $derived(
    view.timeline && view.timeline.end > view.timeline.start
      ? (view.time - view.timeline.start) / (view.timeline.end - view.timeline.start)
      : 0,
  )
  const answer = $derived(shown.answer)
  const top = $derived(shown.top)
  const color = (email: string) => personColor(email, top, view.author?.email)
  // The key shows the shades of the selected person's colour, else of grey.
  const keyShades = $derived(shades(rgb(view.author ? color(view.author.email) : OTHERS_COLOR)).map((c) => `#${c.toString(16).padStart(6, '0')}`))
  const filtered = $derived(view.author !== undefined || view.path !== '' || view.period !== undefined)

  const headline = $derived(answer ? headlineText(answer.headline, { author: view.author, path: view.path, repo: view.repoName, period: view.period }) : '')
  const sub = $derived(answer ? subText(answer.headline, { author: view.author, path: view.path }) : '')

  const years = (list: number[]) => (list.length === 1 ? String(list[0]) : `${list[0]} to ${list[1]}`)
  const bars = (rows: { n: number }[]) => {
    const max = Math.max(1, ...rows.map((r) => r.n))
    return (n: number) => Math.max(n ? 2 : 0, (100 * n) / max)
  }

  const whoRows = $derived.by((): Row[] => {
    if (!answer) return []
    const scale = bars(answer.people.map((p) => ({ n: p.contributions })))
    return answer.people.map((p) => {
      const first = p.first.getUTCFullYear()
      const last = p.last.getUTCFullYear()
      const at = p.place ? `, mostly ${shortPath(p.place, view.path)}` : ''
      return {
        key: p.author.email,
        name: p.author.name,
        sub: years(first === last ? [first] : [first, last]) + at,
        n: p.contributions.toLocaleString('en-US'),
        bar: scale(p.contributions),
        color: color(p.author.email),
        selected: view.author?.email === p.author.email,
        pick: () => actions.pickAuthor(p.author),
      }
    })
  })

  const whereRows = $derived.by((): Row[] => {
    if (!answer) return []
    const scale = bars(answer.places.map((p) => ({ n: p.contributions })))
    const rows: Row[] = answer.places.map((p) => ({
      key: p.path,
      name: shortPath(p.path, view.path) + (p.kind === 'directory' ? '/' : ''),
      sub: view.author
        ? p.kind === 'directory'
          ? count(p.files, 'file')
          : 'file'
        : p.people === 1
          ? `Only ${p.top.name}`
          : `${p.people.toLocaleString('en-US')} people, most by ${p.top.name}`,
      n: p.contributions.toLocaleString('en-US'),
      bar: scale(p.contributions),
      color: view.author ? color(view.author.email) : color(p.top.email),
      selected: false,
      pick: () => actions.pickPath(p.path),
    }))
    if (view.path) {
      const up = parentOf(view.path)
      rows.unshift({ key: '..', name: up ? `Up to ${up}` : 'Up to everything', sub: '', n: '', bar: 0, color: '', selected: false, up: true, pick: () => (up ? actions.pickPath(up) : actions.clearPath()) })
    }
    return rows
  })

  const isYear = (year: number) => {
    const { from, to } = yearPeriod(year)
    return view.period?.from === from && view.period.to === to
  }
  const pickYear = (year: number) => actions.pickPeriod(isYear(year) ? undefined : yearPeriod(year))
  const whenRows = $derived.by((): Row[] => {
    if (!answer) return []
    const scale = bars(answer.years.map((y) => ({ n: y.contributions })))
    return answer.years.map((y) => ({
      key: String(y.year),
      name: String(y.year),
      sub: !y.contributions ? 'No contributions' : view.author ? (y.place ? `Mostly ${shortPath(y.place, view.path)}` : '') : y.people === 1 && y.top ? `Only ${y.top.name}` : `${y.people.toLocaleString('en-US')} people${y.top ? `, most by ${y.top.name}` : ''}`,
      n: y.contributions.toLocaleString('en-US'),
      bar: scale(y.contributions),
      color: view.author ? color(view.author.email) : y.top ? color(y.top.email) : OTHERS_COLOR,
      selected: isYear(y.year),
      pick: () => pickYear(y.year),
    }))
  })

  const lists = $derived({
    who: { rows: whoRows, label: 'Who', empty: 'Nobody contributed here.' },
    where: { rows: whereRows, label: 'Where', empty: 'Nothing is under here.' },
    when: { rows: whenRows, label: 'When', empty: 'No years.' },
  })

  const segments = $derived([
    { id: 'who' as const, label: 'Who', value: view.author?.name ?? 'Everyone', set: view.author !== undefined, clear: actions.clearAuthor },
    { id: 'where' as const, label: 'Where', value: view.path || view.repoName, set: view.path !== '', clear: actions.clearPath },
    { id: 'when' as const, label: 'When', value: view.period ? periodText(view.period).replace(' to ', '–') : 'All time', set: view.period !== undefined, clear: () => actions.pickPeriod(undefined) },
  ])

  // The Timeline: a stack of bars per quarter, one colour per Author of the top three and one for the rest.
  $effect(() => {
    const tl = view.timeline
    const ctx = canvas?.getContext('2d')
    if (!tl || !canvas || !ctx || !width) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = width * dpr
    canvas.height = HEIGHT * dpr
    ctx.scale(dpr, dpr)
    const bars = answer?.bars ?? []
    const span = tl.end - tl.start
    const x = (ms: number) => Math.min(1, Math.max(0, span > 0 ? (ms - tl.start) / span : 0)) * width
    const max = Math.max(1, ...bars.map((b) => b.total))
    const rest = view.author && !top.some((a) => a.email === view.author?.email) ? PICKED_COLOR : OTHERS_COLOR
    const colors = [...TOP_COLORS, rest]
    const scale = (HEIGHT - 4) / max
    for (const b of bars) {
      const from = x(Date.UTC(b.year, (b.quarter - 1) * 3, 1))
      const to = x(Date.UTC(b.year, b.quarter * 3, 1))
      const w = Math.max(1, to - from - 1)
      ctx.fillStyle = '#2a333d'
      if (view.author) ctx.fillRect(from, HEIGHT - 4 - b.total * scale, w, b.total * scale)
      let y = HEIGHT - 2
      b.counts.forEach((n, i) => {
        if (!n) return
        ctx.fillStyle = colors[i] ?? rest
        const h = Math.max(1, n * scale)
        ctx.fillRect(from, y - h, w, h)
        y -= h
      })
    }
  })

  // A year label where there is room for one.
  const ticks = $derived.by(() => {
    const tl = view.timeline
    if (!tl || tl.end <= tl.start || !width) return []
    const first = new Date(tl.start).getUTCFullYear() + 1
    const last = new Date(tl.end).getUTCFullYear()
    const perYear = (width * 365.25 * 86_400_000) / (tl.end - tl.start)
    const step = Math.max(1, Math.ceil(44 / perYear))
    const out: { year: number; left: number }[] = []
    for (let y = first; y <= last; y++) {
      const f = (Date.UTC(y, 0, 1) - tl.start) / (tl.end - tl.start)
      if (y % step === 0 && f > 0.04 && f < 0.96) out.push({ year: y, left: f * 100 })
    }
    return out
  })

  /** How near a pointer must be to an edge of the period to drag that edge, and how far to move before a tap is a drag. */
  const EDGE_PX = 16
  const DRAG_PX = 4
  /** Where a time is on the Timeline, from 0 to 1. */
  const at = (ms: number) => {
    const tl = view.timeline
    return tl && tl.end > tl.start ? Math.min(1, Math.max(0, (ms - tl.start) / (tl.end - tl.start))) : 0
  }
  const edges = $derived(view.period && { from: at(view.period.from) * 100, to: at(view.period.to - 1) * 100 })

  /** The pointer that is down: where it went down, the time its drag starts from, and whether it has moved. */
  let drag: { id: number; x: number; down: number; anchor: number; moved: boolean } | undefined

  function timeAt(x: number) {
    const tl = view.timeline!
    const box = bar!.getBoundingClientRect()
    return tl.start + Math.min(1, Math.max(0, (x - box.left) / box.width)) * (tl.end - tl.start)
  }

  /** The other edge's time, when the pointer is on an edge of the period. */
  function anchorAt(x: number, period: Period) {
    const box = bar!.getBoundingClientRect()
    const off = (ms: number) => Math.abs(x - box.left - at(ms) * box.width)
    const [from, to] = [off(period.from), off(period.to - 1)]
    if (Math.min(from, to) > EDGE_PX) return
    return from < to ? period.to - 1 : period.from
  }

  function onDown(e: PointerEvent) {
    if (!view.timeline || !bar || !e.isPrimary || e.button !== 0) return
    bar.setPointerCapture(e.pointerId)
    const down = timeAt(e.clientX)
    drag = { id: e.pointerId, x: e.clientX, down, anchor: (view.period && anchorAt(e.clientX, view.period)) ?? down, moved: false }
  }

  function hover(x: number) {
    const { from } = quarters(timeAt(x), timeAt(x))
    const date = new Date(from)
    const b = answer?.bars.find((b) => b.year === date.getUTCFullYear() && b.quarter === date.getUTCMonth() / 3 + 1)
    tip = b ? `Q${b.quarter} ${b.year}: ${count(b.counts.reduce((a, n) => a + n, 0), 'contribution')}` : ''
  }

  function onMove(e: PointerEvent) {
    if (view.timeline && e.pointerType === 'mouse') hover(e.clientX)
    if (drag?.id !== e.pointerId) return
    drag.moved ||= Math.abs(e.clientX - drag.x) > DRAG_PX
    if (drag.moved) actions.dragPeriod(quarters(drag.anchor, timeAt(e.clientX)))
  }

  function onUp(e: PointerEvent) {
    if (drag?.id !== e.pointerId) return
    // A drag has selected its period already; this opens its list.
    if (drag.moved) actions.pickPeriod(view.period)
    else pickYear(new Date(drag.down).getUTCFullYear())
    drag = undefined
  }

  // Arrow keys move the end of the period by one Commit.
  function onKey(e: KeyboardEvent) {
    const tl = view.timeline
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0
    if (!tl || !step) return
    e.preventDefault()
    // Back goes past every Commit with the same time, which cannot be shown apart.
    const i = step > 0 ? Math.min(view.total - 1, view.index + 1) : tl.commitAt(tl.timeOf(view.index) - 1)
    actions.moveEnd(tl.timeOf(i))
  }

  function jump(e: Event & { currentTarget: HTMLInputElement }) {
    const ms = Date.parse(e.currentTarget.value)
    if (!Number.isNaN(ms) && view.timeline) actions.moveEnd(ms)
  }
</script>

{#snippet shadeKey()}
  <div class="shades">
    Older {#each keyShades as c (c)}<i style:background={c}></i>{/each} Recent
  </div>
{/snippet}

{#snippet peopleKey()}
  {#if !view.author && top.length}
    <div class="key">
      {#each top as a, i (a.email)}
        <span><i style:background={TOP_COLORS[i]}></i>{a.name}</span>
      {/each}
      <span><i style:background={OTHERS_COLOR}></i>Others</span>
    </div>
  {/if}
{/snippet}

<div id="app" class={{ wide: wide.current }}>
  <div class="head-row">
    <div class="top">
      <select id="repo" aria-label="Repository" value={view.repo} onchange={(e) => actions.openRepo(e.currentTarget.value)}>
        {#each view.repos as repo (repo.name)}
          <option value={repo.name}>{repo.label}</option>
        {/each}
        <option value="">Your own History File…</option>
      </select>
      {#if filtered}
        <button type="button" class="plain" onclick={actions.reset}>Show everything</button>
      {/if}
    </div>

    <div class="words">
      <h1 aria-live="polite">{headline}</h1>
      <p>{sub}</p>
    </div>
  </div>

  <div id="stage">
    <div id="panel" hidden></div>
    {#if !wide.current}{@render shadeKey()}{/if}
  </div>

  <div class="when">
    {#if wide.current}
      <div class="when-head">
        <h2>When</h2>
        <span class="tip">{tip}</span>
        {@render shadeKey()}
        {@render peopleKey()}
      </div>
    {:else}
      {@render peopleKey()}
    {/if}

    <div class="time">
      <button type="button" class="play" onclick={actions.toggle} aria-label={view.playing ? 'Pause' : 'Play'} disabled={!view.timeline}>
        {view.playing ? '⏸' : '▶'}
      </button>
      <div class="line">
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
          aria-valuetext={!view.timeline ? '' : view.period ? `${day(view.period.from)} to ${day(view.time)}` : day(view.time)}
          onpointerdown={onDown}
          onpointermove={onMove}
          onpointerup={onUp}
          onpointercancel={() => (drag = undefined)}
          onpointerleave={() => (tip = '')}
          onkeydown={onKey}
        >
          <canvas bind:this={canvas} style:width="{width}px" style:height="{HEIGHT}px"></canvas>
          {#if edges}
            <div class="veil" style:left="0" style:width="{edges.from}%"></div>
            <div class="veil" style:left="{edges.to}%" style:right="0"></div>
            <div class="head" style:left="{edges.from}%"></div>
          {/if}
          <div class="head" style:left="{fraction * 100}%"></div>
        </div>
        <div class="ticks" aria-hidden="true">
          {#each ticks as t (t.year)}<span style:left="{t.left}%">{t.year}</span>{/each}
        </div>
      </div>
    </div>
    <div class="date">
      {#if view.timeline}
        <input type="date" aria-label="Jump to date" value={day(view.time)} min={day(view.timeline.start)} max={day(view.timeline.end)} onchange={jump} />
      {/if}
      <span id="label">
        {view.timeline && view.index >= 0 ? `${day(view.time)} · ${view.index + 1} / ${view.total} · ${view.files} files` : ''}
      </span>
    </div>
  </div>

  {#if !wide.current}
    <div class="segs">
      {#each segments as s (s.id)}
        <div class={["seg", view.tab === s.id && "on"]}>
          <button type="button" class="open" aria-pressed={view.tab === s.id} onclick={() => (view.tab = s.id)}>
            <span class="label">{s.label}</span>
            <span class={["value", s.set && "set"]}>{s.value}</span>
          </button>
          {#if s.set}
            <button type="button" class="clear" aria-label="Clear {s.label.toLowerCase()}" onclick={s.clear}>
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke="currentColor" stroke-width="1.8" /></svg>
            </button>
          {/if}
        </div>
      {/each}
    </div>
  {/if}

  <div class="lists">
    {#if wide.current}
      {#each [lists.who, lists.where] as l (l.label)}
        <section>
          <h2>{l.label}</h2>
          <List {...l} />
        </section>
      {/each}
    {:else}
      {#key view.tab}
        <List {...lists[view.tab]} />
      {/key}
    {/if}
  </div>
</div>

<style>
  #app {
    height: 100dvh;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-family: system-ui, sans-serif;
    color: #f2f6fa;
  }
  #app > * {
    min-width: 0;
  }
  button,
  select,
  input {
    font: inherit;
  }
  .top {
    flex: none;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    padding: 10px 16px 0;
  }
  select,
  .plain {
    height: 44px;
    min-width: 0;
    padding: 0 8px;
    border: 1px solid #2f3b48;
    border-radius: 6px;
    background: #161d25;
    color: #f2f6fa;
    font-size: 15px;
    font-weight: 600;
  }
  .plain {
    flex: none;
    padding: 0 14px;
    background: transparent;
    font-size: 14px;
    font-weight: 400;
    cursor: pointer;
  }
  .words {
    flex: none;
    min-height: 82px;
    padding: 12px 16px 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  h1 {
    margin: 0;
    font-size: 20px;
    line-height: 25px;
    font-weight: 600;
    text-wrap: pretty;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0;
    font-size: 14px;
    line-height: 19px;
    color: #c3ceda;
  }
  #stage {
    flex: none;
    position: relative;
    height: clamp(220px, 36dvh, 420px);
    overflow: hidden;
  }
  #stage :global(canvas) {
    position: absolute;
    inset: 0;
    display: block;
  }
  #panel {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 4px;
    padding: 6px 10px;
    border-radius: 6px;
    background: #1b222acc;
    font-size: 13px;
    white-space: pre-line;
    overflow-wrap: anywhere;
    pointer-events: none;
  }
  #panel[hidden] {
    display: none;
  }
  .shades {
    position: absolute;
    z-index: 1;
    right: 16px;
    bottom: 2px;
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 13px;
    color: #a9b7c6;
    pointer-events: none;
  }
  .key {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    padding: 0 16px 8px;
    font-size: 13px;
    color: #a9b7c6;
  }
  .key span {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .key i,
  .shades i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
  }
  .time {
    flex: none;
    display: flex;
    align-items: flex-start;
    gap: 12px;
    padding: 0 16px;
  }
  .play {
    flex: none;
    width: 44px;
    height: 44px;
    margin-top: 8px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: #f2f6fa;
    color: #0c0f13;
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
    height: 60px;
    touch-action: none;
    cursor: ew-resize;
    border-bottom: 1px solid #3a4756;
  }
  canvas {
    position: absolute;
    inset: 0;
  }
  .veil {
    position: absolute;
    top: 0;
    bottom: 0;
    background: #0c0f13b3;
    pointer-events: none;
  }
  .head {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 3px;
    margin-left: -1px;
    border-radius: 2px;
    background: #7fd1ae;
    pointer-events: none;
  }
  .ticks {
    position: relative;
    height: 20px;
    font-size: 13px;
    line-height: 20px;
    color: #a9b7c6;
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
    padding: 0 16px 6px;
    font-size: 13px;
    color: #a9b7c6;
  }
  .date input {
    height: 44px;
    box-sizing: border-box;
    padding: 0 8px;
    border: 1px solid #2f3b48;
    border-radius: 6px;
    background: #161d25;
    color: #f2f6fa;
    color-scheme: dark;
  }
  #label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .segs {
    flex: none;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    border-top: 1px solid #2f3b48;
    border-bottom: 1px solid #2f3b48;
  }
  .seg {
    display: flex;
    min-width: 0;
    box-shadow: inset 0 -3px 0 transparent;
  }
  .seg.on {
    background: #161d25;
    box-shadow: inset 0 -3px 0 #f2f6fa;
  }
  .open {
    flex: 1;
    min-width: 0;
    height: 58px;
    padding: 0 0 0 16px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1px;
    border: 0;
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .label {
    font-size: 13px;
    color: #a9b7c6;
  }
  .value {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 15px;
    font-weight: 600;
    color: #c3ceda;
  }
  .value.set {
    color: #f2f6fa;
  }
  .clear {
    flex: none;
    width: 32px;
    height: 58px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0;
    background: transparent;
    color: #c3ceda;
    cursor: pointer;
  }
  .lists {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .head-row,
  .when {
    display: contents;
  }
  .wide {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-areas: 'head head' 'tree tree' 'who where' 'when when';
    grid-template-rows: auto clamp(360px, 60dvh, 560px) 420px auto;
    align-content: start;
    gap: 14px 16px;
    box-sizing: border-box;
    padding: 16px 24px 20px;
  }
  #app.wide {
    display: grid;
    overflow: hidden auto;
  }
  .wide .head-row {
    grid-area: head;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px 24px;
  }
  .wide .top {
    display: contents;
  }
  .wide .words {
    order: 1;
    flex: 1 1 320px;
    min-width: 0;
    min-height: 58px;
    justify-content: center;
    gap: 2px;
    padding: 0;
  }
  .wide .plain {
    order: 2;
  }
  .wide h1 {
    font-size: 26px;
    line-height: 32px;
  }
  .wide #stage {
    grid-area: tree;
    height: auto;
  }
  .wide .lists {
    display: contents;
  }
  section {
    grid-area: who;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: 1px solid #1d2630;
    border-radius: 8px;
  }
  /* Narrower than on a phone, to leave room for the names. */
  section :global(.track) {
    width: 36px;
  }
  section :global(.n) {
    width: auto;
    min-width: 40px;
  }
  section + section {
    grid-area: where;
  }
  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
  }
  section h2 {
    flex: none;
    padding: 12px 16px;
    border-bottom: 1px solid #2f3b48;
  }
  .wide .when {
    grid-area: when;
    display: block;
    min-width: 0;
  }
  .when-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 24px;
    padding-bottom: 6px;
  }
  .tip {
    flex: 1;
    min-width: 160px;
    font-size: 14px;
    color: #c3ceda;
  }
  .when-head .shades {
    position: static;
  }
  .when-head .key,
  .wide .time,
  .wide .date {
    padding: 0;
  }
  @media (min-width: 1280px) {
    .wide {
      grid-template-columns: minmax(0, 1fr) 320px 320px;
      grid-template-areas: 'head head head' 'tree who where' 'when when when';
      grid-template-rows: auto minmax(400px, 1fr) auto;
    }
  }
  button:focus-visible,
  select:focus-visible,
  input:focus-visible,
  #timeline:focus-visible {
    outline: 2px solid #f2f6fa;
    outline-offset: -2px;
  }
</style>
