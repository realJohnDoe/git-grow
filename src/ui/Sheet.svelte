<script lang="ts">
  import { tick } from 'svelte'
  import { NONE_COLOR } from '../heat'
  import type { Level } from '../sheet'
  import List, { cross, type Row } from './List.svelte'
  import Name from './Name.svelte'
  import { screen } from './screen.svelte.ts'
  import { lifted, sheet } from './sheet.svelte.ts'
  import { actions, anySelected, shown, view } from './state.svelte.ts'
  import { agentText, colorFor, count, lastPart, nameAndEmail, namePieces, parentOf, rowLabel, shortName, shortPath } from './words.ts'

  /** The page, which is what scrolls on a screen too low for everything. */
  const { page }: { page: HTMLElement | undefined } = $props()
  const answer = $derived(shown.answer)

  const UNLIT_COLOR = `#${NONE_COLOR.toString(16)}`
  const years = (list: number[]) => (list.length === 1 ? String(list[0]) : `${list[0]} to ${list[1]}`)
  /** The length of a row's bar: its Heat, which the rows are sorted by, next to the highest. */
  const bars = (rows: { heat: number }[]) => {
    const max = rows.reduce((max, r) => Math.max(max, r.heat), 0) || 1
    // A Directory that holds only another one has the row of that one, so its own Heat can be higher.
    return (heat: number) => Math.min(100, Math.max(2, (100 * heat) / max))
  }

  const whoRows = $derived.by((): Row[] => {
    if (!answer) return []
    const scale = bars(answer.people)
    return answer.people.map((p) => {
      const first = p.first.getUTCFullYear()
      const last = p.last.getUTCFullYear()
      const at = p.place ? `, mostly ${shortPath(p.place, view.path)}` : ''
      const { name, email } = nameAndEmail(p.author.name)
      const sub = email ?? years(first === last ? [first] : [first, last]) + at
      const agents = agentText(p.agents)
      return {
        key: p.author.email,
        name,
        ...(agents ? { sub: `${agents} · `, by: sub } : { sub }),
        label: rowLabel(name, p.contributions, agents ? `${agents} · ${sub}` : sub),
        bot: p.author.bot,
        n: p.contributions.toLocaleString('en-US'),
        bar: scale(p.heat),
        color: colorFor(view.author?.email === p.author.email),
        selected: view.author?.email === p.author.email,
        pick: () => actions.pickAuthor(p.author),
      }
    })
  })

  /** The row that leads back up, if a Path is selected. Where the tree is in view, its button does that, but for the wide layout. */
  const upRow = $derived.by((): Row[] => {
    if (!view.path || !(screen.wide || sheet.buried)) return []
    const up = screen.wide ? parentOf(view.path) : view.up
    return [{ key: '..', name: up ? `Up to ${up}` : 'Up to everything', sub: '', n: '', bar: 0, color: '', selected: false, up: true, pick: () => (up ? actions.pickPath(up) : actions.clearPath()) }]
  })

  const whereRows = $derived.by((): Row[] => {
    if (!answer) return []
    const scale = bars(answer.places)
    // A name with an email is long, so the number of people makes way for it.
    const recent = (people: number, bots: number, by: string) =>
      people + bots === 1 ? 'Only ' : people < 2 || namePieces(by).length > 1 ? 'Lately ' : `${people.toLocaleString('en-US')} people, lately `
    const rows = answer.places.map((p) => {
      const name = shortPath(p.path, view.path) + (p.kind === 'directory' ? '/' : '')
      const sub = view.author ? (p.kind === 'directory' ? count(p.files, 'file') : 'file') : recent(p.people, p.bots, p.top.name)
      const by = view.author ? undefined : p.top.name
      return {
        key: p.path,
        name,
        sub,
        by,
        label: rowLabel(name, p.contributions, sub + (by ?? '')),
        n: p.contributions.toLocaleString('en-US'),
        bar: scale(p.heat),
        color: colorFor(anySelected()),
        selected: false,
        pick: () => actions.pickPath(p.path),
      }
    })
    return [...upRow, ...rows]
  })

  const foundRows = $derived.by((): Row[] | undefined => {
    if (!answer || !shown.found) return
    const scale = bars(answer.places)
    const color = colorFor(anySelected())
    const rows = shown.found.map((p) => {
      const parent = parentOf(p.path)
      const name = shortPath(p.path, parent) + (p.kind === 'directory' ? '/' : '')
      const sub = parent || view.repoName
      return {
        key: p.path,
        name,
        sub,
        path: true,
        label: rowLabel(name, p.contributions, sub),
        n: p.contributions.toLocaleString('en-US'),
        // As in the tree, what the selected Author did nothing in is not lit.
        bar: p.contributions && scale(p.heat),
        color: p.contributions ? color : UNLIT_COLOR,
        selected: false,
        pick: () => actions.pickPath(p.path),
      }
    })
    return [...upRow, ...rows]
  })

  const lists = $derived({
    where: { rows: whereRows, label: 'Where', empty: !answer ? '' : view.file ? 'Nothing is under a file. Use ↑ on the tree to go to its directory.' : 'Nothing is under here.', find: 'Find a file or directory', onsearch: actions.find, found: foundRows, base: view.path, landed: shown.landed },
    who: { rows: whoRows, label: 'Who', empty: answer ? 'Nobody contributed here.' : '', find: 'Find a person' },
  })

  // A tab has little room, so it shows the end of the Path and a shared name apart from what tells it from the others.
  const segments = $derived.by(() => {
    const who = view.author && shortName(view.author)
    return [
      { id: 'where' as const, label: 'Where', value: view.path || view.repoName, small: 'Where', brief: lastPart(view.path) || view.repoName, set: view.path !== '', clear: actions.clearPath },
      { id: 'who' as const, label: 'Who', value: view.author?.name ?? 'Everyone', small: who?.tag ? `Who · ${who.tag}` : 'Who', brief: who?.name ?? 'Everyone', set: view.author !== undefined, clear: actions.clearAuthor },
    ]
  })

  // On a phone, the lists are in a sheet pulled up over the tree.
  let panel = $state<HTMLElement>()
  let handle = $state<HTMLElement>()
  let listing = $state<HTMLElement>()
  let opener = $state<HTMLButtonElement>()

  $effect(() => {
    const cover = screen.phone ? sheet.cover : 0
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
    view.sent = false
    if (sheet.down) void moveSheet('half')
  }

  // A choice can open the other tab, whose list is a new one: it takes over the focus, if the keyboard was on the old one.
  $effect.pre(() => {
    void view.tab
    if (!listing?.contains(document.activeElement) || !document.activeElement!.matches('.list')) return
    void tick().then(() => {
      if (document.activeElement === document.body) listing?.querySelector<HTMLElement>('.list')?.focus({ preventScroll: true })
    })
  })

  /** The × goes with the selection, so its tab's button takes over the focus, if the × had it. */
  function clearTab(button: HTMLButtonElement, clear: () => void) {
    if (document.activeElement === button) (button.previousElementSibling as HTMLElement).focus()
    clear()
  }

  function toggleSearch() {
    sheet.finding = !sheet.finding
    // The field needs room above the on-screen keyboard.
    if (sheet.finding && screen.phone) void moveSheet('full')
  }

  function onEscape(e: KeyboardEvent) {
    if (e.key !== 'Escape' || !screen.phone || sheet.down) return
    // A search is emptied or closed first, and the menus, the dialog and the date field have an Escape of their own.
    if (e.target instanceof HTMLSelectElement || (e.target instanceof HTMLInputElement && (e.target.value || e.target.closest('.find')))) return
    if (document.querySelector('dialog[open], :popover-open')) return
    void moveSheet('down')
  }

  /** Takes hold of the sheet where it is, which can be on its way to a height. */
  function grab(at: { y: number; t: number }) {
    toEnd()
    sheet.grab(at, page!.getBoundingClientRect().bottom - panel!.getBoundingClientRect().top)
  }

  // The bar with the tabs drags the sheet, but a tap on it is still a tap.
  let held: { id: number; y: number; t: number; moved: boolean } | undefined
  let slid = false

  function onBarDown(e: PointerEvent) {
    if (screen.phone && e.isPrimary && e.button === 0) held = { id: e.pointerId, y: e.clientY, t: e.timeStamp, moved: false }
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
    if (!el || !screen.phone) return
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
</script>

{#snippet chevrons(d: string)}
  <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path {d} /></svg>
{/snippet}

<svelte:window onkeydowncapture={onEscape} onpointermove={onBarMove} onpointerup={onBarUp} onpointercancel={onBarUp} />

<div class="sheet" bind:this={panel} style:transform={lifted(sheet.seen)}>
  {#if !screen.wide}
    <!-- What dragging does, the buttons in it do too. -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="bar" bind:this={handle} bind:offsetHeight={sheet.bar} onpointerdown={onBarDown} onclickcapture={onBarClick}>
      <div class="segs">
        {#each segments as s (s.id)}
          <div class={["seg", view.tab === s.id && "on"]}>
            <button type="button" class="open" aria-label="{s.label} {s.value}" aria-pressed={view.tab === s.id} onclick={() => pickTab(s.id)}>
              <span class="label">{s.small}</span>
              <span class={["value", s.set && "set"]}>{s.brief}</span>
            </button>
            {#if s.set}
              <button type="button" class="clear" aria-label="Clear {s.label.toLowerCase()}" onclick={(e) => clearTab(e.currentTarget, s.clear)}>
                {@render cross()}
              </button>
            {/if}
          </div>
        {/each}
        {#if sheet.searchable && !sheet.down}
          <button type="button" class="level find" id="find" aria-label="Search {view.tab === 'who' ? 'people' : 'files and directories'}" aria-expanded={sheet.finding} aria-controls="lists" onclick={toggleSearch}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true"><circle cx="7.5" cy="7.5" r="5" fill="none" stroke="currentColor" stroke-width="1.8" /><path d="M11.5 11.5L16 16" stroke="currentColor" stroke-width="1.8" /></svg>
          </button>
        {/if}
        {#if screen.phone && !sheet.down}
          <button type="button" class="level" aria-label="Full height" aria-pressed={sheet.buried} onclick={() => moveSheet(sheet.buried ? 'half' : 'full')}>
            {@render chevrons(sheet.buried ? 'M4 2l5 5 5-5M4 16l5-5 5 5' : 'M4 7l5-5 5 5M4 11l5 5 5-5')}
          </button>
        {/if}
        {#if screen.phone}
          <button type="button" class="level" bind:this={opener} aria-label="Lists" aria-expanded={!sheet.down} aria-controls="lists" onclick={() => moveSheet(sheet.down ? 'half' : 'down')}>
            {@render chevrons(sheet.down ? 'M3 12l6-6 6 6' : 'M3 6l6 6 6-6')}
          </button>
        {/if}
      </div>
    </div>
  {/if}

  <div
    id="lists"
    class="lists"
    bind:this={listing}
    inert={sheet.down && !sheet.moving}
    style:height={screen.phone ? `${sheet.room}px` : undefined}
    onfocusin={(e) => {
      // A search needs room above the on-screen keyboard.
      if (screen.phone && sheet.level === 'half' && e.target instanceof HTMLInputElement) moveSheet('full')
    }}
  >
    <!-- Another repository has other rows. -->
    {#key shown.opened}
      {#if screen.wide}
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

<style>
  /* The sheet and what it pushes up move by transforms only, so that nothing is laid out meanwhile, least of all the tree's canvas. */
  :global(#app.phone) .sheet {
    position: fixed;
    z-index: 3;
    top: calc(var(--screen) + env(safe-area-inset-top));
    left: env(safe-area-inset-left);
    right: env(safe-area-inset-right);
    border-radius: 14px 14px 0 0;
    background: var(--bg);
    box-shadow: 0 -6px 20px #0008;
  }
  :global(.phone) .lists {
    box-sizing: border-box;
    border-inline: 1px solid var(--line);
  }
  :global(.phone) .bar {
    border: 1px solid var(--line);
    border-bottom: 0;
    border-radius: inherit;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  /* The grip. */
  :global(.phone) .bar::before {
    content: '';
    display: block;
    width: 40px;
    height: 4px;
    margin: 0 auto;
    border: solid transparent;
    border-width: 6px 0;
    border-radius: 8px;
    background: var(--track) content-box;
  }
  .level {
    flex: none;
    width: 44px;
    height: 58px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  .segs {
    display: flex;
    border-bottom: 1px solid var(--line);
  }
  .seg {
    flex: 1 1 0;
    display: flex;
    min-width: 0;
    box-shadow: inset 0 -3px 0 transparent;
  }
  /* Room for the ×, as much of it as leaves "Everyone" whole beside it at 320 px. */
  .seg:has(.clear) {
    flex-basis: 34px;
  }
  .seg.on {
    box-shadow: inset 0 -3px 0 var(--accent);
  }
  .open {
    flex: 1;
    min-width: 0;
    height: 58px;
    padding: 0 0 0 6px;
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
  .label,
  .value {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .label {
    font-size: var(--small-size);
    color: var(--muted);
  }
  .value {
    font-size: var(--text-size);
    font-weight: 600;
    color: var(--text-2);
  }
  .value.set {
    color: var(--text);
  }
  .clear {
    flex: none;
    width: 44px;
    height: 58px;
    padding: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 0;
    background: transparent;
    color: var(--text-2);
    cursor: pointer;
  }
  /* The bar and the lists would clip an outline around their controls. */
  .segs button:focus-visible {
    outline-offset: -2px;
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
  :global(:is(.low, .wide)) .sheet,
  :global(.wide) .lists {
    display: contents;
  }
  :global(.low) .bar {
    grid-area: tabs;
    min-width: 0;
    border-top: 1px solid var(--line);
  }
  :global(.low) :is(.open, .clear, .level) {
    height: 44px;
  }
  :global(.low) :is(.label, .value) {
    line-height: 18px;
  }
  :global(.low) .lists {
    grid-area: list;
    min-width: 0;
  }
  /* At 360 px high, two rows fit only without the headings of their columns. */
  @container (max-height: 384px) {
    :global(.low) .lists > :global(.heads) {
      display: none;
    }
  }
  section {
    grid-area: where;
    min-width: 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    --row-pad: 8px;
  }
  /* Narrower than on a phone, to leave room for the names. */
  section :global(.track) {
    width: 44px;
  }
  section + section {
    grid-area: who;
  }
</style>
