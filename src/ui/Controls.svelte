<script lang="ts">
  import { tick } from 'svelte'
  import { MediaQuery } from 'svelte/reactivity'
  import { shades } from '../heat'
  import type { Level } from '../sheet'
  import { barMonths } from '../timeline'
  import List, { cross, type Row } from './List.svelte'
  import Name from './Name.svelte'
  import OwnRepo from './OwnRepo.svelte'
  import { sheet } from './sheet.svelte.ts'
  import { actions, shown, view } from './state.svelte.ts'
  import { colorFor, count, headlineText, nameAndEmail, namePieces, parentOf, rgb, shortPath, slotLines, subText } from './words.ts'

  /** From this width, Who and Where show side by side; below it, one of them at a time. */
  const wide = new MediaQuery('min-width: 768px')
  /** The bar under the mouse on the Timeline and its count. */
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
  /** How many months a bar covers. */
  const months = $derived(view.timeline ? barMonths(view.timeline) : 3)
  const answer = $derived(shown.answer)
  const anySelected = $derived(view.author !== undefined || view.path !== '')
  // The key shows the shades of what the tree is in.
  const keyShades = $derived(shades(rgb(colorFor(anySelected))).map((c) => `#${c.toString(16).padStart(6, '0')}`))
  const filtered = $derived(view.author !== undefined || view.path !== '' || view.period !== undefined)

  // Another repository loading over the one shown says so only once it is slow, so that a small one doesn't make the page flash.
  const switching = $derived(answer !== undefined && view.loading !== undefined)
  let slow = $state(false)
  $effect(() => {
    if (!switching) return
    const timer = setTimeout(() => (slow = true), 300)
    return () => {
      clearTimeout(timer)
      slow = false
    }
  })
  const coming = $derived(slow ? view.loading : undefined)
  const loading = $derived(answer ? coming : view.loading)

  const headline = $derived(
    loading
      ? `Loading ${loading}…`
      : answer
        ? headlineText(answer.headline, { author: view.author, path: view.path, repo: view.repoName, period: view.period })
        : 'No repository loaded',
  )
  const sub = $derived(coming ? `Showing ${view.repoName} until then.` : answer ? subText(answer.headline, { author: view.author, path: view.path }) : '')

  const slots = $derived.by((): ReturnType<typeof slotLines> | undefined => {
    if (!answer || wide.current) return
    if (coming) return [headline, [{ text: sub }], []]
    return slotLines(answer.headline, { author: view.author, path: view.path, repo: view.repoName, period: view.period })
  })

  const years = (list: number[]) => (list.length === 1 ? String(list[0]) : `${list[0]} to ${list[1]}`)
  /** The length of a row's bar: its Heat, which the rows are sorted by, next to the highest. */
  const bars = (rows: { heat: number }[]) => {
    const max = rows[0]?.heat || 1
    return (heat: number) => Math.max(2, (100 * heat) / max)
  }

  const whoRows = $derived.by((): Row[] => {
    if (!answer) return []
    const scale = bars(answer.people)
    return answer.people.map((p) => {
      const first = p.first.getUTCFullYear()
      const last = p.last.getUTCFullYear()
      const at = p.place ? `, mostly ${shortPath(p.place, view.path)}` : ''
      const { name, email } = nameAndEmail(p.author.name)
      return {
        key: p.author.email,
        name,
        sub: email ?? years(first === last ? [first] : [first, last]) + at,
        n: p.contributions.toLocaleString('en-US'),
        bar: scale(p.heat),
        color: colorFor(view.author?.email === p.author.email),
        selected: view.author?.email === p.author.email,
        pick: () => actions.pickAuthor(p.author),
      }
    })
  })

  const whereRows = $derived.by((): Row[] => {
    if (!answer) return []
    const scale = bars(answer.places)
    // A name with an email is long, so the number of people makes way for it.
    const recent = (people: number, by: string) =>
      people === 1 ? 'Only ' : namePieces(by).length > 1 ? 'Lately ' : `${people.toLocaleString('en-US')} people, lately `
    const rows: Row[] = answer.places.map((p) => ({
      key: p.path,
      name: shortPath(p.path, view.path) + (p.kind === 'directory' ? '/' : ''),
      sub: view.author
        ? p.kind === 'directory'
          ? count(p.files, 'file')
          : 'file'
        : recent(p.people, p.top.name),
      by: view.author ? undefined : p.top.name,
      n: p.contributions.toLocaleString('en-US'),
      bar: scale(p.heat),
      color: colorFor(anySelected),
      selected: false,
      pick: () => actions.pickPath(p.path),
    }))
    if (view.path) {
      const up = parentOf(view.path)
      rows.unshift({ key: '..', name: up ? `Up to ${up}` : 'Up to everything', sub: '', n: '', bar: 0, color: '', selected: false, up: true, pick: () => (up ? actions.pickPath(up) : actions.clearPath()) })
    }
    return rows
  })

  const lists = $derived({
    where: { rows: whereRows, label: 'Where', empty: answer ? 'Nothing is under here.' : '', find: 'Find a file or directory', base: view.path, landed: shown.landed },
    who: { rows: whoRows, label: 'Who', empty: answer ? 'Nobody contributed here.' : '', find: 'Find a person' },
  })

  const segments = $derived([
    { id: 'where' as const, label: 'Where', value: view.path || view.repoName, set: view.path !== '', clear: actions.clearPath },
    { id: 'who' as const, label: 'Who', value: view.author?.name ?? 'Everyone', set: view.author !== undefined, clear: actions.clearAuthor },
  ])

  // On a phone, the lists are in a sheet pulled up over the tree.
  let page = $state<HTMLElement>()
  let panel = $state<HTMLElement>()
  let handle = $state<HTMLElement>()
  let listing = $state<HTMLElement>()
  let opener = $state<HTMLButtonElement>()
  const down = $derived(!wide.current && sheet.level === 'down')
  /** Nothing of the tree is in view. */
  const buried = $derived(!wide.current && sheet.level === 'full')
  const lifted = (px: number) => (wide.current || !px ? undefined : `translateY(${-px}px)`)

  $effect(() => {
    const cover = wide.current ? 0 : sheet.cover
    if (cover !== undefined) view.covered = cover
  })

  /** On a screen so low that the page scrolls, the sheet lines up with the end of the page. */
  function toEnd() {
    if (page) page.scrollTop = page.scrollHeight
  }

  async function moveSheet(to: Level) {
    const focused = document.activeElement
    const [inPanel, inLists] = [panel?.contains(focused), listing?.contains(focused)]
    toEnd()
    sheet.go(to)
    if (to !== 'down') return
    // The button for the full height goes, and the lists can no longer hold the focus.
    await tick()
    if (inLists || (inPanel && document.activeElement === document.body)) opener?.focus({ preventScroll: true })
  }

  function pickTab(tab: typeof view.tab) {
    view.tab = tab
    if (down) void moveSheet('half')
  }

  function toggleSearch() {
    sheet.finding = !sheet.finding
    // The field needs room above the on-screen keyboard.
    if (sheet.finding) void moveSheet('full')
  }

  function onEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || wide.current || down) return
    // A search is emptied or closed first, and the menus, the dialog and the date field have an Escape of their own.
    if (e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && (e.target.value || e.target.closest('.find')))) return
    if (document.querySelector('dialog[open], :popover-open')) return
    void moveSheet('down')
  }

  /** Takes hold of the sheet where it is, which can be on its way to a height. */
  function grab(at: { y: number; t: number }) {
    toEnd()
    sheet.grab(at, sheet.screen - panel!.getBoundingClientRect().top)
  }

  // The bar with the tabs drags the sheet, but a tap on it is still a tap.
  let held: { id: number; y: number; t: number; moved: boolean } | undefined
  let slid = false

  function onBarDown(e: PointerEvent) {
    if (e.isPrimary && e.button === 0) held = { id: e.pointerId, y: e.clientY, t: e.timeStamp, moved: false }
  }

  function onBarMove(e: PointerEvent) {
    if (held?.id !== e.pointerId) return
    if (!held.moved) {
      if (Math.abs(e.clientY - held.y) < 6) return
      held.moved = true
      handle?.setPointerCapture(e.pointerId)
      grab(held)
    }
    sheet.drag({ y: e.clientY, t: e.timeStamp })
  }

  function onBarUp(e: PointerEvent) {
    if (held?.id !== e.pointerId) return
    if (held.moved) {
      void moveSheet(sheet.landing(e.timeStamp))
      // The click that may end a drag comes before the timeout.
      slid = true
      setTimeout(() => (slid = false))
    }
    held = undefined
  }

  function onBarClick(e: MouseEvent) {
    if (slid) e.stopPropagation()
  }

  // A swipe in a list scrolls it. Only one down from its top moves the sheet.
  $effect(() => {
    const el = listing
    if (!el || wide.current) return
    let pulling = false
    const onStart = (e: TouchEvent) => {
      if (pulling || e.touches.length > 1) return
      const { identifier, clientX: x, clientY: y } = e.touches[0]!
      if ((e.target as Element).closest('.list')?.scrollTop) return
      const start = { y, t: e.timeStamp }
      const over = new AbortController()
      const { signal } = over
      const onSwipe = (e: TouchEvent) => {
        const touch = [...e.touches].find((t) => t.identifier === identifier)
        if (!touch) return
        if (!pulling) {
          const [dx, dy] = [touch.clientX - x, touch.clientY - y]
          if (!dx && !dy) return
          // Decided on the first move, as the browser scrolls from then on.
          if (dy <= Math.abs(dx) || !e.cancelable) return over.abort()
          pulling = true
          grab(start)
        }
        e.preventDefault()
        sheet.drag({ y: touch.clientY, t: e.timeStamp })
      }
      const onEnd = (e: TouchEvent) => {
        if ([...e.touches].some((t) => t.identifier === identifier)) return
        over.abort()
        if (pulling) void moveSheet(sheet.landing(e.timeStamp))
        pulling = false
      }
      // On what was touched, which still gets them when the list drops that row meanwhile, as it can while playing.
      e.target!.addEventListener('touchmove', onSwipe as EventListener, { passive: false, signal })
      e.target!.addEventListener('touchend', onEnd as EventListener, { signal })
      e.target!.addEventListener('touchcancel', onEnd as EventListener, { signal })
    }
    // Not passive, or the browser would not wait for the first move.
    el.addEventListener('touchstart', onStart, { passive: false })
    return () => el.removeEventListener('touchstart', onStart)
  })

  // The Timeline: a bar per quarter, or per month in a young repository.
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
    const max = Math.max(1, ...bars.map((b) => b.count))
    const scale = (HEIGHT - 4) / max
    ctx.fillStyle = colorFor(anySelected)
    for (const b of bars) {
      if (!b.count) continue
      const from = x(b.from)
      const w = Math.max(1, x(b.to) - from - 1)
      const h = Math.max(1, b.count * scale)
      ctx.fillRect(from, HEIGHT - 2 - h, w, h)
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
    actions.moveEnd(timeAt(e.clientX))
  }

  function hover(x: number) {
    const time = timeAt(x)
    const b = answer?.bars.find((b) => b.from <= time && time < b.to)
    tip = b ? `${barName(b.from)}: ${count(b.count, 'contribution')}` : ''
  }

  function onMove(e: PointerEvent) {
    if (view.timeline && e.pointerType === 'mouse') hover(e.clientX)
    if (dragging === e.pointerId) actions.moveEnd(timeAt(e.clientX))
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
    // The end is the last millisecond of the chosen UTC day, so that its Commits are included.
    // It stays in that day, so the date field keeps showing it.
    if (!Number.isNaN(ms) && view.timeline) actions.moveEnd(ms + 86_400_000 - 1)
  }
