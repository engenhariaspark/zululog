<script lang="ts">
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';

  /** Troca rápida do perfil de estação (só aparece com mais de um perfil). */
</script>

{#if app.profiles.list.length > 1}
  <select class="prof" value={app.profiles.active} onchange={(e) => app.switchProfile(e.currentTarget.value)} title={t('Perfil de estação')} aria-label={t('Perfil de estação')}>
    {#each app.profiles.list as p (p.id)}<option value={p.id}>{p.name} · {p.station.call || '—'}</option>{/each}
  </select>
{/if}

<style>
  .prof {
    width: auto;
    max-width: 190px;
    padding: 2px 6px;
    font-size: 12px;
    height: auto;
    border-color: #f59e0b88;
    color: var(--t-warn, #fbbf24);
    background: transparent;
  }
  .prof option {
    color: var(--text);
    background: var(--panel);
  }
</style>
