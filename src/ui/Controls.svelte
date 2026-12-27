<script lang="ts">
  import Name from './Name.svelte'
  import OwnRepo from './OwnRepo.svelte'
  import ShadeKey from './ShadeKey.svelte'
  import Sheet from './Sheet.svelte'
  import { screen } from './screen.svelte.ts'
  import { lifted, sheet } from './sheet.svelte.ts'
  import { actions, shown, view } from './state.svelte.ts'
  import Timeline from './Timeline.svelte'
  import { headlineLines, headlineText, lastPart, slotLines, subText } from './words.ts'

  const answer = $derived(shown.answer)
  // The Period of the first load's playback is nobody's choice, so there is nothing to clear.
  const filtered = $derived(view.intro === undefined && (view.author !== undefined || view.path !== '' || view.period !== undefined))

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

  const asked = $derived({ author: view.author, path: view.path, repo: view.repoName, period: view.period, changed: shown.changed })
  const headline = $derived(
    loading
      ? `Loading ${loading}…`
      : answer
        ? headlineText(answer, asked)
        : 'No repository loaded',
  )
  const sub = $derived(coming ? `Showing ${view.repoName} until then.` : answer ? subText(answer, asked) : '')

  const slots = $derived.by((): ReturnType<typeof slotLines> | undefined => {
    if (!answer || screen.wide) return
    if (coming) return [[{ text: headline }], [{ text: sub }], []]
    return slotLines(answer, asked)
  })

  // A screen reader hears the headline once it rests, not at each step of playing or of a drag. A new object each time,
  // so that it is also said after playing up to the headline it started from.
  let said = $state.raw({ text: '' })
  $effect(() => {
    if (!view.playing && !view.dragging) said = { text: headline }
  })

  let page = $state<HTMLElement>()
  let repos = $state<HTMLSelectElement>()

  /** For a button that goes with what it does: the repository menu takes over the focus, if the button had it. */
  function leave(button: HTMLButtonElement) {
    if (document.activeElement === button) repos!.focus()
  }
</script>

