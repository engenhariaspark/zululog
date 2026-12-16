<script lang="ts">
  import { LOCALE, t } from '../../lib/i18n';
  import { app } from '../../lib/app.svelte';
  import { isTauri } from '../../lib/store';
  import { distanceKm, gridToLatLon, isGrid } from '../../lib/geo';
  import { latestPerRx, parsePskXml, pskQueryUrl, PSK_MIN_INTERVAL_MS, sumByBand, type Reception } from '../../lib/pskreporter';
  import { feature } from 'topojson-client';
  import type { GeometryCollection, Topology } from 'topojson-specification';
  import world from 'world-atlas/countries-50m.json';
  import { psk } from '../../lib/pskstate.svelte';

  /** Quem está ouvindo o meu sinal agora (PSK Reporter). */
  const W = 720;
  const H = 360;
  const px = (lon: number) => ((lon + 180) / 360) * W;
  const py = (lat: number) => ((90 - lat) / 180) * H;

  const topo = world as unknown as Topology<{ land: GeometryCollection }>;
  const landPath = (() => {
    const f = feature(topo, topo.objects.land) as unknown as { features: { geometry: { type: string; coordinates: number[][][] | number[][][][] } }[] };
    let d = '';
    const ring = (r: number[][]) => {
      let prev: number | null = null;
      r.forEach(([lon, lat], i) => {
        const x = px(lon);
        // não riscar a linha que atravessa o mapa na mudança de data
        const jump = prev !== null && Math.abs(x - prev) > W / 2;
        d += `${i === 0 || jump ? 'M' : 'L'}${x.toFixed(1)},${py(lat).toFixed(1)}`;
        prev = x;
      });
    };
    for (const ft of f.features) {
      const g = ft.geometry;
      if (g.type === 'Polygon') (g.coordinates as number[][][]).forEach(ring);
      else (g.coordinates as number[][][][]).forEach((p) => p.forEach(ring));
    }
    return d;
  })();

  const COLORS: Record<string, string> = {
    '160m': '#7c3aed', '80m': '#2563eb', '60m': '#0891b2', '40m': '#0d9488', '30m': '#16a34a', '20m': '#65a30d',
    '17m': '#ca8a04', '15m': '#ea580c', '12m': '#dc2626', '10m': '#db2777', '6m': '#c026d3', '2m': '#94a3b8',
  };
  const color = (b: string) => COLORS[b] ?? '#94a3b8';

  let band = $state('');
  let now = $state(Date.now());
  const tick = setInterval(() => (now = Date.now()), 15_000);
  $effect(() => () => clearInterval(tick));

  const me = $derived(isGrid(app.station.grid) ? gridToLatLon(app.station.grid) : undefined);
  const rows = $derived(
    latestPerRx(psk.list).map((r) => {
      const pos = isGrid(r.rxGrid) ? gridToLatLon(r.rxGrid) : undefined;
      return { ...r, pos, km: pos && me ? Math.round(distanceKm(me, pos)) : undefined, country: app.lookup(r.rx)?.name ?? '' };
    }),
  );
  const shown = $derived(band ? rows.filter((r) => r.band === band) : rows);
  const sums = $derived(sumByBand(rows));
  const wait = $derived(Math.max(0, psk.last + PSK_MIN_INTERVAL_MS - now));
  const ago = (r: Reception) => Math.max(0, Math.round((now / 1000 - r.at) / 60));

  async function refresh() {
    if (!app.station.call) {
      psk.error = t('Coloque o seu indicativo em Configurações → Estação.');
      return;
    }
    if (wait > 0) return;
    psk.busy = true;
    psk.error = '';
    psk.last = Date.now();
    // o indicativo do pedido: ele pode mudar (outro perfil) enquanto a resposta não chega
    const call = app.station.call.toUpperCase();
    try {
      const url = pskQueryUrl(call, psk.minutes);
      let text: string;
      if (isTauri()) {
        const { fetch } = await import('@tauri-apps/plugin-http');
        const r = await fetch(url, { headers: { 'User-Agent': 'ZuluLog' } });
        if (!r.ok) throw new Error(t('o PSK Reporter respondeu {0}', r.status));
        text = await r.text();
      } else {
        const r = await fetch(url);
        if (!r.ok) throw new Error(t('o PSK Reporter respondeu {0}', r.status));
        text = await r.text();
      }
      psk.list = parsePskXml(text);
      psk.call = call;
    } catch (e) {
      psk.error = String(e instanceof Error ? e.message : e);
    } finally {
      psk.busy = false;
    }
  }
  // abre já consultando (se a última foi há mais de 5 min)
  $effect(() => {
    if (!psk.list.length && !psk.busy && wait === 0 && !psk.error) void refresh();
  });
</script>

