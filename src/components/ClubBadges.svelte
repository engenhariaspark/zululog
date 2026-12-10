<script lang="ts">
  import { clubs } from '../lib/clubs.svelte';
  import { t } from '../lib/i18n';

  /** Selos dos clubes de que o indicativo é sócio. */
  let { call }: { call: string } = $props();
  const list = $derived(call.length >= 3 ? clubs.of(call) : []);
</script>

{#if list.length}
  <span class="clubs">
    {#each list as m (m.club.id)}
      <span class="club" title={t('Sócio do {0}', m.club.name)}>{m.club.name}{m.nr ? ' ' + m.nr : ''}</span>
    {/each}
  </span>
{/if}

<style>
  .clubs {
    display: inline-flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .club {
    font-size: 11px;
    font-weight: 600;
    padding: 1px 7px;
    border-radius: 10px;
    background: #8b5cf633;
    border: 1px solid #8b5cf6;
    color: var(--text);
    white-space: nowrap;
  }
</style>