{#snippet line(parts: import('./words.ts').Part[])}
  <span class="slot" aria-hidden="true">
    {#each parts as p, i (i)}{#if p.path}<span class="path"><bdi>{p.text}</bdi></span>{:else if p.name}<Name text={p.text} flat />{:else}<span>{p.text}</span>{/if}{/each}
  </span>
{/snippet}

{#snippet reset(label: string)}
  {#if filtered}
    <button type="button" class="plain" onclick={(e) => { leave(e.currentTarget); actions.reset() }}>{label}</button>
  {/if}
{/snippet}

<div
  id="app"
  class={[screen.layout, sheet.gliding && 'gliding', screen.phone && !sheet.down && 'raised']}
  aria-busy={coming !== undefined}
  bind:this={page}
  bind:clientHeight={sheet.screen}
  style:padding-bottom={screen.phone ? `${sheet.bar}px` : undefined}
>
  <div class="head-row">
    {#if screen.wide}
      <p class="intro">
        <strong>git-grow</strong>
        Watch a repository grow, and see who worked where and when.
      </p>
    {/if}

    <div class="top">
      {#if !screen.wide}<strong class="name">git-grow</strong>{/if}
      <select id="repo" bind:this={repos} aria-label="Repository" value={view.loading ?? view.repo} onchange={(e) => actions.openRepo(e.currentTarget.value)}>
        {#each view.repos as repo (repo.name)}
          <option value={repo.name}>{repo.label}</option>
        {/each}
        {#if !view.repo}
          <option value="">{view.timeline ? view.repoName : 'Choose a repository'}</option>
        {/if}
      </select>
      <!-- "Show all" comes before the "⋯" button on a phone, and after "Open your own repo" otherwise. -->
      {#if !screen.wide}{@render reset('Show all')}{/if}
      <OwnRepo phone={!screen.wide} />
      {#if screen.wide}{@render reset('Show everything')}{/if}
    </div>

    <div class="words">
      {#if screen.wide}
        <!-- Its names are cut short rather than wrapped, so that the tree stays put while the period changes. -->
        <h1>
          {#each !loading && answer ? headlineLines(answer, asked) : [[{ text: headline }]] as parts, i (i)}{@render line(parts)}{/each}
          <span class="spoken">{headline}</span>
        </h1>
        <p>{sub}</p>
      {:else}
        <!-- One line each, so that the lists stay put. A screen reader gets the sentences. -->
        <h1>
          {@render line(slots?.[0] ?? [{ text: headline }])}
          <span class="spoken">{headline}</span>
        </h1>
        <p>{@render line(slots?.[1] ?? [])}<span class="spoken">{sub}{!coming && shown.changed ? ` Last changed ${shown.changed}.` : ''}</span></p>
        <p>{@render line(slots?.[2] ?? [])}</p>
      {/if}
      <!-- Always in the page, so that a screen reader announces what appears in it. -->
      <div role="alert">
        {#if view.error}
          {@const { name, own, otherVersion } = view.error}
          <div class="error">
            {#if own && otherVersion}
              <p><strong>{name}</strong> was made with another version of git-grow. Run <code>git pull</code> in git-grow and make it again.</p>
            {:else if own}
              <p><strong>{name}</strong> is not a History File. Make one with the git-grow CLI, then open it again.</p>
            {:else}
              <p>Could not load <strong>{name}</strong>. Check your connection and try again.</p>
              <button type="button" onclick={() => actions.openRepo(name)}>Try again</button>
            {/if}
            <button type="button" onclick={(e) => { leave(e.currentTarget); view.error = undefined }}>Dismiss</button>
          </div>
        {/if}
      </div>
      <div class="spoken" role="status">
        {#key said}<span>{said.text}</span>{/key}
      </div>
    </div>
  </div>

  <div id="stage" bind:clientHeight={sheet.stage} inert={sheet.buried}>
    <div id="panel" hidden></div>
    {#if screen.wide ? view.up : view.path}
      <button type="button" class="whole up" onclick={(e) => { if (!view.up) leave(e.currentTarget); actions.pickPath(view.up) }}>↑ {lastPart(view.up) || view.repoName}</button>
    {/if}
    {#if screen.wide && (view.moved || view.path)}
      <button type="button" class="whole" onclick={actions.showTree}>Whole tree</button>
    {:else if view.moved}
      <button type="button" class="whole" onclick={(e) => { leave(e.currentTarget); actions.goBack() }}>{view.path ? `Back to ${lastPart(view.path)}` : 'Whole tree'}</button>
    {/if}
    {#if !screen.wide}<ShadeKey lift={lifted(sheet.push)} />{/if}
  </div>

  <Timeline />

  <Sheet {page} />
</div>

<style>
  #app {
    box-sizing: border-box;
    height: var(--screen);
    display: flex;
    flex-direction: column;
    /* A very low screen has no room for everything, so the page scrolls. */
    overflow: hidden auto;
    font-family: system-ui, sans-serif;
    color: var(--color-text);
  }
  #app > :global(*) {
    min-width: 0;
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
    color: var(--color-text-muted);
  }
  .intro strong {
    margin-right: 4px;
    color: var(--color-text);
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
    border: 1px solid var(--color-border);
    border-radius: 6px;
    background: var(--color-surface);
    color: var(--color-text);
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
    max-width: 45%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .up {
    right: auto;
    left: 8px;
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
    color: var(--color-text-secondary);
  }
  /* Keeps its height when empty. */
  .slot {
    display: flex;
    height: 1lh;
    overflow: hidden;
    white-space: pre;
  }
  .path {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    direction: rtl;
    text-align: left;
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
    border: 1px solid var(--color-border);
    border-radius: 6px;
    background: transparent;
    color: var(--color-text);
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
  /* On a phone on its side the colour key shares the panel's corner. */
  #panel:not([hidden]) ~ :global(.shades) {
    display: none;
  }
  .phone.gliding :global(:is(.sheet, .when, .shades)) {
    transition: transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  #app.raised {
    overflow: hidden;
  }
  .head-row {
    display: contents;
  }
  #app.low {
    container-type: size;
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-areas: 'tree top' 'tree words' 'tree when' 'tree tabs' 'tree list';
    /* Two rows of the list at least. */
    grid-template-rows: auto auto auto auto minmax(104px, 1fr);
  }
  /* Stays in view where the page scrolls. */
  .low #stage {
    grid-area: tree;
    position: sticky;
    top: 0;
    height: var(--screen);
  }
  .low .top {
    grid-area: top;
    padding-top: 4px;
  }
  /* The totals share the line of the place, to save one, and are cut short first. */
  .low .words {
    grid-area: words;
    min-height: auto;
    padding: 4px 16px;
    display: grid;
    grid-template-columns: fit-content(75%) minmax(0, 1fr);
    gap: 0 8px;
  }
  /* The date of the last Change fits beside a Path. */
  .low .words:has(.path) {
    grid-template-columns: fit-content(55%) minmax(0, 1fr);
  }
  .low h1 {
    font-size: 18px;
    line-height: 22px;
  }
  .low .words > p {
    min-width: 0;
    font-size: 13px;
    line-height: 18px;
  }
  .low .words > h1 {
    grid-area: 1 / 1 / auto / -1;
  }
  .low .words > p + p span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .low .words > [role='alert'] {
    grid-area: 3 / 1 / auto / -1;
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
    min-height: 83px;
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
    display: flex;
    flex-wrap: wrap;
    column-gap: 0.25em;
    font-size: 24px;
    line-height: 30px;
  }
  .wide h1 > .slot {
    max-width: 100%;
  }
  .wide #stage {
    grid-area: tree;
    height: auto;
  }
  /* Too little is left beside the buttons for the names. */
  @media (max-width: 1439px) {
    .wide .words {
      order: 3;
      flex-basis: 100%;
    }
  }
  @media (min-width: 1280px) {
    .wide {
      grid-template-columns: minmax(0, 1fr) 352px 352px;
      grid-template-areas: 'head head head' 'tree where who' 'when when when';
      grid-template-rows: auto minmax(400px, 1fr) auto;
    }
  }
</style>
