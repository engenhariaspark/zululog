<script lang="ts">
  import { t } from '../lib/i18n';
  import { onDestroy } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { cluster, clusterAddress } from '../lib/net.svelte';
  import { CLUSTERS, type SpotItem } from '../lib/spots';
  import { alertFor, matrixIndex, type Alert } from '../lib/worked';
  import BandMap from './BandMap.svelte';
  import { alerts } from '../lib/alerts.svelte';
  import { rig } from '../lib/rig.svelte';
  import { spotCommand } from '../lib/spotout';

  // mandar spot: o indicativo e a frequência do QSO de agora (ou do último gravado)
  let spotOpen = $state(false);
  let spCall = $state('');
  let spFreq = $state('');
  let spText = $state('');
  let spMsg = $state('');
  function openSpot() {
    const last = app.log[app.log.length - 1];
    const call = app.draft.call || last?.call || '';
    const mhz = Number(app.draft.freq) || (rig.live.connected && rig.live.freqHz ? rig.live.freqHz / 1e6 : 0) || (app.draft.call ? 0 : last?.freq ?? 0);
    spCall = call;
    spFreq = mhz ? (mhz * 1000).toFixed(1) : '';
    spText = app.draft.call ? app.draft.mode : last?.mode ?? '';
    spMsg = '';
    spotOpen = true;
  }
  async function sendSpot(e: Event) {
    e.preventDefault();
    const line = spotCommand(Number(spFreq.replace(',', '.')) / 1000, spCall, spText);
    if (!line) {
      spMsg = t('Confira o indicativo e a frequência (em kHz).');
      return;
    }
    await cluster.send(line);
    spMsg = t('Mandado: {0}', line);
    spotOpen = false;
  }

  let showAlerts = $state(false);
  const srcLabel = (id?: string) => (id === 'cwdec' ? t('Decod. CW') : id && id !== 'main' ? (CLUSTERS.find((c) => c.id === id)?.label.split(' — ')[0].split(' (')[0] ?? id) : '');
  const extras = $derived(Object.entries(cluster.sources));

  /** Spots ao vivo, coloridos pelo que valem para o seu log. */
  let band = $state('');
  let onlyNeeded = $state(false);
  let showConsole = $state(false);
  let mode = $state<'lista' | 'banda'>((localStorage.getItem('zululog.cluster.view') as 'lista' | 'banda') || 'lista');
  $effect(() => localStorage.setItem('zululog.cluster.view', mode));
  function alertOf(s: SpotItem): Alert | undefined {
    const info = app.lookup(s.call);
    return info ? alertFor(index(info), s.band, s.mode) : undefined;
  }
  let cmd = $state('');
  let now = $state(Date.now());
  const tick = setInterval(() => (now = Date.now()), 30_000);
  onDestroy(() => clearInterval(tick));

  const index = $derived(matrixIndex(app.log));
  const node = $derived(CLUSTERS.find((c) => c.id === cluster.cfg.nodeId));
  const addr = $derived(clusterAddress(cluster.cfg));

  interface Row extends SpotItem {
    country: string;
    alert?: Alert;
  }

  const rows = $derived.by(() => {
    const out: Row[] = [];
    for (const s of cluster.spots) {
      if (band && s.band !== band) continue;
      const info = app.lookup(s.call);
      const alert = info ? alertFor(index(info), s.band, s.mode) : undefined;
      if (onlyNeeded && (!alert || alert === 'WORKED' || alert === 'CONFIRMED')) continue;
      out.push({ ...s, country: info?.name ?? '', alert });
      if (out.length >= 150) break;
    }
    return out;
  });

  const bands = $derived([...new Set(cluster.spots.map((s) => s.band))].sort((a, b) => parseFloat(b) - parseFloat(a)));

  const TIP: Record<Alert, string> = {
    NEW_ONE: t('País novo'),
    NEW_BAND: t('Banda nova para esse país'),
    NEW_MODE: t('Modo novo para esse país'),
    NEW_SLOT: t('Banda/modo novo'),
    WORKED: t('Já trabalhado, sem confirmação'),
    CONFIRMED: t('Já confirmado'),
  };

  const age = (at: number) => Math.round((now - at) / 60000);

  async function sendCmd(e: Event) {
    e.preventDefault();
    await cluster.send(cmd);
    cmd = '';
  }

  let consoleEl = $state<HTMLDivElement>();
  $effect(() => {
    void cluster.lines.length;
    if (consoleEl) consoleEl.scrollTop = consoleEl.scrollHeight;
  });
