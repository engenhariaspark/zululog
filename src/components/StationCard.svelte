<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import type { CallData } from '../lib/qrz';
  import { isTauri } from '../lib/store';

  /** Ficha da estação vinda do QRZ.com/HamQTH: foto grande, nome, endereço, licença e QSL. */
  let { d, km, az, fit = false }: { d: CallData; km?: number; az?: number; fit?: boolean } = $props();
  let bigPhoto = $state(false);

  /**
   * fit: a ficha se ajusta ao painel (como no Log4OM). Ela é montada numa largura que,
   * depois de escalada, ocupa o painel inteiro; a escala sai da altura natural medida.
   * A escala muda a largura, que muda a altura: repete algumas vezes até assentar.
   */
  let aw = $state(0);
  let ah = $state(0);
  let nh = $state(0);
  let scale = $state(1);
  let tries = 0;
  $effect(() => {
    void d;
    void aw;
    void ah;
    tries = 0;
  });
  $effect(() => {
    if (!fit || !aw || !ah || !nh) return;
    const want = Math.max(0.5, Math.min(1.3, (ah - 2) / nh, aw / 380));
    if (Math.abs(want - scale) > 0.01 && tries++ < 8) scale = want;
  });

  async function open(url?: string) {
    if (!url) return;
    const u = /^https?:\/\//.test(url) ? url : `https://${url}`;
    if (isTauri()) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('open_url', { url: u }).catch(() => undefined);
    } else window.open(u, '_blank');
  }

  const place = $derived([d.qth, d.state, d.zip].filter(Boolean).join(', '));
  const age = $derived(d.born && /^\d{4}$/.test(d.born) ? new Date().getUTCFullYear() - Number(d.born) : undefined);
</script>

{#snippet body()}
<div class="card" class:fit bind:offsetHeight={nh} style={fit && aw ? `width:${aw / scale}px;transform:scale(${scale})` : ''}>
  {#if d.image}
    <button class="photo" onclick={() => (bigPhoto = true)} title={t('Ver maior')}>
      <img src={d.image} alt={d.call} referrerpolicy="no-referrer" />
    </button>
  {/if}
  <div class="info">
    <div class="top">
      <span class="name">{d.name ?? d.call}</span>
      {#if d.nick && d.name && !d.name.includes(d.nick)}<span class="nick">"{d.nick}"</span>{/if}
    </div>
    {#if d.street}<div class="line">{d.street}</div>{/if}
    {#if place}<div class="line">{place}</div>{/if}
    {#if d.country}<div class="line strong">{d.country}{d.county ? ` · ${d.county}` : ''}</div>{/if}

    <div class="facts">
      {#if d.grid}<span><i>{t('Grid')}</i><b class="mono">{d.grid}</b></span>{/if}
      {#if d.lat !== undefined && d.lon !== undefined}<span><i>{t('Lat/Lon')}</i><b class="mono">{d.lat.toFixed(2)}, {d.lon.toFixed(2)}</b></span>{/if}
      {#if km !== undefined}<span><i>{t('Distância')}</i><b class="mono">{Math.round(km).toLocaleString(LOCALE)} km</b></span>{/if}
      {#if az !== undefined}<span><i>{t('Rumo')}</i><b class="mono">{Math.round(az)}°</b></span>{/if}
      {#if d.cqz}<span><i>CQ</i><b class="mono">{d.cqz}</b></span>{/if}
      {#if d.ituz}<span><i>ITU</i><b class="mono">{d.ituz}</b></span>{/if}
      {#if d.iota}<span><i>{t('IOTA')}</i><b class="mono">{d.iota}</b></span>{/if}
      {#if d.licClass}<span><i>{t('Classe')}</i><b>{d.licClass}</b></span>{/if}
      {#if d.expires}<span><i>{t('Licença até')}</i><b class="mono">{d.expires.split('-').reverse().join('/')}</b></span>{/if}
      {#if age}<span><i>{t('Idade')}</i><b class="mono">{t('{0} anos', age)}</b></span>{/if}
    </div>

    <div class="tags">
      {#if d.lotw}<em class="ok">{t('LoTW')}</em>{/if}
      {#if d.eqsl}<em class="ok">{t('eQSL')}</em>{/if}
      {#if d.qslVia}<em title={t('QSL via')}>{t('QSL: {0}', d.qslVia)}</em>{/if}
      {#if d.aliases}<em title={t('Outros indicativos')}>{t('Também: {0}', d.aliases)}</em>{/if}
    </div>

    <div class="links">
      {#if d.email}<span class="mono mail" title={t('E-mail')}>{d.email}</span>{/if}
      {#if d.url}<button class="ghost small" onclick={() => open(d.url)}>{t('Site')}</button>{/if}
      {#if d.page}<button class="ghost small" onclick={() => open(d.page)}>{t('Abrir no {0}', d.source)}</button>{/if}
    </div>
  </div>
</div>
{/snippet}

{#if fit}
  <div class="fitbox" bind:clientWidth={aw} bind:clientHeight={ah}>{@render body()}</div>
{:else}
  {@render body()}
{/if}

{#if bigPhoto && d.image}
  <button class="zoom" onclick={() => (bigPhoto = false)} title={t('Fechar')}>
    <img src={d.image} alt={d.call} referrerpolicy="no-referrer" />
    <span>{d.call} · {d.name ?? ''}</span>
  </button>
{/if}

<style>
  .fitbox {
    position: relative;
    overflow: hidden;
    min-height: 0;
    height: 100%;
  }
  .card.fit {
    position: absolute;
    top: 0;
    left: 0;
    transform-origin: 0 0;
  }
  .card {
    display: flex;
    gap: 16px;
    align-items: flex-start;
    padding: 12px;
    border: 1px solid var(--line-2);
    border-radius: 10px;
    background: linear-gradient(135deg, #0f2440, var(--panel-2));
  }
  .photo {
    padding: 0;
    border: 0;
    background: none;
    flex: none;
    cursor: zoom-in;
  }
  .photo img {
    width: 170px;
    height: 200px;
    object-fit: cover;
    border-radius: 8px;
    border: 1px solid var(--line-2);
    display: block;
  }
  .info {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .top {
    display: flex;
    align-items: baseline;
    gap: 8px;
    flex-wrap: wrap;
  }
  .name {
    font-size: 22px;
    font-weight: 700;
    color: var(--text);
  }
  .nick {
    color: var(--muted);
  }
  .line {
    font-size: 14px;
    color: var(--muted);
  }
  .line.strong {
    color: var(--text);
    font-weight: 600;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    margin-top: 6px;
  }
  .facts span {
    display: flex;
    flex-direction: column;
  }
  .facts i {
    font-style: normal;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
  }
  .facts b {
    font-size: 14px;
  }
  .tags {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    margin-top: 4px;
  }
  .tags em {
    font-style: normal;
    font-size: 12px;
    padding: 2px 8px;
    border-radius: 5px;
    background: var(--panel);
    border: 1px solid var(--line-2);
    color: var(--text);
  }
  .tags em.ok {
    border-color: #22c55e88;
    color: #86efac;
  }
  .links {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin-top: 4px;
  }
  .mail {
    font-size: 12px;
    color: var(--accent);
  }
  .small {
    padding: 3px 10px;
    font-size: 12px;
  }
  .zoom {
    position: fixed;
    inset: 0;
    z-index: 80;
    background: #000c;
    border: 0;
    border-radius: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    cursor: zoom-out;
  }
  .zoom img {
    max-width: 80vw;
    max-height: 80vh;
    border-radius: 10px;
  }
  .zoom span {
    color: #fff;
    font-size: 16px;
  }
</style>
