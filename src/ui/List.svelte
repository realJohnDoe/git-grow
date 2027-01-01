<script lang="ts" module>
  export { cross }

  export interface Row {
    key: string
    name: string
    sub: string
    /** What ends the sub line, cut short before the rest of it, as an Author's name. */
    by?: string
    /** What a screen reader says in place of the row's content. A row that leads up has none. */
    label?: string
    /** The sub line is a Path, whose end says more than its start. */
    path?: boolean
    /** The Contributions, shown at the end, and the bar for the Heat, from 0 to 100. */
    n: string
    bar: number
    color: string
    selected: boolean
    /** A row that leads back up, drawn with an arrow and no bar. */
    up?: boolean
    /** Listed after the others, under a heading. */
    bot?: boolean
    pick(): void
  }
</script>

<script lang="ts">
  import { onDestroy, tick, untrack } from 'svelte'
  import { DURATION } from '../effects'
  import Name from './Name.svelte'
  import { sheet } from './sheet.svelte.ts'
  import { view } from './state.svelte.ts'
  import { type Held, keepOrder, matching, touches } from './words.ts'

  let {
    rows,
    label,
    empty,
    find,
    onsearch,
    found: elsewhere,
    base = '',
    titled = false,
    selection,
    landed,
    fold = false,
  }: {
    rows: Row[]
    label: string
    empty: string
    /** The label of the field that searches the names. */
    find: string
    /** Where the field searches more than the rows: gets its text, for `found` to be the rows to show while there is one. */
    onsearch?: (text: string) => void
    found?: Row[]
    /** What the rows are under: when it changes, they are other rows, shown from the top. */
    base?: string
    /** Shows the label as a heading. */
    titled?: boolean
    /** What is selected in this list, shown beside the heading with a button that clears it. */
    selection?: { value: string; clear(): void }
    /** For rows keyed by Path: what just changed, and when. Those rows flash. */
    landed?: { paths: readonly string[]; at: number }
    /** On a phone, the field of a long list opens with the button in the sheet's bar, as its room is for rows. */
    fold?: boolean
  } = $props()

  /** Rows are a fixed height, so only the ones in view are in the DOM: a repository can have thousands of Authors. */
  const ROW = 48
  /** The height of the heading above the bots. */
  const HEADING = 36
  let box = $state<HTMLDivElement>()
  let none = $state<HTMLParagraphElement>()
  let top = $state(0)
  let height = $state(300)
  let focused = $state(false)
  /** The key of the row the keyboard is on, so that it stays on it when the order changes. */
  let chosen = $state<string>()
  let query = $state('')
  let field = $state<HTMLInputElement>()

  /** The field shows by all the rows, not those found, and stays while it holds a text. Where there is more than the rows, a short list has one too. */
  const searchable = $derived((onsearch ? rows.some((r) => !r.up) : rows.length > 20) || query !== '')
  const fielded = $derived(searchable && (!fold || sheet.finding))
  // A row is picked by where it is, so the order is kept under a mouse and under a pointer that is down.
  let over = $state(false)
  let pressed = $state(false)
  let release: ReturnType<typeof setTimeout> | undefined

  function press() {
    clearTimeout(release)
    pressed = true
  }

  function lift() {
    if (!pressed) return
    clearTimeout(release)
    // A while later, as the click of a tap can come after the pointer is up.
    release = setTimeout(() => (pressed = false), 300)
  }

  // A list that goes away does not say that the mouse left.
  $effect(() => {
    if (!box) over = false
  })

  /** The rows as last shown, what they were sorted for, and when. */
  let kept: { for: string; at: number; rows: Held<Row>[] } = { for: '', at: 0, rows: [] }
  const ordered = $derived.by(() => {
    const current = (query && elsewhere) || rows
    // A selection or a search sorts at once; while playing, the order otherwise changes at most once a second.
    // So does the row that leads up, which comes and goes with the tree.
    const sortedFor = JSON.stringify([view.author?.email, view.path, query, current[0]?.up])
    const now = performance.now()
    const due = !over && !pressed && (!view.playing || now - kept.at >= 1000)
    if (due || sortedFor !== kept.for) kept = { for: sortedFor, at: now, rows: current }
    else kept.rows = keepOrder(kept.rows, current)
    return kept.rows
  })
  const found = $derived(onsearch ? ordered : matching(ordered, query))
  const missed = $derived(query !== '' && found.every((r) => r.up))

  /** The place of the first bot, below the heading. */
  const bots = $derived(found.findIndex((r) => r.bot))
  const topOf = (i: number) => i * ROW + (bots >= 0 && i >= bots ? HEADING : 0)

  const marked = $derived(found.findIndex((r) => r.selected))
  const at = $derived(found.findIndex((r) => r.key === chosen))
  const active = $derived(Math.min(found.length - 1, at >= 0 ? at : Math.max(0, marked)))

  $effect(() => {
    if (focused && at < 0) chosen = found[active]?.key
  })
  const first = $derived(Math.max(0, Math.floor(top / ROW) - 4))
  const last = $derived(Math.min(found.length, Math.ceil((top + height) / ROW) + 4))

  /** For other rows: none chosen, and shown from the top. */
  function rewind() {
    chosen = undefined
    top = 0
    if (box) box.scrollTop = 0
  }

  // Read through a derived, as the props are spread and so seem to change with every answer.
  const under = $derived(base)
  $effect(() => {
    void under
    // Untracked, as the list comes and goes with what is found.
    untrack(() => {
      sheet.finding = false
      search('')
    })
  })

  $effect(() => {
    if (!fold) return
    sheet.searchable = searchable
    // A list is made anew with the tab, so the search does not carry over.
    return () => {
      sheet.searchable = false
      sheet.finding = false
    }
  })

  // Opened by the button, which has the focus until then.
  $effect(() => {
    if (fold && sheet.finding) field?.focus({ preventScroll: true })
  })

  /** Closes the field of a phone and gives the focus back to its button. */
  async function shut() {
    search('')
    sheet.finding = false
    await tick()
    document.getElementById('find')?.focus({ preventScroll: true })
  }

  function search(text: string) {
    query = text
    onsearch?.(text)
    rewind()
  }
  onDestroy(() => onsearch?.(''))

  async function emptyField() {
    search('')
    await tick()
    ;(field ?? box)?.focus()
  }

  // Also when other rows come into view, so that one that is new with the change still flashes for the rest of the time.
  $effect(() => {
    void [found, first, last]
    if (!box || !landed) return
    const elapsed = performance.now() - landed.at
    if (elapsed >= DURATION.modified) return
    for (const el of box.querySelectorAll<HTMLElement>('.row')) {
      if (!touches(landed.paths, el.dataset.key!)) continue
      for (const a of el.getAnimations()) a.cancel()
      // The colour of the tree's ring, faint. The keyframes end at the row's own background.
      el.animate([{ backgroundColor: 'rgb(236 255 240 / 14%)', offset: 0 }], { duration: DURATION.modified, delay: -elapsed })
    }
  })

  async function move(to: number) {
    const i = Math.min(found.length - 1, Math.max(0, to))
    chosen = found[i]?.key
    await tick()
    if (!box) return
    // With the heading, if it is right above.
    const start = i === bots ? topOf(i) - HEADING : topOf(i)
    const end = topOf(i) + ROW
    if (start < box.scrollTop) box.scrollTop = start
    else if (end > box.scrollTop + box.clientHeight) box.scrollTop = end - box.clientHeight
  }

  /** The button goes with the selection, so the focus moves to the list. */
  async function clear() {
    selection!.clear()
    await tick()
    if (box) {
      box.focus()
      await move(active)
    } else (none ?? field)?.focus()
  }

  const page = () => Math.max(1, Math.floor(height / ROW) - 1)

  function onKey(e: KeyboardEvent) {
    const keys: Record<string, number> = { ArrowDown: active + 1, ArrowUp: active - 1, PageDown: active + page(), PageUp: active - page(), Home: 0, End: found.length - 1 }
    const to = keys[e.key]
    if (to !== undefined) {
      e.preventDefault()
      void move(to)
    } else if ((e.key === 'Enter' || e.key === ' ') && found[active]) {
      e.preventDefault()
      found[active]!.pick()
    }
  }
