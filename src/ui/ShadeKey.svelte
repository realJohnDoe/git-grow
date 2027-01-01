<script lang="ts">
  import { shades } from '../heat'
  import { anySelected, view } from './state.svelte.ts'
  import { colorFor, rgb } from './words.ts'

  const { lift }: { lift?: string } = $props()
  // The key shows the shades of what the tree is in.
  const keyShades = $derived(shades(rgb(colorFor(anySelected()))).map((c) => `#${c.toString(16).padStart(6, '0')}`))
</script>

<div class="shades" style:transform={lift}>
  Older {#each keyShades as c (c)}<i style:background={c}></i>{/each} Recent
</div>

<style>
  .shades {
    position: absolute;
    z-index: 1;
    right: 16px;
    bottom: 2px;
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: var(--small-size);
    color: var(--muted);
    pointer-events: none;
  }
  .shades i {
    flex: none;
    width: 9px;
    height: 9px;
    border-radius: 50%;
  }
</style>
