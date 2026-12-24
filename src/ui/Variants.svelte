<script lang="ts">
  // PROTOTYPE for #143, to be thrown away: chooses how the sheet behaves.
  import { QUESTIONS, variant, vary } from './sheet.svelte.ts'

  let open = $state(false)
  const questions = Object.entries(QUESTIONS) as [keyof typeof QUESTIONS, { label: string; options: Record<string, string> }][]
</script>

<div class="proto">
  <button type="button" class="toggle" aria-expanded={open} onclick={() => (open = !open)}>{open ? 'Done' : 'Variants'}</button>
  {#if open}
    <div class="panel">
      {#each questions as [id, { label, options }] (id)}
        <fieldset>
          <legend>{label}</legend>
          {#each Object.entries(options) as [value, text] (value)}
            <label class={{ on: variant[id] === value }}>
              <input type="radio" name={id} {value} checked={variant[id] === value} onchange={() => vary(id, value)} />
              {text}
            </label>
          {/each}
        </fieldset>
      {/each}
    </div>
  {/if}
</div>

<style>
  .proto {
    position: fixed;
    z-index: 5;
    /* Beside the headline, below the menu. */
    top: 58px;
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    font-family: system-ui, sans-serif;
    font-size: 14px;
    color: #f2f6fa;
    pointer-events: none;
  }
  .proto > * {
    pointer-events: auto;
  }
  .toggle {
    height: 28px;
    padding: 0 12px;
    border: 1px dashed #7fd1ae;
    border-right: 0;
    border-radius: 8px 0 0 8px;
    background: #14261f;
    color: #bff0db;
    font: inherit;
    font-size: 13px;
    cursor: pointer;
  }
  .panel {
    width: min(340px, 100vw);
    box-sizing: border-box;
    padding: 10px 12px 12px;
    border: 1px dashed #7fd1ae;
    background: #14261f;
  }
  fieldset {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
    margin: 0 0 8px;
    padding: 0;
    border: 0;
  }
  legend {
    padding: 0 0 4px;
    color: #bff0db;
  }
  label {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 44px;
    border: 1px solid #3f6b5a;
    border-radius: 6px;
    text-align: center;
    cursor: pointer;
  }
  label.on {
    background: #7fd1ae;
    color: #0c0f13;
    font-weight: 600;
  }
  input {
    position: absolute;
    opacity: 0;
  }
  label:has(:focus-visible),
  .toggle:focus-visible {
    outline: 2px solid #f2f6fa;
    outline-offset: 1px;
  }
</style>