</script>

{#snippet line(parts: import('./words.ts').Part[])}
  <span class="slot" aria-hidden="true">
    {#each parts as p, i (i)}{#if p.name}<Name text={p.text} flat />{:else}<span>{p.text}</span>{/if}{/each}
  </span>
{/snippet}

{#snippet reset(label: string)}
  {#if filtered}
    <button type="button" class="plain" onclick={actions.reset}>{label}</button>
  {/if}
{/snippet}

{#snippet chevrons(d: string)}
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path {d} /></svg>
{/snippet}

{#snippet shadeKey(lift?: string)}
  <div class="shades" style:transform={lift}>
    Older {#each keyShades as c (c)}<i style:background={c}></i>{/each} Recent
  </div>
{/snippet}

<svelte:window onkeydowncapture={onEscape} onpointermove={onBarMove} onpointerup={onBarUp} onpointercancel={onBarUp} />

<div
  id="app"
  class={{ wide: wide.current, gliding: sheet.gliding, raised: !wide.current && !down }}
  aria-busy={coming !== undefined}
  bind:this={page}
  bind:clientHeight={sheet.screen}
  style:padding-bottom={wide.current ? undefined : `${sheet.bar}px`}
>
  <div class="head-row">
    {#if wide.current}
      <p class="intro">
        <strong>git-grow</strong>
        Watch a repository grow, and see who worked where and when.
      </p>
    {/if}

    <div class="top">
      {#if !wide.current}<strong class="name">git-grow</strong>{/if}
      <select id="repo" aria-label="Repository" value={view.loading ?? view.repo} onchange={(e) => actions.openRepo(e.currentTarget.value)}>
        {#each view.repos as repo (repo.name)}
          <option value={repo.name}>{repo.label}</option>
        {/each}
        {#if !view.repo}
          <option value="">{view.timeline ? view.repoName : 'Choose a repository'}</option>
        {/if}
      </select>
      <!-- "Show all" comes before the "⋯" button on a phone, and after "Open your own repo" otherwise. -->
      {#if !wide.current}{@render reset('Show all')}{/if}
      <OwnRepo phone={!wide.current} />
      {#if wide.current}{@render reset('Show everything')}{/if}
    </div>

    <div class="words">
      {#if wide.current}
        <h1 aria-live="polite">{headline}</h1>
        <p>{sub}</p>
      {:else}
        <!-- One line each, so that the lists stay put. A screen reader gets the sentences. -->
        <h1 aria-live="polite">
          <span class="slot" aria-hidden="true">{slots?.[0] ?? headline}</span>
          <span class="spoken">{headline}</span>
        </h1>
        <p>{@render line(slots?.[1] ?? [])}<span class="spoken">{sub}</span></p>
        <p>{@render line(slots?.[2] ?? [])}</p>
      {/if}
      <!-- Always in the page, so that a screen reader announces what appears in it. -->
      <div role="alert">
        {#if view.error}
          {@const { name, own } = view.error}
          <div class="error">
            {#if own}
              <p><strong>{name}</strong> is not a History File. Make one with the git-grow CLI, then open it again.</p>
            {:else}
              <p>Could not load <strong>{name}</strong>. Check your connection and try again.</p>
              <button type="button" onclick={() => actions.openRepo(name)}>Try again</button>
            {/if}
            <button type="button" onclick={() => (view.error = undefined)}>Dismiss</button>
          </div>
        {/if}
      </div>
    </div>
  </div>

  <div id="stage" bind:clientHeight={sheet.stage} inert={buried}>
    <div id="panel" hidden style:transform={lifted(sheet.push)}></div>
    {#if view.up}
      <button type="button" class="whole up" onclick={() => actions.pickPath(view.up)}>↑ {view.up.split('/').pop()}</button>
    {/if}
    {#if view.moved || view.path}
      <button type="button" class="whole" onclick={actions.showTree}>Whole tree</button>
    {/if}
    {#if !wide.current}{@render shadeKey(lifted(sheet.push))}{/if}
  </div>

  <div class="when" bind:offsetHeight={sheet.when} style:transform={lifted(sheet.push)}>
    {#if wide.current}
      <div class="when-head">
        <h2>When</h2>
        <span class="tip">{tip}</span>
        {@render shadeKey()}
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
          onpointerup={() => (dragging = undefined)}
          onpointercancel={() => (dragging = undefined)}
          onpointerleave={() => (tip = '')}
          onkeydown={onKey}
        >
          <canvas bind:this={canvas} style:width="{width}px" style:height="{HEIGHT}px"></canvas>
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
        <input type="date" aria-label="Jump to date" value={day(view.time)} min={day(view.timeline.start)} max={day(view.timeline.end)} onchange={jump} />
      {/if}
      <span id="label">
        {view.timeline && view.index >= 0 ? `Commit ${view.index + 1} / ${view.total} · ${view.files} files` : ''}
      </span>
    </div>
  </div>

  <div class="sheet" bind:this={panel} style:transform={lifted(sheet.seen)}>
    {#if !wide.current}
      <!-- What dragging does, the buttons in it do too. -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <div class="bar" bind:this={handle} bind:offsetHeight={sheet.bar} onpointerdown={onBarDown} onclickcapture={onBarClick}>
        <div class="segs">
          {#each segments as s (s.id)}
            <div class={["seg", view.tab === s.id && "on"]}>
              <button type="button" class="open" aria-pressed={view.tab === s.id} onclick={() => pickTab(s.id)}>
                <span class="label">{s.label}</span>
                <span class={["value", s.set && "set"]}><Name text={s.value} /></span>
              </button>
              {#if s.set}
                <button type="button" class="clear" aria-label="Clear {s.label.toLowerCase()}" onclick={s.clear}>
                  {@render cross()}
                </button>
              {/if}
            </div>
          {/each}
          {#if !down}
            {#if sheet.searchable}
              <button type="button" class="level find" id="find" aria-label="Search {view.tab === 'who' ? 'people' : 'files and directories'}" aria-expanded={sheet.finding} aria-controls="lists" onclick={toggleSearch}>
                <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="7.5" cy="7.5" r="5" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M11.5 11.5L16 16" stroke="currentColor" stroke-width="1.8" /></svg>
              </button>
            {/if}
            <button type="button" class="level" aria-label="Full height" aria-pressed={buried} onclick={() => moveSheet(buried ? 'half' : 'full')}>
              {@render chevrons(buried ? 'M4 2l5 5 5-5M4 16l5-5 5 5' : 'M4 7l5-5 5 5M4 11l5 5 5-5')}
            </button>
          {/if}
          <button type="button" class="level" bind:this={opener} aria-label="Lists" aria-expanded={!down} aria-controls="lists" onclick={() => moveSheet(down ? 'half' : 'down')}>
            {@render chevrons(down ? 'M3 12l6-6 6 6' : 'M3 6l6 6 6-6')}
          </button>
        </div>
      </div>
    {/if}

    <div
      id="lists"
      class="lists"
      bind:this={listing}
      inert={down && !sheet.moving}
      style:height={wide.current ? undefined : `${sheet.room}px`}
      onfocusin={(e) => {
        // A search needs room above the on-screen keyboard.
        if (!wide.current && sheet.level === 'half' && e.target instanceof HTMLInputElement) moveSheet('full')
      }}
    >
      <!-- Another repository has other rows. -->
      {#key shown.opened}
        {#if wide.current}
          {#each segments as s (s.id)}
            <section>
              <List {...lists[s.id]} titled selection={s.set ? s : undefined} />
            </section>
          {/each}
        {:else}
          {#key view.tab}
            <List {...lists[view.tab]} fold />
          {/key}
        {/if}
      {/key}
    </div>
  </div>
</div>

<style>
  #app {
    box-sizing: border-box;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    /* A phone on its side has no room for everything above the sheet, so the page scrolls. */
    overflow: hidden auto;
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
  /* The name and three controls share a row on a phone, and the menu takes what is left. */
  #app:not(.wide) .plain {
    padding: 0 10px;
  }
  #app:not(.wide) select {
    flex: 1;
  }
  .name {
    flex: none;
    font-size: 13px;
  }
  .intro {
    flex: none;
    font-size: 13px;
    line-height: 18px;
    color: #a9b7c6;
  }
  .intro strong {
    margin-right: 4px;
    color: #f2f6fa;
  }
  .top {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 16px 0;
  }
  select,
  .plain,
  .whole {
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
    margin-left: auto;
    padding: 0 14px;
    background: transparent;
    font-size: 14px;
    font-weight: 400;
    cursor: pointer;
  }
  .whole {
    position: absolute;
    z-index: 1;
    top: 8px;
    right: 8px;
    padding: 0 14px;
    font-size: 14px;
    font-weight: 400;
    cursor: pointer;
  }
  .up {
    right: auto;
    left: 8px;
    max-width: 45%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
  /* Keeps its height when empty. */
  .slot {
    display: flex;
    height: 1lh;
    overflow: hidden;
    white-space: pre;
  }
  .spoken {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .error {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border: 1px solid #c9665f;
    border-radius: 6px;
    overflow-wrap: anywhere;
  }
  .error p {
    flex: 1 1 240px;
  }
  .error button {
    height: 44px;
    padding: 0 14px;
    border: 1px solid #2f3b48;
    border-radius: 6px;
    background: transparent;
    color: #f2f6fa;
    font-size: 14px;
    cursor: pointer;
  }
  #stage {
    position: relative;
    flex: 1 0 180px;
    overflow: hidden;
  }
  #app[aria-busy='true'] #stage {
    opacity: 0.5;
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
    background: #1b222a;
    /* Above the canvas, which main.ts appends after it. */
    z-index: 1;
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
  /* On a phone the colour key shares the panel's corner. */
  #panel:not([hidden]) ~ .shades {
    display: none;
  }
  .shades i {
    flex: none;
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
    display: flex;
    align-items: center;
    justify-content: center;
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
    right: 0;
    background: #0c0f13b3;
    pointer-events: none;
  }
  .head {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    border-radius: 1px;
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
  /* The sheet and what it pushes up move by transforms only, so that nothing is laid out meanwhile, least of all the tree's canvas. */
  #app:not(.wide) .sheet {
    position: fixed;
    z-index: 3;
    top: 100dvh;
    left: 0;
    right: 0;
    border-radius: 14px 14px 0 0;
    background: #0c0f13;
    box-shadow: 0 -6px 20px #0008;
  }
  /* Above the canvas, and under the sheet. */
  #app:not(.wide) .when {
    position: relative;
    z-index: 2;
    flex: none;
    background: #0c0f13;
  }
  .gliding:not(.wide) :is(.sheet, .when, #panel, .shades) {
    transition: transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  #app.raised {
    overflow: hidden;
  }
  .bar {
    border-top: 1px solid #2f3b48;
    border-radius: inherit;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  /* The grip. */
  .bar::before {
    content: '';
    display: block;
    width: 40px;
    height: 4px;
    margin: 0 auto;
    border: solid transparent;
    border-width: 6px 0;
    border-radius: 8px;
    background: #6c7c8d content-box;
  }
  .level {
    flex: none;
    width: 48px;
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
  .level.find {
    width: 44px;
  }
  .segs {
    display: flex;
    border-bottom: 1px solid #2f3b48;
  }
  .seg {
    flex: 1 1 0;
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
    /* The height stays bounded, so the list draws only the rows in view. */
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .lists[inert] {
    visibility: hidden;
  }
  /* A pull down from the top of a list must not reload the page. */
  .lists :global(.list) {
    overscroll-behavior: contain;
  }
  .head-row,
  .wide .sheet {
    display: contents;
  }
  .wide {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-areas: 'head head' 'tree tree' 'when when' 'where who';
    grid-template-rows: auto clamp(200px, 50dvh, 560px) auto 420px;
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
  .wide .intro {
    order: -1;
    flex-basis: 100%;
    margin-bottom: -4px;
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
    margin-left: 0;
  }
  /* Holds its line while loading, so that the headline stays put when the answer arrives. */
  .wide .words > p {
    min-height: 1lh;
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
    grid-area: where;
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
    width: 44px;
  }
  section + section {
    grid-area: who;
  }
  h2 {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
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
  .wide .time,
  .wide .date {
    padding: 0;
  }
  @media (min-width: 1280px) {
    .wide {
      grid-template-columns: minmax(0, 1fr) 352px 352px;
      grid-template-areas: 'head head head' 'tree where who' 'when when when';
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
