<script lang="ts">
  import Name from './Name.svelte'
  import OwnRepo from './OwnRepo.svelte'
  import Repos from './Repos.svelte'
  import ShadeKey from './ShadeKey.svelte'
  import Sheet from './Sheet.svelte'
  import { screen } from './screen.svelte.ts'
  import { sheet } from './sheet.svelte.ts'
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
  let help = $state<OwnRepo>()
  // A phone has no room for both buttons, so "Show all" takes the place of "Repos" or "Open yours".
  const crowded = $derived(!screen.wide && filtered)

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
    <button type="button" class="control plain" onclick={(e) => { leave(e.currentTarget); actions.reset() }}>{label}</button>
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
    <div class="top">
      <strong class="brand"><img src="{import.meta.env.BASE_URL}favicon.svg" alt="" />git-grow</strong>
      {#if screen.wide}<p class="tag">Watch a repository grow, and see who worked where and when.</p>{/if}
      <select id="repo" class="control" bind:this={repos} aria-label="Repository" value={view.loading ?? view.repo} onchange={(e) => actions.openRepo(e.currentTarget.value)}>
        {#each view.repos as repo (repo.name)}
          <option value={repo.name}>{repo.label}</option>
        {/each}
        {#if !view.repo}
          <option value="">{view.timeline ? view.repoName : 'Choose a repository'}</option>
        {/if}
      </select>
      {#if !screen.wide}{@render reset('Show all')}{/if}
      <OwnRepo bind:this={help} phone={!screen.wide} hidden={crowded || view.own !== undefined} />
      {#if view.own}<Repos hidden={crowded} help={() => help!.open()} />{/if}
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
          {@const { name, own, otherVersion, twice, project } = view.error}
          <div class="error">
            {#if project === 'alone'}
              <p><strong>{name}</strong> is a Project file, which is opened alone. Choose it without the other files.</p>
            {:else if project && otherVersion}
              <p><strong>{name}</strong> was made with another version of git-grow. Run <code>git pull</code> in git-grow, make its History Files again and save the Project anew.</p>
            {:else if project}
              <p><strong>{name}</strong> is a damaged Project file. Open its History Files and save the Project anew.</p>
            {:else if twice}
              <p>Two of the files are named <strong>{name}</strong>. Rename one and choose them again.</p>
            {:else if own && otherVersion}
              <p><strong>{name}</strong> was made with another version of git-grow. Run <code>git pull</code> in git-grow and make it again.</p>
            {:else if own}
              <p><strong>{name}</strong> is damaged, or not a History File or Project file. Make a History File with the git-grow CLI or save the Project again, then open it.</p>
            {:else}
              <p>Could not load <strong>{name}</strong>. Check your connection and try again.</p>
              <button type="button" class="control" onclick={() => actions.openRepo(name)}>Try again</button>
            {/if}
            <button type="button" class="control" onclick={(e) => { leave(e.currentTarget); view.error = undefined }}>Dismiss</button>
          </div>
        {/if}
      </div>
      <div class="spoken" role="status">
        {#key said}<span>{said.text}</span>{/key}
      </div>
    </div>
  </div>

  <!-- Above the tree on a phone, where the sheet covers what is below it. Elsewhere the tree is first. -->
  {#if screen.phone}<Timeline />{/if}

  <div id="stage" bind:clientHeight={sheet.stage} inert={sheet.buried}>
    <div id="panel" hidden></div>
    {#if screen.wide ? view.up : view.path}
      <button type="button" class="control whole up" onclick={(e) => { if (!view.up) leave(e.currentTarget); actions.pickPath(view.up) }}>↑ {lastPart(view.up) || view.repoName}</button>
    {/if}
    {#if screen.wide && (view.moved || view.path)}
      <button type="button" class="control whole" onclick={actions.showTree}>Whole tree</button>
    {:else if view.moved}
      <button type="button" class="control whole" onclick={(e) => { leave(e.currentTarget); actions.goBack() }}>{view.path ? `Back to ${lastPart(view.path)}` : 'Whole tree'}</button>
    {/if}
    {#if screen.layout === 'low'}<ShadeKey />{/if}
  </div>

  {#if !screen.phone}<Timeline />{/if}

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
  }
  #app:not(.wide) {
    --control-height: var(--control-height-touch);
    --control-pad: 12px;
  }
  #app > :global(*) {
    min-width: 0;
  }
  #app:not(.wide) select {
    flex: 1;
    padding-right: 4px;
  }
  .brand {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--brand-size-phone);
    font-weight: 600;
  }
  .brand img {
    width: 24px;
    height: 24px;
    border-radius: 6px;
  }
  .tag {
    min-width: 0;
    font-size: var(--small-size);
    color: var(--muted);
  }
  .top {
    flex: none;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: var(--header-height-phone);
    padding: 0 var(--gutter-phone);
  }
  .plain {
    flex: none;
    margin-left: auto;
  }
  .whole {
    position: absolute;
    z-index: 1;
    top: 8px;
    right: 8px;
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
    min-height: 85px;
    padding: 4px var(--gutter-phone) 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  h1 {
    margin: 0;
    font-size: var(--title-size-phone);
    line-height: 27px;
    font-weight: 600;
    text-wrap: pretty;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0;
    font-size: var(--small-size);
    line-height: 19px;
    color: var(--muted);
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
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--bg);
    /* Above the canvas, which main.ts appends after it. */
    z-index: 1;
    font-size: var(--small-size);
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
  .phone.gliding :global(.sheet) {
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
    min-height: 0;
    padding-top: 4px;
  }
  /* The totals share the line of the place, to save one, and are cut short first. */
  .low .words {
    grid-area: words;
    min-height: auto;
    padding: 4px var(--gutter-phone);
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
    gap: var(--gap);
    box-sizing: border-box;
    padding: 0 var(--gutter) 20px;
  }
  #app.wide {
    display: grid;
    overflow: hidden auto;
  }
  /* The header's row, and under it the headline with "Show everything" beside it. */
  .wide .head-row {
    grid-area: head;
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto auto;
    grid-template-rows: minmax(var(--header-height), auto) auto;
    align-items: center;
    column-gap: 14px;
  }
  .wide .top {
    display: contents;
  }
  .wide .brand {
    gap: 10px;
    font-size: var(--brand-size);
  }
  .wide .brand img {
    width: 28px;
    height: 28px;
  }
  .wide select {
    min-width: 190px;
  }
  .wide .words {
    grid-area: 2 / 1 / auto / -1;
    min-height: 83px;
    justify-content: center;
    gap: 2px;
    padding: 0;
  }
  .wide .head-row:has(.plain) .words {
    grid-column-end: 4;
  }
  .wide .plain {
    grid-area: 2 / 4;
    justify-self: end;
    margin: 0;
  }
  /* Holds its line while loading, so that the headline stays put when the answer arrives. */
  .wide .words > p {
    min-height: 1lh;
  }
  .wide h1 {
    display: flex;
    flex-wrap: wrap;
    column-gap: 0.25em;
    font-size: var(--title-size);
    line-height: 32px;
  }
  .wide h1 > .slot {
    max-width: 100%;
  }
  .wide #stage {
    grid-area: tree;
    height: auto;
  }
  /* Else the menu leaves the slogan a narrow column. */
  @media (max-width: 1023px) {
    .wide select {
      width: 190px;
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
