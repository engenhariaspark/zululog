<script lang="ts">
  import { t } from '../lib/i18n';
  import type { ClusterSettings } from '../lib/net.svelte';
  import { CLUSTERS } from '../lib/spots';

  /** Escolha do DX Cluster: lista mundial testada ou endereço próprio. */
  let { c }: { c: ClusterSettings } = $props();
  const regions = [...new Set(CLUSTERS.map((n) => n.region))];
</script>

<label class="ck big"><input type="checkbox" bind:checked={c.enabled} /> {t('Conectar ao DX Cluster ao abrir o programa')}</label>
<label
  >{t('Cluster')}
  <select bind:value={c.nodeId}>
    {#each regions as r (r)}
      <optgroup label={r}>
        {#each CLUSTERS.filter((n) => n.region === r) as n (n.id)}<option value={n.id}>{n.label} — {n.host}:{n.port}</option>{/each}
      </optgroup>
    {/each}
    <option value="custom">{t('Outro endereço…')}</option>
  </select>
</label>
{#if c.nodeId === 'custom'}
  <div class="grid">
    <label>{t('Endereço')} <input class="mono" bind:value={c.host} placeholder={t('dxc.exemplo.net')} /></label>
    <label>{t('Porta')} <input class="mono" type="number" bind:value={c.port} /></label>
  </div>
{/if}
<label
  >{t('Comandos depois de entrar (opcional, um por linha)')}
  <textarea class="mono" rows="2" bind:value={c.init} placeholder={t('set/skimmer\nset/ft8')}></textarea>
</label>
<p class="note">
  {t('O ZuluLog entra com o seu indicativo. Clusters da América do Norte trazem mais spots do mundo todo; o')} <b>RBN</b> {t('traz o que os skimmers ouvem (bom para ver se o seu sinal está chegando). Todos foram testados no ar em dezembro de 2026.')}
</p>

<style>
  .grid {
    display: grid;
    grid-template-columns: 2fr 1fr;
    gap: 10px;
  }
  textarea {
    resize: vertical;
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
  }
  .ck input {
    width: auto;
  }
  .ck.big {
    font-size: 14px;
    font-weight: 600;
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .note b {
    color: var(--text);
  }
</style>
