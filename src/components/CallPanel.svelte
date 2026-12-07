<script lang="ts">
  import { onDestroy } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { MATRIX_BANDS } from '../lib/bands';
  import { bearing, distanceKm, gridToLatLon, isGrid } from '../lib/geo';
  import { alertFor, entityMatrix, GROUPS, totals, type Alert } from '../lib/worked';
  import { lookup } from '../lib/net.svelte';

  let now = $state(Date.now());
  const t = setInterval(() => (now = Date.now()), 30000);
  onDestroy(() => clearInterval(t));

  const call = $derived(app.draft.call.length >= 2 ? app.draft.call : '');
  const info = $derived(call ? app.lookup(call) : undefined);
  const matrix = $derived(info ? entityMatrix(app.log, info) : undefined);
  const alert = $derived(matrix ? alertFor(matrix, app.draft.band, app.draft.mode) : undefined);
  const previous = $derived(call ? app.log.filter((q) => q.call === call).slice(-8).reverse() : []);
  const tot = $derived(totals(app.log));

  const myPos = $derived(isGrid(app.station.grid) ? gridToLatLon(app.station.grid) : undefined);
  const dxPos = $derived(isGrid(app.draft.grid) ? gridToLatLon(app.draft.grid) : info ? { lat: info.lat, lon: info.lon } : undefined);
  const path = $derived(
    myPos && dxPos ? { km: distanceKm(myPos, dxPos), az: bearing(myPos, dxPos) } : undefined,
  );
  const dxLocal = $derived(
    info ? new Date(now + info.tz * 3600_000).toISOString().slice(11, 16) : undefined,
  );

  const ALERT_TEXT: Record<Alert, string> = {
    NEW_ONE: 'País novo!',
    NEW_BAND: 'Banda nova',
    NEW_MODE: 'Modo novo',
    NEW_SLOT: 'Banda/modo novo',
    WORKED: 'Já trabalhado',
    CONFIRMED: 'Já confirmado',
  };

  const perBand = $derived.by(() => {
    const m = new Map<string, number>();
    for (const q of app.log) m.set(q.band, (m.get(q.band) ?? 0) + 1);
    const max = Math.max(1, ...m.values());
    return MATRIX_BANDS.filter((b) => m.has(b)).map((b) => ({ band: b, n: m.get(b)!, pct: (m.get(b)! / max) * 100 }));
  });

  // Consulta QRZ.com/HamQTH quando o indicativo para de mudar
  let qTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const c = call;
    clearTimeout(qTimer);
    if (!lookup.active || c.length < 3) {
      lookup.data = undefined;
      lookup.error = '';
      return;
    }
    qTimer = setTimeout(async () => {
      const d = await lookup.lookup(c);
      if (!d || !lookup.cfg.fill || app.draft.call !== c) return;
      if (!app.draft.name && d.name) app.draft.name = d.name.split(' ')[0];
      if (!app.draft.qth && d.qth) app.draft.qth = d.qth;
      if (!app.draft.grid && d.grid) app.draft.grid = d.grid;
    }, 600);
  });
  const qd = $derived(lookup.data && lookup.data.call === call ? lookup.data : undefined);

  const fmtDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`;
</script>

<section class="panel callpanel">
  {#if !call}
    <div class="panel-title">Resumo do log</div>
    <div class="summary">
      <div class="cards">
        <div class="card"><span class="big mono">{tot.qsos.toLocaleString('pt-BR')}</span><span>QSOs</span></div>
        <div class="card"><span class="big mono">{tot.dxccWorked}</span><span>DXCC trabalhados</span></div>
        <div class="card"><span class="big mono ok">{tot.dxccConfirmed}</span><span>DXCC confirmados</span></div>
      </div>

      {#if perBand.length}
        <div class="bands">
          {#each perBand as b (b.band)}
            <div class="bar">
              <span class="mono lbl">{b.band}</span>
              <span class="track"><span class="fill" style:width="{b.pct}%"></span></span>
              <span class="mono n">{b.n}</span>
            </div>
          {/each}
        </div>
      {:else}
        <p class="empty">Nenhum QSO ainda. Digite um indicativo ao lado ou importe o log do Log4OM em <b>Importar ADIF</b>.</p>
      {/if}


    </div>
  {:else}
    <div class="panel-title">
      <span class="mono callsign">{call}</span>
      {#if alert}<span class="badge {alert}">{ALERT_TEXT[alert]}</span>{/if}
    </div>

    <div class="detail">
      {#if info}
        <div class="country">
          <div class="cname">{info.name}{#if info.waeOnly}<small> (só WAE)</small>{/if}</div>
          <div class="facts">
            <span><i>Prefixo</i><b class="mono">{info.prefix}</b></span>
            {#if info.dxcc}<span><i>DXCC</i><b class="mono">{info.dxcc}</b></span>{/if}
            <span><i>Continente</i><b>{info.cont}</b></span>
            <span><i>CQ</i><b class="mono">{info.cqz}</b></span>
            <span><i>ITU</i><b class="mono">{info.ituz}</b></span>
            <span><i>Hora local</i><b class="mono">{dxLocal}</b></span>
            {#if path}
              <span><i>Distância</i><b class="mono">{Math.round(path.km).toLocaleString('pt-BR')} km</b></span>
              <span
                ><i>Rumo</i><b class="mono">{Math.round(path.az)}° <small>(longo {Math.round((path.az + 180) % 360)}°)</small></b></span
              >
            {/if}
          </div>
        </div>

        {#if matrix}
          <table class="matrix">
            <thead>
              <tr>
                <th></th>
                {#each MATRIX_BANDS as b (b)}<th class:cur={b === app.draft.band}>{b.replace('m', '')}</th>{/each}
              </tr>
            </thead>
            <tbody>
              {#each GROUPS as g (g)}
                <tr>
                  <th>{g === 'PHONE' ? 'Fonia' : g === 'CW' ? 'CW' : 'Digital'}</th>
                  {#each MATRIX_BANDS as b (b)}
                    <td class={matrix.cells[b][g]} class:cur={b === app.draft.band}>
                      {matrix.cells[b][g] === 'confirmed' ? 'C' : matrix.cells[b][g] === 'worked' ? 'W' : ''}
                    </td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
          <div class="legend">
            <span><i class="sw worked"></i>W trabalhado</span>
            <span><i class="sw confirmed"></i>C confirmado (LoTW ou QSL)</span>
            <span class="muted">{matrix.qsos} QSOs com este país</span>
          </div>
        {/if}
      {:else if app.cty.size}
        <p class="empty">Indicativo sem país na base.</p>
      {:else}
        <p class="empty">Carregue a base de países para ver país, zonas e o quadro.</p>
      {/if}

      {#if lookup.active}
        <div class="qrz">
          <div class="sub">{lookup.cfg.service === 'qrz' ? 'QRZ.com' : 'HamQTH'}</div>
          {#if qd}
            <div class="qrow">
              {#if qd.image}<img src={qd.image} alt={qd.call} referrerpolicy="no-referrer" />{/if}
              <div class="qinfo">
                {#if qd.name}<b>{qd.name}</b>{/if}
                <span>{[qd.qth, qd.state, qd.country].filter(Boolean).join(' · ')}</span>
                {#if qd.grid}<span class="mono">Grid {qd.grid}</span>{/if}
                <span class="tags">
                  {#if qd.lotw}<em>LoTW</em>{/if}
                  {#if qd.eqsl}<em>eQSL</em>{/if}
                  {#if qd.qslVia}<em title="QSL via">QSL: {qd.qslVia}</em>{/if}
                </span>
                {#if qd.email}<span class="mono small">{qd.email}</span>{/if}
              </div>
            </div>
          {:else if lookup.loading}
            <p class="empty small">Consultando…</p>
          {:else if lookup.error}
            <p class="empty small">{lookup.error === 'não encontrado' ? 'Não encontrado.' : '⚠ ' + lookup.error}</p>
          {/if}
        </div>
      {/if}

      <div class="prev">
        <div class="sub">QSOs anteriores com {call}</div>
        {#if previous.length}
          <table class="list">
            <tbody>
              {#each previous as q (q.id)}
                <tr>
                  <td class="mono">{fmtDate(q.start)}</td>
                  <td class="mono">{q.band}</td>
                  <td>{q.mode}</td>
                  <td>{q.name ?? ''}</td>
                  <td class="qsl">{q.lotwRcvd === 'Y' || q.qslRcvd === 'Y' ? '✔' : ''}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        {:else}
          <p class="empty small">Primeiro contato com esta estação.</p>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
  .qrow {
    display: flex;
    gap: 12px;
    align-items: flex-start;
  }
  .qrow img {
    width: 84px;
    max-height: 96px;
    object-fit: cover;
    border-radius: 6px;
    border: 1px solid var(--line-2);
  }
  .qinfo {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 13px;
    color: var(--muted);
  }
  .qinfo b {
    color: var(--text);
    font-size: 14px;
  }
  .tags {
    display: flex;
    gap: 5px;
    flex-wrap: wrap;
  }
  .tags em {
    font-style: normal;
    font-size: 11px;
    padding: 1px 6px;
    border-radius: 4px;
    background: var(--panel-2);
    border: 1px solid var(--line-2);
    color: var(--text);
  }
  .callpanel {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    /* não aumenta a linha: a altura vem do formulário ao lado */
    contain: size;
  }
  .summary,
  .detail {
    padding: 14px;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 10px;
  }
  .card {
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 9px;
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: var(--muted);
    font-size: 12px;
  }
  .big {
    font-size: 26px;
    font-weight: 700;
    color: var(--text);
  }
  .ok {
    color: var(--ok);
  }
  .bands {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .bar {
    display: grid;
    grid-template-columns: 46px 1fr 50px;
    gap: 8px;
    align-items: center;
    font-size: 12px;
  }
  .lbl,
  .n {
    color: var(--muted);
  }
  .n {
    text-align: right;
  }
  .track {
    height: 8px;
    border-radius: 4px;
    background: #0b1a2f;
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, var(--accent-2), var(--accent));
  }
  .empty {
    color: var(--muted);
    margin: 0;
  }
  .small {
    font-size: 12px;
  }
  .callout {
    border: 1px solid #a16207;
    background: #a1620722;
    border-radius: 9px;
    padding: 12px;
    color: #fde68a;
    display: flex;
    flex-direction: column;
    gap: 8px;
    align-items: flex-start;
    line-height: 1.45;
  }
  .callsign {
    font-size: 18px;
    color: var(--text);
    letter-spacing: 0.05em;
  }
  .badge {
    margin-left: auto;
    padding: 3px 10px;
    border-radius: 999px;
    font-size: 11px;
    letter-spacing: 0.04em;
    color: #fff;
  }
  .badge.NEW_ONE {
    background: var(--new);
    animation: pulse 1.2s ease-in-out infinite;
  }
  .badge.NEW_BAND {
    background: var(--warn);
    color: #111;
  }
  .badge.NEW_MODE,
  .badge.NEW_SLOT {
    background: var(--slot);
    color: #111;
  }
  .badge.WORKED {
    background: var(--line-2);
  }
  .badge.CONFIRMED {
    background: #15803d;
  }
  @keyframes pulse {
    50% {
      box-shadow: 0 0 0 5px #ef444433;
    }
  }
  .cname {
    font-size: 22px;
    font-weight: 600;
  }
  .cname small {
    font-size: 12px;
    color: var(--warn);
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 18px;
    margin-top: 8px;
  }
  .facts span {
    display: flex;
    flex-direction: column;
    font-size: 15px;
  }
  .facts i {
    font-style: normal;
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted);
  }
  .facts small {
    color: var(--muted);
    font-size: 11px;
  }
  .matrix {
    border-collapse: separate;
    border-spacing: 3px;
    width: 100%;
    font-size: 12px;
  }
  .matrix th {
    color: var(--muted);
    font-weight: 500;
    text-align: center;
  }
  .matrix tbody th {
    text-align: left;
    padding-right: 6px;
    white-space: nowrap;
  }
  .matrix th.cur {
    color: var(--accent);
    font-weight: 700;
  }
  .matrix td {
    height: 26px;
    text-align: center;
    border-radius: 5px;
    background: #0b1a2f;
    border: 1px solid var(--line);
    font-family: var(--mono);
    font-weight: 700;
  }
  .matrix td.cur {
    border-color: var(--accent);
  }
  td.worked,
  .sw.worked {
    background: #b4530955;
    color: #fdba74;
  }
  td.confirmed,
  .sw.confirmed {
    background: #15803d77;
    color: #bbf7d0;
  }
  .legend {
    display: flex;
    gap: 16px;
    font-size: 11px;
    color: var(--muted);
    align-items: center;
  }
  .legend span {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .sw {
    width: 12px;
    height: 12px;
    border-radius: 3px;
    display: inline-block;
  }
  .muted {
    margin-left: auto;
  }
  .sub {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--muted);
    margin-bottom: 6px;
  }
  .list {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  .list td {
    padding: 4px 6px;
    border-bottom: 1px solid var(--line);
  }
  .qsl {
    color: var(--ok);
    text-align: right;
  }
</style>