</script>

{#snippet cross()}
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke="currentColor" stroke-width="1.8" /></svg>
{/snippet}

{#snippet options(from: number, to: number)}
  {#each found.slice(from, to) as row, i (row.key)}
    <!-- Keys are handled by the listbox. -->
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <div
      id="{label}-row-{from + i}"
      data-key={row.key}
      class={['row', row.selected && 'selected', row.gone && 'gone', focused && from + i === active && 'active']}
      role="option"
      tabindex="-1"
      aria-selected={row.selected}
      aria-disabled={row.gone}
      aria-label={row.label}
      aria-setsize={found.length}
      aria-posinset={from + i + 1}
      style:top="{topOf(from + i)}px"
      style:height="{ROW}px"
      onclick={row.pick}
    >
      {#if row.up}
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M8 1.5L3.5 6 8 10.5" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>
        <span class="text"><span class="name"><Name text={row.name} /></span></span>
      {:else}
        <span class="dot" style:background={row.color}></span>
        <span class="text">
          <span class="name"><Name text={row.name} /></span>
          <span class={['sub', row.path && 'path']}>
            {#if row.path}<bdi>{row.sub}</bdi>{:else if row.by}<span class="lead">{row.sub}</span><Name text={row.by} />{:else}<Name text={row.sub} />{/if}
          </span>
        </span>
        <span class="track"><span class="fill" style:width="{row.bar}%" style:background={row.color}></span></span>
        <span class="n">{row.n}</span>
      {/if}
    </div>
  {/each}
{/snippet}

<svelte:window onpointerup={lift} onpointercancel={lift} />

<div class={['heads', titled && 'titled']}>
  {#if titled}<h2>{label}</h2>{/if}
  {#if selection}
    <span class="picked">
      <span class="value"><Name text={selection.value} /></span>
      <button type="button" class="clear" aria-label="Clear {label.toLowerCase()}" onclick={clear}>{@render cross()}</button>
    </span>
  {/if}
  {#if found.some((r) => !r.up)}
    <span class="track">Recent</span>
    <span class="n">Total</span>
  {/if}
</div>
{#if fielded}
  <!-- On a phone it goes above the column headings, which belong to the rows. -->
  <div class={['find', !titled && 'first']}>
    <input
      type="text"
      aria-label={find}
      placeholder={find}
      autocomplete="off"
      autocapitalize="off"
      spellcheck="false"
      enterkeyhint="search"
      bind:this={field}
      value={query}
      oninput={(e) => search(e.currentTarget.value)}
      onkeydown={(e) => {
        if (e.key !== 'Escape') return
        if (fold) void shut()
        else search('')
      }}
    />
    {#if fold}
      <button type="button" class="clear" aria-label="Close search" onclick={shut}>{@render cross()}</button>
    {:else if query}
      <button type="button" class="clear" aria-label="Clear search" onclick={emptyField}>{@render cross()}</button>
    {/if}
  </div>
{/if}
<!-- Always in the page, so that a screen reader announces that nothing matches. -->
<div role="status">
  {#if missed}<p class="empty">No match for “{query}”.</p>{/if}
</div>
{#if rows.length === 0 && !query}
  <p class="empty" tabindex="-1" bind:this={none}>{empty}</p>
{:else if found.length}
  <div
    class="list"
    bind:this={box}
    bind:clientHeight={height}
    onscroll={() => (top = box?.scrollTop ?? 0)}
    onkeydown={onKey}
    onpointerenter={(e) => (over = e.pointerType === 'mouse')}
    onpointerleave={() => (over = false)}
    onpointerdown={press}
    onfocus={() => (focused = true)}
    onblur={() => (focused = false)}
    role="listbox"
    tabindex="0"
    aria-label={label}
    aria-activedescendant="{label}-row-{active}"
  >
    <div class="space" style:height="{topOf(found.length)}px">
      {#if bots < 0}
        {@render options(first, last)}
      {:else}
        {@render options(first, Math.min(last, bots))}
        {#if last > bots}
          <div role="group" aria-labelledby="{label}-bots">
            <div class="heading" id="{label}-bots" style:top="{bots * ROW}px" style:height="{HEADING}px">Bots</div>
            {@render options(Math.max(first, bots), last)}
          </div>
        {/if}
      {/if}
    </div>
  </div>
{/if}

<style>
  /* Over the columns of the rows, so it leaves the same room for a scrollbar. */
  .heads {
    flex: none;
    height: 28px;
    box-sizing: border-box;
    padding: 0 var(--row-pad, 16px);
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    overflow: hidden;
    scrollbar-gutter: stable;
    border-bottom: 1px solid var(--line);
    font-size: var(--small-size);
    color: var(--muted);
  }
  .heads.titled {
    height: 34px;
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: var(--text-size);
    font-weight: 600;
    color: var(--text);
  }
  /* The name and its button then take the room before the columns. */
  h2:has(+ .picked) {
    flex: none;
  }
  .picked {
    flex: 1;
    min-width: 0;
    display: flex;
    align-items: center;
  }
  .value {
    min-width: 0;
    overflow: hidden;
    font-size: 15px;
    font-weight: 600;
    color: var(--text);
  }
  .clear {
    flex: none;
    width: 44px;
    height: 44px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .heads .clear:focus-visible {
    outline-offset: -2px;
  }
  .heads .track {
    height: auto;
  }
  .heads .n {
    font-size: inherit;
  }
  .find {
    flex: none;
    display: flex;
    padding: 8px var(--row-pad, 8px) 2px;
  }
  .first {
    order: -1;
  }
  input {
    flex: 1;
    min-width: 0;
    height: var(--control-height);
    box-sizing: border-box;
    padding: 0 var(--control-pad);
    border: 1px solid transparent;
    border-radius: var(--radius);
    background: var(--raised);
    color: var(--text);
    /* Below 16px, iOS zooms the page in on focus. */
    font-size: 16px;
  }
  input:hover {
    border-color: var(--muted);
  }
  input::placeholder {
    color: var(--muted);
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    scrollbar-gutter: stable;
    outline: none;
  }
  .space {
    position: relative;
  }
  .row {
    position: absolute;
    left: 0;
    right: 0;
    box-sizing: border-box;
    padding: 0 var(--row-pad, 16px);
    display: flex;
    align-items: center;
    gap: 12px;
    border-bottom: 1px solid var(--line);
    cursor: pointer;
    outline: none;
  }
  .heading {
    position: absolute;
    left: 0;
    right: 0;
    box-sizing: border-box;
    padding: 0 var(--row-pad, 16px);
    display: flex;
    align-items: center;
    border-bottom: 1px solid var(--line);
    background: var(--raised);
    font-size: var(--small-size);
    font-weight: 600;
    color: var(--text-2);
  }
  .row.gone {
    opacity: 0.4;
    cursor: default;
  }
  .row.selected {
    background: var(--raised);
    box-shadow: inset 3px 0 0 var(--text);
  }
  .row.active {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }
  .dot {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
  }
  .text {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }
  .sub {
    display: flex;
  }
  /* Cut short at its start. */
  .sub.path {
    display: block;
    direction: rtl;
    text-align: left;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .lead {
    flex: none;
    white-space: pre;
  }
  .name {
    font-size: 15px;
    font-weight: 500;
  }
  .sub {
    font-size: var(--small-size);
    color: var(--muted);
  }
  .track {
    flex: none;
    width: 64px;
    height: 6px;
  }
  .fill {
    display: block;
    height: 6px;
    border-radius: 0 3px 3px 0;
  }
  .n {
    flex: none;
    width: 54px;
    text-align: right;
    font-size: 15px;
    font-variant-numeric: tabular-nums;
  }
  .empty {
    margin: 0;
    padding: 16px var(--row-pad, 16px);
    font-size: var(--small-size);
    line-height: 20px;
    color: var(--text-2);
  }
</style>
