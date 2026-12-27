<script lang="ts">
  import { namePieces } from './words.ts'

  /**
   * One line, cut short with an ellipsis at its end. `flat` is for a line shared with others: it cuts the name
   * and an email after it each on its own, and leaves the pieces to the flex line around them.
   */
  const { text, flat }: { text: string; flat?: boolean } = $props()
</script>

<span class={['cut', flat && 'flat']}>{#each flat ? namePieces(text) : [text] as piece, i (i)}<span>{piece}</span>{/each}</span>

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
  /* The name is what is read, so the email gives way first, from its end: the domain, then the local part. */
  span span:first-child:not(:only-child) {
    flex-shrink: 1;
  }
  span span:nth-child(2) {
    flex-shrink: 200;
    min-width: 1.1em;
  }
  span span:nth-child(3) {
    flex-shrink: 1000;
  }
  /* Two names share a flat line: neither loses a letter while there is an email left to cut. */
  .flat span:nth-child(2) {
    flex-shrink: 1e5;
  }
  .flat span:nth-child(3) {
    flex-shrink: 1e10;
  }
</style>
