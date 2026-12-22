<script lang="ts">
  import { namePieces } from './words.ts'

  /** One line, cut short with an ellipsis. `flat` leaves the pieces to the flex line around them. */
  const { text, flat }: { text: string; flat?: boolean } = $props()
</script>

<span class={['cut', flat && 'flat']}>{#each namePieces(text) as piece, i (i)}<span>{piece}</span>{/each}</span>

<style>
  .cut {
    display: flex;
    min-width: 0;
    white-space: pre;
  }
  .flat {
    display: contents;
  }
  span span {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* The name is the same for both Authors, so it gives way first, then the local part, and the domain not at all. */
  span span:first-child:not(:only-child) {
    flex-shrink: 4;
    min-width: 1.5em;
  }
  span span:nth-child(2) {
    min-width: 1.1em;
  }
  span span:nth-child(3) {
    flex-shrink: 0;
  }
</style>
