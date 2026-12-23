<script lang="ts" module>
  export { cross }

  export interface Row {
    key: string
    name: string
    sub: string
    /** An Author's name that ends the sub line. */
    by?: string
    /** The Contributions, shown at the end, and the bar for the Heat, from 0 to 100. */
    n: string
    bar: number
    color: string
    selected: boolean
    /** A row that leads back up, drawn with an arrow and no bar. */
    up?: boolean
    pick(): void
  }
</script>

<script lang="ts">
  import { tick } from 'svelte'
  import { DURATION } from '../effects'
  import Name from './Name.svelte'
  import { touches } from './words.ts'

  let {
    rows,
    label,
    empty,
    base = '',
    titled = false,
    selection,
    landed,
  }: {
    rows: Row[]
    label: string
    empty: string
    /** What the rows are under: when it changes, they are other rows, shown from the top. */
    base?: string
    /** Shows the label as a heading. */
    titled?: boolean
    /** What is selected in this list, shown beside the heading with a button that clears it. */
    selection?: { value: string; clear(): void }
    /** For rows keyed by Path: what just changed, and when. Those rows flash. */
    landed?: { paths: readonly string[]; at: number }
  } = $props()

  /** Rows are a fixed height, so only the ones in view are in the DOM: a repository can have thousands of Authors. */
  const ROW = 52
  let box = $state<HTMLDivElement>()
  let none = $state<HTMLParagraphElement>()
  let top = $state(0)
  let height = $state(300)
  let focused = $state(false)
  let chosen = $state(-1)

  const marked = $derived(rows.findIndex((r) => r.selected))
  const active = $derived(Math.min(rows.length - 1, chosen >= 0 ? chosen : Math.max(0, marked)))
  const first = $derived(Math.max(0, Math.floor(top / ROW) - 4))
  const last = $derived(Math.min(rows.length, Math.ceil((top + height) / ROW) + 4))

  $effect(() => {
    void base
    chosen = -1
    if (box) box.scrollTop = 0
  })

  // Also when other rows come into view, so that one that is new with the change still flashes for the rest of the time.
  $effect(() => {
    void [rows, first, last]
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
    chosen = Math.min(rows.length - 1, Math.max(0, to))
    await tick()
    if (!box) return
    if (chosen * ROW < box.scrollTop) box.scrollTop = chosen * ROW
    else if ((chosen + 1) * ROW > box.scrollTop + box.clientHeight) box.scrollTop = (chosen + 1) * ROW - box.clientHeight
  }

  /** The button goes with the selection, so the focus moves to the list. */
  async function clear() {
    selection!.clear()
    await tick()
    if (box) {
      box.focus()
      await move(active)
    } else none?.focus()
  }

  const page = () => Math.max(1, Math.floor(height / ROW) - 1)

  function onKey(e: KeyboardEvent) {
    const keys: Record<string, number> = { ArrowDown: active + 1, ArrowUp: active - 1, PageDown: active + page(), PageUp: active - page(), Home: 0, End: rows.length - 1 }
    const to = keys[e.key]
    if (to !== undefined) {
      e.preventDefault()
      void move(to)
    } else if ((e.key === 'Enter' || e.key === ' ') && rows[active]) {
      e.preventDefault()
      rows[active]!.pick()
    }
  }
</script>

{#snippet cross()}
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M1.5 1.5l9 9M10.5 1.5l-9 9" stroke="currentColor" stroke-width="1.8" /></svg>
{/snippet}

<div class={['heads', titled && 'titled']}>
  {#if titled}<h2>{label}</h2>{/if}
  {#if selection}
    <span class="picked">
      <span class="value"><Name text={selection.value} /></span>
      <button type="button" class="clear" aria-label="Clear {label.toLowerCase()}" onclick={clear}>{@render cross()}</button>
    </span>
  {/if}
  {#if rows.some((r) => !r.up)}
    <span class="track">Recent</span>
    <span class="n">Total</span>
  {/if}
</div>
{#if rows.length === 0}
  <p class="empty" tabindex="-1" bind:this={none}>{empty}</p>
{:else}
  <div
    class="list"
    bind:this={box}
    bind:clientHeight={height}
    onscroll={() => (top = box?.scrollTop ?? 0)}
    onkeydown={onKey}
    onfocus={() => (focused = true)}
    onblur={() => (focused = false)}
    role="listbox"
    tabindex="0"
    aria-label={label}
    aria-activedescendant="{label}-row-{active}"
  >
    <div class="space" style:height="{rows.length * ROW}px">
      {#each rows.slice(first, last) as row, i (row.key)}
        <!-- Keys are handled by the listbox. -->
        <!-- svelte-ignore a11y_click_events_have_key_events -->
        <div
          id="{label}-row-{first + i}"
          data-key={row.key}
          class={['row', row.selected && 'selected', focused && first + i === active && 'active']}
          role="option"
          tabindex="-1"
          aria-selected={row.selected}
          style:top="{(first + i) * ROW}px"
          onclick={row.pick}
        >
          {#if row.up}
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M8 1.5L3.5 6 8 10.5" fill="none" stroke="currentColor" stroke-width="1.8" /></svg>
            <span class="text"><span class="name"><Name text={row.name} /></span></span>
          {:else}
            <span class="dot" style:background={row.color}></span>
            <span class="text">
              <span class="name"><Name text={row.name} /></span>
              <span class="sub">
                {#if row.by}<span class="lead">{row.sub}</span><Name text={row.by} />{:else}<Name text={row.sub} />{/if}
              </span>
            </span>
            <span class="track"><span class="fill" style:width="{row.bar}%" style:background={row.color}></span></span>
            <span class="n">{row.n}</span>
          {/if}
        </div>
      {/each}
    </div>
  </div>
{/if}

<style>
  /* Over the columns of the rows, so it leaves the same room for a scrollbar. */
  .heads {
    flex: none;
    height: 28px;
    box-sizing: border-box;
    padding: 0 16px;
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 12px;
    overflow: hidden;
    scrollbar-gutter: stable;
    border-bottom: 1px solid #1d2630;
    font-size: 13px;
    color: #a9b7c6;
  }
  .heads.titled {
    height: 46px;
    border-color: #2f3b48;
  }
  h2 {
    flex: 1;
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: #f2f6fa;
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
    color: #f2f6fa;
  }
  /* Little room here, so a domain is cut too, after the rest. */
  .value :global(.cut > span:nth-child(3)) {
    flex-shrink: 1;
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
    color: #c3ceda;
    cursor: pointer;
  }
  .clear:focus-visible {
    outline: 2px solid #f2f6fa;
    outline-offset: -2px;
  }
  .heads .track {
    height: auto;
  }
  .heads .n {
    font-size: inherit;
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
    height: 52px;
    box-sizing: border-box;
    padding: 0 16px;
    display: flex;
    align-items: center;
    gap: 12px;
    border-bottom: 1px solid #1d2630;
    cursor: pointer;
    outline: none;
  }
  .row.selected {
    background: #1d2733;
    box-shadow: inset 3px 0 0 #f2f6fa;
  }
  .row.active {
    outline: 2px solid #f2f6fa;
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
  .lead {
    flex: none;
    white-space: pre;
  }
  .name {
    font-size: 15px;
    font-weight: 500;
  }
  .sub {
    font-size: 13px;
    color: #a9b7c6;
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
    padding: 16px;
    font-size: 14px;
    line-height: 20px;
    color: #c3ceda;
  }
</style>
