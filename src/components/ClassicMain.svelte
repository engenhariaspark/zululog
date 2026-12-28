<script lang="ts">
  import CwBar from './CwBar.svelte';
  import VoiceBar from './VoiceBar.svelte';
  import RigPanel from './RigPanel.svelte';
  import { LOCALE, t } from '../lib/i18n';
  import { onDestroy, onMount } from 'svelte';
  import { app, type BottomTab, type TopTab } from '../lib/app.svelte';
  import { MATRIX_BANDS } from '../lib/bands';
  import { callMatrix, GROUPS, alertFor, matrixIndex, type Alert } from '../lib/worked';
  import { cluster } from '../lib/net.svelte';
  import { dx } from '../lib/dxpath.svelte';
  import { prop } from '../lib/propagation.svelte';
  import { kpLabel, weatherText } from '../lib/propagation';
  import { fmtMinutes, sunTimes } from '../lib/sun';
  import { autoLookup } from '../lib/autolookup.svelte';
  import type { SpotItem } from '../lib/spots';
  import QsoEntry from './QsoEntry.svelte';
  import ClassicStats from './ClassicStats.svelte';
  import WorldMap from './WorldMap.svelte';
  import AzimuthMap from './AzimuthMap.svelte';
  import BandMap from './BandMap.svelte';
  import BandMaps from './BandMaps.svelte';
  import PropForecast from './PropForecast.svelte';
  import MissingPanel from './MissingPanel.svelte';
  import LogTable from './LogTable.svelte';
  import ClusterPanel from './ClusterPanel.svelte';
  import Awards from './Awards.svelte';
  import QslManager from './QslManager.svelte';
  import DecodePanel from './DecodePanel.svelte';
  import { decodes } from '../lib/decodes.svelte';

  autoLookup();
  onMount(() => prop.start());

  const TABS: [BottomTab, string][] = [
    ['main', t('Principal (F6)')],
    ['recent', t('QSOs recentes (F7)')],
    ['cluster', t('Cluster (F8)')],
    ['prop', t('Propagação (F9)')],
    ['before', t('Já trabalhado (F10)')],
    ['tempo', t('Tempo (F11)')],
    ['ft8', t('Alertas FT8 (F12)')],
    ['bandas', t('Mapas de banda')],
    ['falta', t('O que falta')],
    ['diplomas', t('Diplomas')],
    ['qsl', 'QSL Manager'],
  ];
  const FKEYS: Record<string, TopTab | BottomTab> = {
    F1: 'stats', F2: 'info', F3: 'awards', F4: 'my', F5: 'ext',
    F6: 'main', F7: 'recent', F8: 'cluster', F9: 'prop', F10: 'before', F11: 'tempo', F12: 'ft8',
  };

  /** F1–F5 trocam as abas de cima, F6–F11 as de baixo (e o F5 não recarrega a tela). */
  function keys(e: KeyboardEvent) {
    const tab = FKEYS[e.key];
    if (!tab || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    if (['stats', 'info', 'awards', 'my', 'ext'].includes(tab)) app.setTop(tab as TopTab);
    else app.setBottom(tab as BottomTab);
  }

  // com o WSJT-X decodificando, a coluna da direita da Principal mostra os alertas no lugar da banda-mapa
  let nowMs = $state(Date.now());
  const tk = setInterval(() => (nowMs = Date.now()), 10_000);
  onDestroy(() => clearInterval(tk));
  const ft8Live = $derived(nowMs - decodes.lastAt < 120_000);

  const call = $derived(app.draft.call.length >= 2 ? app.draft.call : '');
  const cm = $derived(call ? callMatrix(app.log, call) : {});
  const callQsos = $derived(call ? app.log.reduce((n, q) => n + (q.call === call ? 1 : 0), 0) : 0);
  const GL: Record<string, string> = { PHONE: 'PH', CW: 'CW', DIGI: 'DIG' };

  const index = $derived(matrixIndex(app.log));
  function alertOf(s: SpotItem): Alert | undefined {
    const info = app.lookup(s.call);
    return info ? alertFor(index(info), s.band, s.mode) : undefined;
  }

  // F9 / F11
  // anda com o relógio: o programa pode ficar dias aberto
  const today = $derived(new Date(nowMs));
  const mySun = $derived(dx.myPos ? sunTimes(dx.myPos.lat, dx.myPos.lon, today) : null);
  const dxSun = $derived(dx.dxPos ? sunTimes(dx.dxPos.lat, dx.dxPos.lon, today) : null);
  const COND: Record<string, string> = { Good: 'good', Fair: 'fair', Poor: 'poor' };
  const COND_TXT: Record<string, string> = { Good: t('Boa'), Fair: t('Regular'), Poor: t('Ruim') };
  $effect(() => {
    if (app.bottomTab !== 'tempo') return;
    const p = dx.dxPos ?? dx.myPos;
    if (p) void prop.weatherAt(p.lat, p.lon);
    if (dx.myPos) void prop.my.at(dx.myPos.lat, dx.myPos.lon);
  });
  const where = $derived(dx.dxPos && dx.info ? `${call} · ${dx.info.name}` : app.station.call ? t('{0} (sua estação)', app.station.call) : '');
  const fmtN = (n: number | undefined, d = 0) => (n === undefined ? '—' : n.toLocaleString(LOCALE, { maximumFractionDigits: d }));
</script>

<svelte:window onkeydown={keys} />

<div class="classic">
  <div class="topbox">
    <div class="frame entry"><QsoEntry variant="classica" /></div>
    <div class="frame stats"><ClassicStats /></div>
  </div>

  <RigPanel />
  <CwBar />
  <VoiceBar />

  <nav class="btabs">
    {#each TABS as [id, label] (id)}
      <button class:sel={app.bottomTab === id} onclick={() => app.setBottom(id)}>{label}</button>
    {/each}
  </nav>

  <div class="area" class:tall={app.bottomTab !== 'main'}>
    {#if app.bottomTab === 'main'}
      <div class="main" class:ft8={ft8Live}>
        <div class="side">
          <div class="sidehead mono">{call || '—'}{#if callQsos}<small>{t('{0} QSOs', callQsos)}</small>{/if}</div>
          <table>
            <thead><tr><th>{t('Banda')}</th>{#each GROUPS as g (g)}<th>{GL[g]}</th>{/each}</tr></thead>
            <tbody>
              {#each MATRIX_BANDS as b (b)}
                <tr class:cur={b === app.draft.band}>
                  <td class="mono">{b}</td>
                  {#each GROUPS as g (g)}
                    {@const c = cm[b]?.[g] ?? 'none'}
                    <td class="c {c}">{c === 'confirmed' ? 'C' : c === 'worked' ? 'W' : ''}</td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
        <div class="cell wm"><WorldMap /></div>
        <div class="cell azm"><AzimuthMap /></div>
        {#if ft8Live}
        <div class="cell"><DecodePanel compact /></div>
        {:else}
        <div class="cell bm">
          <div class="bmhead">{t('Banda {0}', app.draft.band)} · {t('{0} spots', cluster.spots.filter((s) => s.band === app.draft.band).length)}</div>
          <BandMap spots={cluster.spots} {alertOf} />
        </div>
        {/if}
      </div>
    {:else if app.bottomTab === 'falta'}
      <div class="cell"><MissingPanel /></div>
    {:else if app.bottomTab === 'recent'}
      <div class="cell"><LogTable /></div>
    {:else if app.bottomTab === 'cluster'}
      <div class="cell"><ClusterPanel /></div>
    {:else if app.bottomTab === 'prop'}
      <div class="cell prop">
        {#if prop.solar}
          {@const s = prop.solar}
          <div class="nums">
            <div><b class="mono">{s.sfi ?? '—'}</b><span>SFI</span></div>
            <div><b class="mono">{s.sunspots ?? '—'}</b><span>{t('Manchas')}</span></div>
            <div><b class="mono">{s.a ?? '—'}</b><span>{t('Índice A')}</span></div>
            <div><b class="mono">{s.k ?? '—'}</b><span>Kp · {t(kpLabel(s.k))}</span></div>
            <div><b class="mono">{s.xray || '—'}</b><span>{t('Raio X')}</span></div>
            <div><b class="mono">{fmtN(s.wind)}</b><span>{t('Vento solar km/s')}</span></div>
            <div><b class="mono">{s.noise || '—'}</b><span>{t('Ruído')}</span></div>
          </div>
          <table class="cond">
            <thead><tr><th>{t('Bandas')}</th><th>{t('Dia')}</th><th>{t('Noite')}</th></tr></thead>
            <tbody>
              {#each s.bands as b (b.band)}
                <tr><td class="mono">{b.band}</td><td class={COND[b.day] ?? ''}>{COND_TXT[b.day] ?? b.day}</td><td class={COND[b.night] ?? ''}>{COND_TXT[b.night] ?? b.night}</td></tr>
              {/each}
            </tbody>
          </table>
          <div class="note">{t('Fonte: hamqsl.com (N0NBH) · {0}', s.updated)}</div>
        {:else}
          <div class="note">{prop.solarError ? t('Não consegui buscar a propagação: {0}', prop.solarError) : t('Buscando a propagação…')} <button class="small" onclick={() => prop.refresh()}>{t('Tentar de novo')}</button></div>
        {/if}
        <PropForecast />
        <div class="suns">
          <div><span>{t('Sua estação')}</span>{#if mySun}<b class="mono">☀ {fmtMinutes(mySun.rise)}Z · ☾ {fmtMinutes(mySun.set)}Z</b>{:else}<b>—</b>{/if}</div>
          {#if dx.info}<div><span>{call} · {dx.info.name}</span>{#if dxSun}<b class="mono">☀ {fmtMinutes(dxSun.rise)}Z · ☾ {fmtMinutes(dxSun.set)}Z</b>{:else}<b>—</b>{/if}</div>{/if}
        </div>
      </div>
    {:else if app.bottomTab === 'before'}
      <div class="cell">
        {#if call}<LogTable only={call} />{:else}<div class="note">{t('Digite um indicativo para ver os QSOs anteriores com ele.')}</div>{/if}
      </div>
    {:else if app.bottomTab === 'tempo'}
      <div class="cell prop">
        <div class="where">{where || t('Coloque o grid da estação ou digite um indicativo.')}</div>
        {#if prop.weather}
          {@const w = prop.weather}
          <div class="nums">
            <div><b class="mono">{fmtN(w.temp, 1)}°C</b><span>{t(weatherText(w.code))}{w.isDay ? '' : ' · ' + t('noite')}</span></div>
            <div><b class="mono">{fmtN(w.feels, 1)}°C</b><span>{t('Sensação')}</span></div>
            <div><b class="mono">{fmtN(w.humidity)}%</b><span>{t('Umidade')}</span></div>
            <div><b class="mono">{fmtN(w.wind)} km/h</b><span>{t('Vento')} {w.windDir !== undefined ? Math.round(w.windDir) + '°' : ''}</span></div>
            <div><b class="mono">{fmtN(w.pressure)} hPa</b><span>{t('Pressão')}</span></div>
            <div><b class="mono">{fmtN(w.clouds)}%</b><span>{t('Nuvens')}</span></div>
          </div>
          <div class="note">{t('Hora local de lá: {0} · fonte open-meteo.com', w.time.slice(11, 16))}</div>
          {#if dx.dxPos && prop.my.data}
            {@const m = prop.my.data}
            <div class="note mine">
              <b>{t('No seu QTH')}:</b> <span class="mono">{fmtN(m.temp, 1)}°C</span> · {t(weatherText(m.code))} · {t('umidade')} <span class="mono">{fmtN(m.humidity)}%</span> · {t('vento')} <span class="mono">{fmtN(m.wind)} km/h</span> · <span class="mono">{fmtN(m.pressure)} hPa</span>
            </div>
          {/if}
        {:else if prop.weatherError}
          <div class="note">{t('Não consegui buscar o tempo: {0}', prop.weatherError)}</div>
        {:else}
          <div class="note">{t('Buscando o tempo…')}</div>
        {/if}
      </div>
    {:else if app.bottomTab === 'bandas'}
      <div class="cell"><BandMaps /></div>
    {:else if app.bottomTab === 'ft8'}
      <div class="cell"><DecodePanel /></div>
    {:else if app.bottomTab === 'diplomas'}
      <div class="cell"><Awards /></div>
    {:else}
      <div class="cell"><QslManager /></div>
    {/if}
  </div>
</div>

<style>
  .classic {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 6px;
    /* janela baixa demais para tudo: rola, em vez de sumir com o mapa (0.48.2) */
    overflow-y: auto;
  }
  .topbox {
    display: grid;
    grid-template-columns: minmax(520px, 0.9fr) minmax(560px, 1.3fr);
    gap: 6px;
    height: 300px;
    flex: none;
  }
  .frame {
    border: 2px solid var(--l-panel, #15803d);
    background: var(--panel);
    border-radius: 3px;
    min-height: 0;
    display: flex;
  }
  .frame > :global(*) {
    flex: 1;
  }
  .btabs {
    display: flex;
    gap: 2px;
    border-bottom: 1px solid var(--line-2);
  }
  .btabs button {
    padding: 3px 12px;
    font-size: 12px;
    border-radius: 4px 4px 0 0;
    border-bottom: none;
    background: var(--s-in, #0d1b30);
    border-color: var(--line);
    color: var(--muted);
  }
  .btabs button.sel {
    background: var(--s-head, #13294a);
    color: var(--text);
    font-weight: 700;
  }
  .area {
    flex: 1 0 145px;
    min-height: 0;
    display: flex;
  }
  .area > .cell {
    flex: 1;
  }
  .cell {
    min-width: 0;
    min-height: 0;
    display: flex;
  }
  .cell > :global(*) {
    flex: 1;
  }
  .main {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 170px minmax(0, 1.15fr) minmax(0, 1fr) 200px;
    gap: 6px;
  }
  .main.ft8 {
    grid-template-columns: 170px minmax(0, 1fr) minmax(0, 0.9fr) 290px;
  }
  .side {
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 4px;
    overflow: auto;
  }
  .sidehead {
    padding: 5px 8px;
    font-weight: 700;
    border-bottom: 1px solid var(--line);
    display: flex;
    justify-content: space-between;
    align-items: baseline;
  }
  .sidehead small {
    color: var(--muted);
    font-weight: 400;
  }
  .side table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  .side th {
    color: var(--muted);
    font-weight: 600;
    padding: 3px;
    text-align: center;
  }
  .side td {
    padding: 1px 4px;
    text-align: center;
    border-bottom: 1px solid var(--s-hair, #ffffff08);
  }
  .side tr.cur td:first-child {
    color: var(--accent);
    font-weight: 700;
  }
  .c.worked {
    background: #f59e0b33;
    color: var(--t-warn, #fbbf24);
    font-weight: 700;
  }
  .c.confirmed {
    background: #22c55e33;
    color: var(--t-ok, #4ade80);
    font-weight: 700;
  }
  .bm {
    flex-direction: column;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 4px;
  }
  .bmhead {
    flex: none !important;
    font-size: 11px;
    color: var(--muted);
    padding: 4px 8px;
    border-bottom: 1px solid var(--line);
  }
  .prop {
    flex-direction: column;
    gap: 12px;
    padding: 12px;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 4px;
    overflow: auto;
  }
  .prop > :global(*) {
    flex: none;
  }
  .nums {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
  }
  .nums > div {
    display: flex;
    flex-direction: column;
    min-width: 110px;
    padding: 8px 12px;
    background: var(--s-in, #0b1626);
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .nums b {
    font-size: 22px;
    color: var(--t-warn, #facc15);
  }
  .nums span {
    font-size: 11px;
    color: var(--muted);
  }
  .cond {
    border-collapse: collapse;
    font-size: 13px;
    max-width: 420px;
  }
  .cond th,
  .cond td {
    padding: 4px 14px;
    border: 1px solid var(--line);
    text-align: left;
  }
  .good {
    color: var(--t-ok, #4ade80);
    font-weight: 700;
  }
  .fair {
    color: var(--t-warn, #facc15);
    font-weight: 700;
  }
  .poor {
    color: var(--t-bad, #f87171);
    font-weight: 700;
  }
  .suns {
    display: flex;
    gap: 24px;
    font-size: 12px;
  }
  .suns div {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .suns span {
    color: var(--muted);
  }
  .where {
    font-size: 16px;
    font-weight: 700;
  }
  .note {
    color: var(--muted);
    font-size: 12px;
    padding: 8px;
  }
  .note.mine {
    border-top: 1px solid var(--line-2);
  }
  .small {
    padding: 1px 8px;
    font-size: 11px;
  }
  .btabs button {
    white-space: nowrap;
  }
  @media (max-width: 1280px) {
    .topbox {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr);
    }
    .btabs {
      flex-wrap: wrap;
    }
    .btabs button {
      padding: 3px 7px;
      font-size: 11px;
    }
    .main {
      grid-template-columns: 150px minmax(0, 1.3fr) minmax(0, 1fr) 150px;
    }
  }
  @media (max-height: 620px) {
    .topbox {
      height: 262px;
    }
  }
  @media (max-height: 620px) {
    .area.tall {
      flex-basis: 260px;
    }
  }
  @media (max-width: 1280px) {
    .main.ft8 {
      grid-template-columns: 150px minmax(0, 1fr) minmax(0, 0.8fr) 240px;
    }
  }
</style>
