<script lang="ts">
  /** Lista de países do DXCC, em ordem; quem só vale no WAE fica de fora. O nome que não está na base continua mostrado. */
  import { app } from '../lib/app.svelte';
  import { dxccCountries } from '../lib/station';
  import type { Entity } from '../lib/types';

  let { value, onpick }: { value: string; onpick: (e: Entity) => void } = $props();
  const list = $derived(dxccCountries(app.cty.entities));
  function pick(name: string) {
    const e = list.find((x) => x.name === name);
    if (e) onpick(e);
  }
</script>

<select {value} onchange={(e) => pick(e.currentTarget.value)}>
  {#if !list.some((e) => e.name === value)}<option {value}>{value || '—'}</option>{/if}
  {#each list as e (e.name)}<option value={e.name}>{e.name} ({e.prefix})</option>{/each}
</select>
