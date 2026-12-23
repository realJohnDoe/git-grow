<!-- PROTOTYPE for issue #118, not for main: switches between the variants. -->
<script lang="ts">
  import { proto, set, VARIANTS } from './state.svelte.ts'
  let open = $state(false)
</script>

{#snippet choice(name: string, options: [string, boolean, Partial<typeof proto>][])}
  <div class="row">
    <span>{name}</span>
    {#each options as [label, on, change] (label)}
      <button type="button" aria-pressed={on} onclick={() => set(change)}>{label}</button>
    {/each}
  </div>
{/snippet}

{#if open}
  <div class="more">
    <p>{VARIANTS.find((v) => v.id === proto.variant)?.about}</p>
    {@render choice('Detail', [['Less', proto.detail === 0.6, { detail: 0.6 }], ['Normal', proto.detail === 1, { detail: 1 }], ['More', proto.detail === 1.6, { detail: 1.6 }]])}
    {#if proto.variant === 'tree'}
      {@render choice('Outlines', [['Off', !proto.outlines, { outlines: false }], ['On', proto.outlines, { outlines: true }]])}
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
  .row {
    display: flex;
    align-items: center;
    gap: 6px;
    min-height: 44px;
  }
  .row span {
    width: 76px;
  }
  .row button {
    padding: 0 8px;
  }
</style>
