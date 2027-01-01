<script lang="ts">
  import { actions } from './state.svelte.ts'

  /** On a phone the button's name is shorter, and the slogan, which the header has no room for, is in the dialog. */
  let { phone, hidden }: { phone: boolean; hidden: boolean } = $props()

  /** Shown and copied as they are: the backslash joins the last two lines, so nothing may follow it. */
  const commands = `git clone https://github.com/realJohnDoe/git-grow
cd git-grow
pnpm install
pnpm exec tsx cli/main.ts --repo ../your-repo \\
  -o your-repo.history.json`

  let dialog = $state<HTMLDialogElement>()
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

  function choose() {
    dialog!.close()
    actions.chooseFile()
  }
</script>

<button type="button" class="control own" {hidden} aria-haspopup="dialog" onclick={() => dialog!.showModal()}>{phone ? 'Open yours' : 'Open your own repo'}</button>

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
    <button type="button" class="control" onclick={copy}>Copy</button>
    <span role="status">{copyStatus}</span>
  </div>
  <p>Cloned git-grow before? Run <code>git pull</code> first: a History File only works with the version of git-grow that made it.</p>
  <p>
    One person listed twice? Add a <a href="https://git-scm.com/docs/gitmailmap" target="_blank" rel="noopener"><code>.mailmap</code></a> file to your repository that merges their addresses, and make the History File again.
  </p>
  <p>Choose the file here or drop it anywhere on the page, or several together to see their repositories side by side. Files are read in your browser and never uploaded.</p>
  <form method="dialog">
    <!-- Else the dialog focuses the scrolling code block first. -->
    <!-- svelte-ignore a11y_autofocus -->
    <button type="button" class="control primary" autofocus onclick={choose}>Choose files</button>
    <button class="control">Close</button>
    <a href="https://github.com/realJohnDoe/git-grow#readme" target="_blank" rel="noopener">README on GitHub</a>
  </form>
  <p class="home">by <a href="https://realjohndoe.github.io/" target="_blank" rel="noopener">Johannes Döllinger</a></p>
</dialog>

<style>
  .own {
    flex: none;
    white-space: nowrap;
  }
  dialog {
    box-sizing: border-box;
    width: min(560px, calc(100vw - 24px));
    max-height: calc(100dvh - 24px);
    padding: 20px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    background: var(--bg);
    color: var(--text);
    line-height: 1.45;
  }
  dialog::backdrop {
    background: #13171dcc;
  }
  .slogan {
    margin: 0 0 8px;
    font-size: var(--small-size);
  }
  h2 {
    margin: 0;
    font-size: 18px;
  }
  p {
    margin: 12px 0 0;
    color: var(--text-2);
  }
  pre {
    margin: 12px 0 0;
    padding: 10px 12px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    font-size: var(--small-size);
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
    color: var(--text-2);
    font-size: var(--small-size);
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
    color: var(--text-2);
  }
</style>
