<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { onDestroy } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { MATRIX_BANDS } from '../lib/bands';
  import { dx } from '../lib/dxpath.svelte';
  import { rotor } from '../lib/rotor.svelte';
  import { alertFor, entityMatrix, GROUPS, totals, type Alert } from '../lib/worked';
  import { lookup } from '../lib/net.svelte';
  import StationCard from './StationCard.svelte';

  let now = $state(Date.now());
  const tick = setInterval(() => (now = Date.now()), 30000);
  onDestroy(() => clearInterval(tick));

  const call = $derived(app.draft.call.length >= 2 ? app.draft.call : '');
  const info = $derived(call ? app.lookup(call) : undefined);
  const qd = $derived(lookup.data && lookup.data.call === call ? lookup.data : undefined);
  const matrix = $derived(info ? entityMatrix(app.log, info) : undefined);
  const alert = $derived(matrix ? alertFor(matrix, app.draft.band, app.draft.mode) : undefined);
  const previous = $derived(call ? app.log.filter((q) => q.call === call).slice(-8).reverse() : []);
  const tot = $derived(totals(app.log));

  const path = $derived(dx.path);
  const dxLocal = $derived(
    info ? new Date(now + info.tz * 3600_000).toISOString().slice(11, 16) : undefined,
  );

  const ALERT_TEXT: Record<Alert, string> = {
    NEW_ONE: t('País novo!'),
    NEW_BAND: t('Banda nova'),
    NEW_MODE: t('Modo novo'),
    NEW_SLOT: t('Banda/modo novo'),
    WORKED: t('Já trabalhado'),
    CONFIRMED: t('Já confirmado'),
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

  const fmtDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}`;
</script>

<section class="panel callpanel">
  {#if !call}
    <div class="panel-title">{t('Resumo do log')}</div>
    <div class="summary">
      <div class="cards">
        <div class="card"><span class="big mono">{tot.qsos.toLocaleString(LOCALE)}</span><span>{t('QSOs')}</span></div>
        <div class="card"><span class="big mono">{tot.dxccWorked}</span><span>{t('DXCC trabalhados')}</span></div>
        <div class="card"><span class="big mono ok">{tot.dxccConfirmed}</span><span>{t('DXCC confirmados')}</span></div>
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
        <p class="empty">{t('Nenhum QSO ainda. Digite um indicativo ao lado ou importe o log do Log4OM em')} <b>{t('Importar ADIF')}</b>.</p>
      {/if}


    </div>
  {:else}
    <div class="panel-title">
      <span class="mono callsign">{call}</span>
      {#if alert}<span class="badge {alert}">{ALERT_TEXT[alert]}</span>{/if}
    </div>

    <div class="detail">
      {#if lookup.active}
        {#if qd}
          <StationCard d={qd} km={path?.km} az={path?.az} />
        {:else if lookup.loading}
          <p class="empty small">{t('Consultando {0}…', lookup.cfg.service === 'qrz' ? 'QRZ.com' : 'HamQTH')}</p>
        {:else if lookup.error}
          <p class="empty small">{lookup.cfg.service === 'qrz' ? 'QRZ.com' : 'HamQTH'}: {lookup.error === 'não encontrado' ? t('indicativo não encontrado.') : '⚠ ' + lookup.error}</p>
        {/if}
      {/if}
      {#if info}
        <div class="country">
          <div class="cname">{info.name}{#if info.waeOnly}<small> {t('(só WAE)')}</small>{/if}</div>
          <div class="facts">
            <span><i>{t('Prefixo')}</i><b class="mono">{info.prefix}</b></span>
            {#if info.dxcc}<span><i>{t('DXCC')}</i><b class="mono">{info.dxcc}</b></span>{/if}
            <span><i>{t('Continente')}</i><b>{info.cont}</b></span>
            <span><i>CQ</i><b class="mono">{info.cqz}</b></span>
            <span><i>ITU</i><b class="mono">{info.ituz}</b></span>
            <span><i>{t('Hora local')}</i><b class="mono">{dxLocal}</b></span>
            {#if path}
              <span><i>{t('Distância')}</i><b class="mono">{Math.round(path.km).toLocaleString(LOCALE)} km</b></span>
              <span
                ><i>{t('Rumo')}</i><b class="mono">{Math.round(path.az)}° <small>{t('(longo {0}°)', Math.round((path.az + 180) % 360))}</small></b></span
              >
              {#if rotor.cfg.enabled}
                <span class="turn">
                  <button class="small" onclick={() => rotor.goto(path!.az)} disabled={!rotor.live.connected} title={t('Virar a antena para o rumo curto (Ctrl+R)')}>{t('↻ Curto')}</button>
                  <button class="small ghost" onclick={() => rotor.goto(path!.az + 180)} disabled={!rotor.live.connected} title={t('Virar para o rumo longo (Ctrl+Shift+R)')}>{t('Longo')}</button>
                </span>
              {/if}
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
                  <th>{g === 'PHONE' ? t('Fonia') : g === 'CW' ? 'CW' : t('Digital')}</th>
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
            <span><i class="sw worked"></i>{t('W trabalhado')}</span>
            <span><i class="sw confirmed"></i>{t('C confirmado (LoTW ou QSL)')}</span>
            <span class="muted">{t('{0} QSOs com este país', matrix.qsos)}</span>
          </div>
        {/if}
      {:else if app.cty.size}
        <p class="empty">{t('Indicativo sem país na base.')}</p>
      {:else}
        <p class="empty">{t('Carregue a base de países para ver país, zonas e o quadro.')}</p>
      {/if}

      <div class="prev">
        <div class="sub">{t('QSOs anteriores com {0}', call)}</div>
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
          <p class="empty small">{t('Primeiro contato com esta estação.')}</p>
        {/if}
      </div>
    </div>
  {/if}
</section>

<style>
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
  .turn {
    display: flex;
    gap: 4px;
    align-items: flex-end;
  }
  .turn .small {
    padding: 2px 8px;
    font-size: 12px;
  }
</style>