<div class="psk">
  <div class="bar">
    <label>{t('Últimos')}
      <select bind:value={psk.minutes}>
        <option value={15}>15 min</option>
        <option value={60}>1 h</option>
        <option value={360}>6 h</option>
        <option value={1440}>24 h</option>
      </select>
    </label>
    <button onclick={refresh} disabled={psk.busy || wait > 0} title={t('O PSK Reporter pede no máximo uma consulta a cada 5 minutos')}>
      {psk.busy ? t('Consultando…') : wait > 0 ? t('Atualizar em {0} min', Math.ceil(wait / 60000)) : t('Atualizar')}
    </button>
    <span class="muted">
      {psk.list.length ? t('{0} estações ouviram {1}', rows.length, psk.call) : ''}
      {psk.error ? '✖ ' + psk.error : ''}
    </span>
  </div>

  <div class="bands">
    <button class="chip" class:sel={!band} onclick={() => (band = '')}>{t('Todas')}</button>
    {#each sums as s (s.band)}
      <button class="chip" class:sel={band === s.band} onclick={() => (band = band === s.band ? '' : s.band)} style:--c={color(s.band)}
        title={s.far ? t('Mais longe: {0} a {1} km', s.far.rx, s.far.km.toLocaleString(LOCALE)) : ''}>
        <i></i>{s.band} <b>{s.n}</b>{#if s.far} · {s.far.km.toLocaleString(LOCALE)} km{/if}
      </button>
    {/each}
  </div>

  <svg viewBox="0 0 {W} {H}" class="map" role="img" aria-label={t('Mapa de quem me ouve')}>
    <rect width={W} height={H} class="sea" />
    <path d={landPath} class="land" />
    {#if me}
      {#each shown as r (r.rx + r.band)}
        {#if r.pos}<line x1={px(me.lon)} y1={py(me.lat)} x2={px(r.pos.lon)} y2={py(r.pos.lat)} stroke={color(r.band)} class="ln" />{/if}
      {/each}
    {/if}
    {#each shown as r (r.rx + r.band)}
      {#if r.pos}<circle cx={px(r.pos.lon)} cy={py(r.pos.lat)} r="3.5" fill={color(r.band)} class="rx"><title>{r.rx} · {r.band} {r.mode}{r.snr !== undefined ? ` · ${r.snr} dB` : ''}{r.km !== undefined ? ` · ${r.km} km` : ''}</title></circle>{/if}
    {/each}
    {#if me}<circle cx={px(me.lon)} cy={py(me.lat)} r="5" class="me"><title>{app.station.call}</title></circle>{/if}
  </svg>

  <div class="list">
    <table>
      <thead><tr><th>{t('Quem ouviu')}</th><th>{t('País')}</th><th>Grid</th><th>km</th><th>{t('Banda')}</th><th>{t('Modo')}</th><th>SNR</th><th>{t('Há')}</th></tr></thead>
      <tbody>
        {#each shown.slice(0, 300) as r (r.rx + r.band)}
          <tr>
            <td class="mono b">{r.rx}</td><td>{r.country}</td><td class="mono">{r.rxGrid}</td>
            <td class="mono r">{r.km?.toLocaleString(LOCALE) ?? ''}</td>
            <td class="mono"><i class="dot" style:background={color(r.band)}></i>{r.band}</td><td class="mono">{r.mode}</td>
            <td class="mono r">{r.snr ?? ''}</td><td class="mono r">{ago(r)} min</td>
          </tr>
        {:else}
          <tr><td colspan="8" class="muted">{psk.busy ? t('Consultando…') : t('Ninguém relatou o seu sinal nesse tempo. Transmita em FT8, FT4, CW (pelo RBN) ou outro modo digital e atualize depois de alguns minutos.')}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">{t('Fonte: pskreporter.info (dados de quem roda WSJT-X, JTDX, FLDigi, skimmers…). O ZuluLog consulta no máximo a cada 5 minutos, como o site pede.')}</p>
</div>

<style>
  .psk {
    display: flex;
    flex-direction: column;
    gap: 8px;
    height: 100%;
  }
  .bar,
  .bands {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
  .bar label {
    flex-direction: row;
    align-items: center;
    gap: 6px;
  }
  .bar select {
    width: auto;
  }
  .muted {
    color: var(--muted);
    font-size: 12px;
  }
  .chip {
    padding: 1px 8px;
    font-size: 12px;
    border-radius: 10px;
    background: transparent;
    border: 1px solid var(--line-2);
    color: var(--muted);
  }
  .chip.sel {
    border-color: var(--c, #f59e0b);
    color: var(--text);
  }
  .chip i {
    display: inline-block;
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--c, transparent);
    margin-right: 4px;
  }
  .map {
    width: 100%;
    max-height: 360px;
    border-radius: 6px;
  }
  .sea {
    fill: #0b1a2e;
  }
  .land {
    fill: #1e3a5f;
    stroke: #2c5282;
    stroke-width: 0.4;
  }
  .ln {
    stroke-width: 0.6;
    opacity: 0.45;
  }
  .rx {
    stroke: #0b1a2e;
    stroke-width: 0.8;
  }
  .me {
    fill: #fbbf24;
    stroke: #000;
    stroke-width: 1;
  }
  .list {
    flex: 1;
    min-height: 120px;
    overflow: auto;
  }
  table {
    width: 100%;
    font-size: 12px;
    border-collapse: collapse;
  }
  th {
    text-align: left;
    color: var(--muted);
    font-weight: 500;
    position: sticky;
    top: 0;
    background: var(--panel, #111827);
  }
  td,
  th {
    padding: 2px 6px;
  }
  .b {
    font-weight: 600;
  }
  .r {
    text-align: right;
  }
  .dot {
    display: inline-block;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    margin-right: 4px;
  }
  .note {
    font-size: 11px;
    color: var(--dim);
    margin: 0;
  }
</style>