</script>

<section class="panel cluster">
  <div class="panel-title head">
    <span class="dot" class:on={cluster.state.connected} class:err={!!cluster.state.error}></span>
    <span class="name" title="{addr.host}:{addr.port}">{t('DX Cluster · {0}', node?.label.split(' — ')[0].split(' (')[0] ?? addr.host ?? '—')}</span>
    {#each extras as [id, st] (id)}
      <span class="dot" class:on={st.connected} class:err={!!st.error} title={`${srcLabel(id)}${st.error ? ': ' + st.error : st.connected ? t(' · conectado') : ''}`}></span>
    {/each}
    <span class="sp"></span>
    {#if cluster.state.connected}<button class="ghost small" onclick={() => (spotOpen ? (spotOpen = false) : openSpot())} title={t('Mandar spot para o cluster')}>📣</button>{/if}
    <button class="ghost small bell" class:has={alerts.unseen > 0} onclick={() => { showAlerts = !showAlerts; alerts.seen(); }} title={t('Alertas do cluster')}>🔔{#if alerts.unseen}<b>{alerts.unseen}</b>{/if}</button>
    {#if cluster.cfg.enabled}
      <button class="ghost small" onclick={() => (showConsole = !showConsole)} title={t('Console do cluster (comandos)')}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M12 15h5"/></svg></button>
      <button class="ghost small" onclick={() => cluster.disconnect()} title={t('Desconectar')}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v9M6.3 6.3a8 8 0 1 0 11.4 0"/></svg></button>
    {:else}
      <button class="small" onclick={() => cluster.connect()} disabled={!app.station.call}>{t('Conectar')}</button>
    {/if}
    <button class="ghost small" onclick={() => app.openSettings('cluster')} title={t('Escolher cluster')}><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>
  </div>

  {#if cluster.cfg.enabled || cluster.spots.length}
    <div class="filters">
      <span class="seg">
        <button class:sel={mode === 'lista'} onclick={() => (mode = 'lista')}>{t('Lista')}</button>
        <button class:sel={mode === 'banda'} onclick={() => (mode = 'banda')} title={t('Régua da banda do QSO/rádio')}>{t('Banda {0}', app.draft.band)}</button>
      </span>
      {#if mode === 'lista'}
      <select bind:value={band} title={t('Banda')}>
        <option value="">{t('Todas')}</option>
        {#each bands as b (b)}<option value={b}>{b}</option>{/each}
      </select>
      {/if}
      <label class="ck"><input type="checkbox" bind:checked={onlyNeeded} /> {t('Só os que preciso')}</label>
    </div>

    {#if showAlerts}
      <div class="alerts">
        <div class="ahead">
          <b>{t('Alertas')}</b>
          <span class="sp"></span>
          <button class="ghost small" onclick={() => app.openSettings('alertas')}>{t('Regras…')}</button>
          {#if alerts.hits.length}<button class="ghost small" onclick={() => (alerts.hits = [])}>{t('Limpar')}</button>{/if}
        </div>
        {#each alerts.hits as h (h.at + h.spot.call)}
          <button class="spot {h.alert ?? ''}" onclick={() => app.takeSpot(h.spot)} title={`${h.rule} · ${h.country} · ${t('por')} ${h.spot.spotter}${h.spot.comment ? ' · ' + h.spot.comment : ''}`}>
            <span class="mono f">{h.spot.freqKhz.toFixed(1)}</span>
            <span class="mono c">{h.spot.call}</span>
            <span class="m">{h.spot.mode}</span>
            <span class="co">{h.rule} · {h.country}</span>
            <span class="mono a">{age(h.at) < 1 ? t('agora') : `${age(h.at)}m`}</span>
          </button>
        {:else}
          <div class="empty">{alerts.cfg.enabled ? t('Nenhum alerta ainda.') : t('Alertas desligados (Configurações → Alertas).')}</div>
        {/each}
      </div>
    {/if}

    {#if spotOpen}
      <form class="spot" onsubmit={sendSpot}>
        <input class="mono c" bind:value={spCall} placeholder={t('Indicativo')} aria-label={t('Indicativo')} />
        <input class="mono f" bind:value={spFreq} placeholder="kHz" aria-label={t('Frequência em kHz')} />
        <input class="txt" bind:value={spText} placeholder={t('comentário (até 30 letras)')} maxlength="30" aria-label={t('Comentário')} />
        <button class="small" type="submit">{t('Mandar spot')}</button>
      </form>
    {/if}
    {#if spMsg}<div class="spmsg mono">{spMsg}</div>{/if}

    {#if showConsole}
      <div class="console mono" bind:this={consoleEl}>
        {#each cluster.lines as l, i (i)}<div>{l}</div>{/each}
      </div>
      <form class="cmd" onsubmit={sendCmd}>
        <input class="mono" bind:value={cmd} placeholder={t('comando (ex.: sh/dx 20, sh/wwv)')} />
        <button class="small" type="submit">{t('Enviar')}</button>
      </form>
    {/if}

    {#if mode === 'banda'}
      <BandMap
        spots={onlyNeeded ? cluster.spots.filter((s) => { const a = alertOf(s); return a && a !== 'WORKED' && a !== 'CONFIRMED'; }) : cluster.spots}
        {alertOf}
      />
    {:else}
    <div class="list">
      {#each rows as s (s.call + s.band + s.freqKhz)}
        <button class="spot {s.alert ?? ''}" onclick={() => app.takeSpot(s)} title={t('{0}{1} · por {2}{3}', s.alert ? TIP[s.alert] + ' · ' : '', s.country, s.spotter, s.comment ? ' · ' + s.comment : '')}>
          <span class="mono f">{s.freqKhz.toFixed(1)}</span>
          <span class="mono c">{s.call}</span>
          <span class="m">{s.mode}</span>
          <span class="co">{#if srcLabel(s.source)}<i class="src">{srcLabel(s.source)}</i>{/if}{s.country || s.comment}</span>
          <span class="mono a">{age(s.at) < 1 ? t('agora') : `${age(s.at)}m`}</span>
        </button>
      {:else}
        <div class="empty">
          {#if cluster.state.error}⚠ {cluster.state.error}
          {:else if cluster.state.connected}{t('Conectado. Esperando spots…')}
          {:else if cluster.cfg.enabled}{t('Conectando…')}
          {:else}{t('Nenhum spot.')}{/if}
        </div>
      {/each}
    </div>
    {/if}
    <div class="legend">
      <span class="k NEW_ONE">{t('País novo')}</span><span class="k NEW_BAND">{t('Banda/modo')}</span><span class="k WORKED">{t('Trab.')}</span><span
        class="k CONFIRMED">{t('Conf.')}</span
      >
    </div>
  {:else}
    <div class="soon">
      <b>{t('Spots ao vivo')}</b>
      <span>{t('Conecte a um cluster: país novo, banda nova e já confirmado aparecem em cores. Clique no spot e o rádio vai para a frequência.')}</span>
      {#if !app.station.call}<span>{t('Configure primeiro o seu indicativo.')}</span>{/if}
    </div>
  {/if}
</section>

<style>
  .spot {
    display: flex;
    gap: 6px;
    padding: 4px 8px;
  }
  .spot .c {
    width: 100px;
  }
  .spot .f {
    width: 80px;
  }
  .spot .txt {
    flex: 1;
  }
  .spmsg {
    font-size: 11px;
    color: var(--muted);
    padding: 0 8px 4px;
  }
  .cluster {
    display: flex;
    flex-direction: column;
    contain: size;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sp {
    flex: 1;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--dim);
    flex: none;
  }
  .dot.on {
    background: #22c55e;
    box-shadow: 0 0 6px #22c55e;
  }
  .dot.err {
    background: #ef4444;
  }
  .bell {
    position: relative;
    filter: grayscale(1);
    opacity: 0.7;
  }
  .bell.has {
    filter: none;
    opacity: 1;
  }
  .bell b {
    font-size: 10px;
    color: #fff;
    background: #ef4444;
    border-radius: 8px;
    padding: 0 4px;
    margin-left: 2px;
  }
  .alerts {
    max-height: 40%;
    overflow: auto;
    border-bottom: 1px solid var(--line-2);
    padding-bottom: 4px;
    flex: 0 0 auto;
  }
  .ahead {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 8px;
    font-size: 12px;
  }
  .src {
    font-style: normal;
    font-size: 10px;
    color: var(--dim);
    border: 1px solid var(--line-2);
    border-radius: 3px;
    padding: 0 3px;
    margin-right: 4px;
  }
  .small {
    padding: 2px 8px;
    font-size: 12px;
    display: inline-flex;
    align-items: center;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    align-items: center;
    padding: 6px 10px;
    border-bottom: 1px solid var(--line);
  }
  .seg {
    display: inline-flex;
  }
  .seg button {
    padding: 2px 8px;
    font-size: 12px;
    border-radius: 0;
    background: transparent;
    border: 1px solid var(--line-2);
    color: var(--muted);
  }
  .seg button:first-child {
    border-radius: 6px 0 0 6px;
  }
  .seg button:last-child {
    border-radius: 0 6px 6px 0;
    border-left: 0;
  }
  .seg button.sel {
    color: var(--text);
    background: #22d3ee1f;
    border-color: var(--accent);
  }
  .filters select {
    width: auto;
    padding: 2px 6px;
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
  }
  .ck input {
    width: auto;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
  .spot {
    display: grid;
    grid-template-columns: 62px 84px 40px 1fr 34px;
    gap: 6px;
    width: 100%;
    text-align: left;
    padding: 3px 10px;
    border: 0;
    border-left: 3px solid transparent;
    border-radius: 0;
    background: none;
    font-size: 12px;
    color: var(--muted);
    cursor: pointer;
  }
  .spot:hover {
    background: var(--panel-2);
  }
  .spot .c {
    color: var(--text);
    font-weight: 600;
  }
  .spot .f {
    color: var(--accent);
  }
  .co {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .a {
    text-align: right;
    color: var(--dim);
  }
  .spot.NEW_ONE {
    border-left-color: #ef4444;
    background: #ef444418;
  }
  .spot.NEW_ONE .c {
    color: #fca5a5;
  }
  .spot.NEW_BAND,
  .spot.NEW_MODE,
  .spot.NEW_SLOT {
    border-left-color: #f59e0b;
  }
  .spot.NEW_BAND .c,
  .spot.NEW_MODE .c,
  .spot.NEW_SLOT .c {
    color: #fcd34d;
  }
  .spot.WORKED {
    border-left-color: #3b82f6;
  }
  .spot.CONFIRMED {
    opacity: 0.6;
    border-left-color: #22c55e;
  }
  .legend {
    display: flex;
    white-space: nowrap;
    gap: 10px;
    padding: 5px 10px;
    border-top: 1px solid var(--line);
    font-size: 11px;
    color: var(--muted);
  }
  .k::before {
    content: '';
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 2px;
    margin-right: 4px;
  }
  .k.NEW_ONE::before {
    background: #ef4444;
  }
  .k.NEW_BAND::before {
    background: #f59e0b;
  }
  .k.WORKED::before {
    background: #3b82f6;
  }
  .k.CONFIRMED::before {
    background: #22c55e;
  }
  .console {
    height: 110px;
    overflow-y: auto;
    font-size: 11px;
    padding: 4px 10px;
    background: #020617;
    color: #94a3b8;
    border-bottom: 1px solid var(--line);
    white-space: pre-wrap;
    word-break: break-all;
  }
  .cmd {
    display: flex;
    gap: 6px;
    padding: 6px 10px;
    border-bottom: 1px solid var(--line);
  }
  .cmd input {
    flex: 1;
    padding: 3px 6px;
  }
  .empty,
  .soon {
    padding: 20px;
    text-align: center;
    color: var(--muted);
    font-size: 13px;
  }
  .soon {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 8px;
  }
  .soon b {
    color: var(--text);
  }
</style>
