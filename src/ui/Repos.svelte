<script lang="ts">
  import { actions, view } from './state.svelte.ts'
  import { count } from './words.ts'

  /** The user's own repositories in the Project. `help` opens how to make a History File. */
  let { hidden, help }: { hidden: boolean; help: () => void } = $props()

  let dialog = $state<HTMLDialogElement>()
  let add = $state<HTMLButtonElement>()
  const rows = $derived(view.own ?? [])

  // What is wrong with a file is said on the page, which the panel covers.
  $effect(() => {
    if (view.error) dialog!.close()
  })

  function setEnd(name: string, first: string, value: string) {
    // While a year is being typed, the date is an early one.
    if (!value || value >= first) actions.setEnd(name, value || undefined)
  }
</script>

<button type="button" class="control open" {hidden} aria-haspopup="dialog" onclick={() => dialog!.showModal()}>Repos</button>

<dialog class="panel" bind:this={dialog} aria-labelledby="repos-title">
  <h2 id="repos-title">Repos</h2>
  {#if rows.length > 1}
    <label>Project name <input type="text" class="control" value={view.repoName} onchange={(e) => actions.renameProject(e.currentTarget.value)} /></label>
  {/if}
  <ul>
    {#each rows as repo (repo.name)}
      <li>
        <strong>{repo.name}</strong>
        <span>{count(repo.files, 'file')} · last commit {repo.last}</span>
        <div class="end">
          <label>End date <input type="date" class="control" min={repo.first} value={repo.end ?? ''} onchange={(e) => setEnd(repo.name, repo.first, e.currentTarget.value)} /></label>
          {#if repo.end}
            <button type="button" class="control" aria-label="Clear the end date of {repo.name}" onclick={() => { add!.focus(); actions.setEnd(repo.name, undefined) }}>Clear</button>
          {/if}
          <button type="button" class="control remove" aria-label="Remove {repo.name}" disabled={rows.length === 1} onclick={() => { add!.focus(); actions.removeRepo(repo.name) }}>Remove</button>
        </div>
      </li>
    {/each}
  </ul>
  <p>A repository leaves the Project as its end date ends (UTC). Its work up to then still counts.</p>
  <p>To update a repository, add its new History File under the same name.</p>
  {#if rows.length > 1}
    <p>One person listed twice? Set the same <code>mailmap.file</code> in git for every repository, and make the History Files again.</p>
  {/if}
  {#if rows.length > 1}
    <div class="save">
      <button type="button" class="control" onclick={actions.saveProject}>Save Project</button>
      <p>The file holds names, email addresses and file paths, but not the files' contents. Open it to see this Project again.</p>
    </div>
  {/if}
  <div class="actions">
    <!-- Else the dialog focuses the name field first, which opens a phone's keyboard. -->
    <!-- svelte-ignore a11y_autofocus -->
    <button type="button" class="control primary" autofocus bind:this={add} onclick={actions.chooseFile}>Add repos</button>
    <button type="button" class="control" aria-haspopup="dialog" onclick={help}>How to make a History File</button>
    <button type="button" class="control" onclick={() => dialog!.close()}>Close</button>
  </div>
</dialog>

<style>
  .open {
    flex: none;
  }
  label {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-top: 12px;
    color: var(--text-2);
  }
  input {
    border-color: var(--line);
  }
  ul {
    margin: 12px 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    padding: 12px 0;
    border-top: 1px solid var(--line);
    overflow-wrap: anywhere;
  }
  li span {
    display: block;
    color: var(--text-2);
    font-size: var(--small-size);
  }
  .end {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 8px;
  }
  .end label {
    margin-top: 8px;
  }
  .remove {
    margin-left: auto;
  }
  button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .save {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px 12px;
    margin-top: 16px;
  }
  .save p {
    flex: 1 1 240px;
    margin: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-top: 16px;
  }
</style>
