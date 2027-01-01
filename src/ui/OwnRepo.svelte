<script lang="ts">
  import { actions } from './state.svelte.ts'

  /** On a phone the row has no room for the button, which moves into a "⋯" menu, and the slogan moves into the dialog. */
  let { phone }: { phone: boolean } = $props()

  /** Shown and copied as they are: the backslash joins the last two lines, so nothing may follow it. */
  const commands = `git clone https://github.com/realJohnDoe/git-grow
cd git-grow
pnpm install
pnpm exec tsx cli/main.ts --repo ../your-repo \\
  -o your-repo.history.json`

  let dialog = $state<HTMLDialogElement>()
  let more = $state<HTMLButtonElement>()
  let menu = $state<HTMLDivElement>()
  let copyStatus = $state('')
  let copyTimer: ReturnType<typeof setTimeout> | undefined

  async function copy() {
    try {
      await navigator.clipboard.writeText(commands)
      copyStatus = 'Copied'
    } catch {
      copyStatus = 'Could not copy'
    }
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => (copyStatus = ''), 2000)
  }

  function openFromMenu() {
    menu!.hidePopover()
    // The dialog gives the focus back to what has it now; the menu item is hidden by then.
    more!.focus()
    dialog!.showModal()
  }

  function choose() {
    dialog!.close()
    actions.chooseFile()
  }
</script>

{#if phone}
  <button bind:this={more} type="button" class="more" aria-label="More" popovertarget="more">⋯</button>
  <div bind:this={menu} id="more" popover>
    <button type="button" aria-haspopup="dialog" onclick={openFromMenu}>Open your repo</button>
  </div>
{:else}
  <button type="button" class="own" aria-haspopup="dialog" onclick={() => dialog!.showModal()}>Open your own repo</button>
{/if}

<!-- A file dropped on the open panel is read like one dropped on the page. -->
<dialog bind:this={dialog} aria-labelledby="own-title" ondrop={() => dialog!.close()}>
  {#if phone}<p class="slogan">Watch a repo grow: who, where, when.</p>{/if}
  <h2 id="own-title">Open your own repo</h2>
  <p>
    git-grow draws a History File: the commits of your repository, with their authors and changed paths, but not the files'
    contents. To make one you need git, Node.js and pnpm:
  </p>
  <pre><code>{commands}</code></pre>
  <div class="copy">
    <button type="button" onclick={copy}>Copy</button>
    <span role="status">{copyStatus}</span>
  </div>
  <p>Cloned git-grow before? Run <code>git pull</code> first: a History File only works with the version of git-grow that made it.</p>
  <p>
    One person listed twice? Add a <a href="https://git-scm.com/docs/gitmailmap" target="_blank" rel="noopener"><code>.mailmap</code></a> file to your repository that merges their addresses, and make the History File again.
  </p>
  <p>Choose the file here or drop it anywhere on the page. It is read in your browser and never uploaded.</p>
  <form method="dialog">
    <!-- Else the dialog focuses the scrolling code block first. -->
    <!-- svelte-ignore a11y_autofocus -->
    <button type="button" class="choose" autofocus onclick={choose}>Choose file</button>
    <button>Close</button>
    <a href="https://github.com/realJohnDoe/git-grow#readme" target="_blank" rel="noopener">README on GitHub</a>
  </form>
  <p class="home">by <a href="https://realjohndoe.github.io/" target="_blank" rel="noopener">Johannes Döllinger</a></p>
</dialog>

<style>
  button {
    height: 44px;
    padding: 0 14px;
    border: 1px solid var(--color-border);
    border-radius: 6px;
    background: transparent;
    color: var(--color-text);
    font-size: 14px;
    cursor: pointer;
  }
  .own {
    flex: none;
    white-space: nowrap;
  }
  .more {
    flex: none;
    width: 44px;
    padding: 0;
    font-size: 20px;
  }
  /* Under the "⋯" button, at the right of the top row. */
  [popover] {
    inset: calc(52px + env(safe-area-inset-top)) calc(16px + env(safe-area-inset-right)) auto auto;
    margin: 0;
    padding: 4px;
    border: 1px solid var(--color-border);
    border-radius: 8px;
    background: var(--color-surface);
  }
  [popover] button {
    border: 0;
    font-family: system-ui, sans-serif;
  }
  .choose {
    border-color: var(--color-text);
    background: var(--color-text);
    color: var(--color-background);
    font-weight: 600;
  }
  dialog {
    box-sizing: border-box;
    width: min(560px, calc(100vw - 24px));
    max-height: calc(100dvh - 24px);
    padding: 20px;
    border: 1px solid var(--color-border);
    border-radius: 8px;
    background: var(--color-surface);
    color: var(--color-text);
    font-family: system-ui, sans-serif;
    line-height: 1.45;
  }
  dialog::backdrop {
    background: #0c0f13cc;
  }
  .slogan {
    margin: 0 0 8px;
    font-size: 13px;
  }
  h2 {
    margin: 0;
    font-size: 18px;
  }
  p {
    margin: 12px 0 0;
    color: var(--color-text-secondary);
  }
  pre {
    margin: 12px 0 0;
    padding: 10px 12px;
    border-radius: 6px;
    background: var(--color-background);
    font-size: 13px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .copy {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-top: 8px;
  }
  .copy span {
    color: var(--color-text-secondary);
    font-size: 13px;
  }
  form {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 16px;
  }
  a {
    margin-left: auto;
    padding: 12px 0;
    color: var(--color-text-secondary);
  }
  button:focus-visible,
  a:focus-visible {
    outline-offset: 2px;
  }
</style>
