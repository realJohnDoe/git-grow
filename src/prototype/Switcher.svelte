<!-- PROTOTYPE for issue #118, not for main: switches between the variants. -->
<script lang="ts">
  import { LIMITS, proto, set, VARIANTS } from './state.svelte.ts'
  let open = $state(false)
  const limited = $derived(proto.variant === 'limit' || proto.variant === 'unfold')
  const zooms = $derived(proto.variant === 'zoom' || proto.variant === 'limit')
</script>

{#if open}
  <div class="more">
    <p>{VARIANTS.find((v) => v.id === proto.variant)?.about}</p>
    {#if limited}
      <div class="row">
        <span>Nodes at most</span>
        {#each LIMITS as n (n)}
          <button type="button" aria-pressed={proto.limit === n} onclick={() => set({ limit: n })}>{n}</button>
        {/each}
      </div>
    {/if}
    {#if zooms}
      <label><input type="checkbox" checked={proto.follow} onchange={(e) => set({ follow: e.currentTarget.checked })} /> Zoom follows the Directory while playing</label>
      <label><input type="checkbox" checked={proto.fileZoom} onchange={(e) => set({ fileZoom: e.currentTarget.checked })} /> Picking a File zooms to its Directory</label>
    {/if}
    <p class="facts">{proto.facts}</p>
  </div>
{/if}
<div class="bar" role="group" aria-label="Prototype variant">
  {#each VARIANTS as v (v.id)}
    <button type="button" aria-pressed={proto.variant === v.id} onclick={() => set({ variant: v.id })}>{v.name}</button>
  {/each}
  <button type="button" aria-expanded={open} onclick={() => (open = !open)}>Options</button>
</div>

<style>
  /* Its own strip under the page, so that it covers none of it. */
  .bar {
    position: fixed;
    z-index: 10;
    left: 0;
    right: 0;
    bottom: 0;
    height: 48px;
    display: flex;
    justify-content: center;
    gap: 2px;
    background: #ffd84d;
  }
  button {
    height: 44px;
    margin: 2px 0;
    padding: 0 11px;
    border: 0;
    border-radius: 6px;
    background: transparent;
    color: #17130a;
    font: 600 14px system-ui;
    cursor: pointer;
  }
  button[aria-pressed='true'] {
    background: #17130a;
    color: #ffd84d;
  }
  .more {
    position: fixed;
    z-index: 10;
    right: 8px;
    bottom: 56px;
    width: min(360px, calc(100vw - 16px));
    box-sizing: border-box;
    padding: 12px;
    border-radius: 8px;
    background: #ffd84d;
    color: #17130a;
    font-size: 14px;
  }
  .more p {
    margin: 0 0 6px;
  }
  .more .facts {
    margin: 6px 0 0;
    font-size: 13px;
  }
  .row,
  label {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
  }
  .row button {
    padding: 0 9px;
  }
</style>
