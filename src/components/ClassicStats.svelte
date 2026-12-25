<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { onDestroy } from 'svelte';
  import { app, type TopTab } from '../lib/app.svelte';
  import { MATRIX_BANDS } from '../lib/bands';
  import { AWARDS, awardProgress, awardTotals, computeAward } from '../lib/awards';
  import { customAwards } from '../lib/customawards.svelte';
  import { alertFor, callConfirmations, entityMatrix, GROUPS, isNewGrid, qslCells, QSL_SERVICES, totals, type Cell } from '../lib/worked';
  import { lookup } from '../lib/net.svelte';
  import { dx } from '../lib/dxpath.svelte';
  import { rig } from '../lib/rig.svelte';
  import { rotor } from '../lib/rotor.svelte';
  import { gridToLatLon, isGrid } from '../lib/geo';
  import { fmtMinutes, sunTimes } from '../lib/sun';
  import CallPanel from './CallPanel.svelte';
  import { addressLines } from '../lib/station';
  import StationCard from './StationCard.svelte';
  import LotwBadge from './LotwBadge.svelte';
  import ClubBadges from './ClubBadges.svelte';
  import { prop } from '../lib/propagation.svelte';
  import { weatherText } from '../lib/propagation';

  const TABS: [TopTab, string][] = [
    ['stats', t('Estatística (F1)')],
    ['info', t('Info (F2)')],
    ['awards', t('Diplomas (F3)')],
    ['my', t('Minha estação (F4)')],
    ['ext', t('Extra (F5)')],
  ];

  const call = $derived(app.draft.call.length >= 2 ? app.draft.call : '');
  const info = $derived(call ? app.lookup(call) : undefined);
  const matrix = $derived(info ? entityMatrix(app.log, info) : undefined);
  const alert = $derived(matrix ? alertFor(matrix, app.draft.band, app.draft.mode) : undefined);
  const qsl = $derived(info ? qslCells(app.log, info, call, app.draft.band, app.draft.mode) : undefined);
  /** Desta estação, não do país: o país confirmado por outra aparece nos quadros de baixo. */
  const confs = $derived(call ? callConfirmations(app.log, call) : []);
  const newGrid = $derived(isGrid(app.draft.grid) && isNewGrid(app.log, app.draft.grid));
  const newGridBand = $derived(isGrid(app.draft.grid) && isNewGrid(app.log, app.draft.grid, app.draft.band));
  const qd = $derived(lookup.data && lookup.data.call === call ? lookup.data : undefined);

  /** Os quatro avisos grandes: acende quando o contato vale. */
  const lamps = $derived([
    { id: 'one', label: t('PAÍS NOVO'), on: alert === 'NEW_ONE' },
    { id: 'band', label: t('BANDA NOVA'), on: alert === 'NEW_BAND' || alert === 'NEW_SLOT' },
    { id: 'mode', label: t('MODO NOVO'), on: alert === 'NEW_MODE' || alert === 'NEW_SLOT' },
    { id: 'grid', label: t('GRID NOVO'), on: newGrid },
    { id: 'gband', label: t('GRID/BANDA'), on: !newGrid && newGridBand },
    { id: 'mode2', label: t('CONFIRMADO'), on: confs.length > 0, tip: confs.length ? confs.slice(0, 8).join(' · ') : t('Acende quando um contato com esta estação foi confirmado') },
  ]);

  const SCOPES = [
    ['country', t('País · Indic.')],
    ['band', t('Banda · Indic.')],
    ['mode', t('Modo · Indic.')],
  ] as const;
  const SVC: Record<string, string> = { QSL: 'QSL', EQSL: 'eQSL', LOTW: 'LoTW', QRZCOM: 'QRZ' };
  const GLBL: Record<string, string> = { PHONE: 'PH', CW: 'CW', DIGI: 'DIG' };

  const cellTitle = (c: Cell) => (c === 'confirmed' ? t('confirmado') : c === 'worked' ? t('trabalhado') : t('nada'));

  // F3
  const awardRows = $derived(
    app.topTab === 'awards'
      ? [...AWARDS, ...customAwards.defs].map((a) => {
          const tt = awardTotals(computeAward(a, app.log, a.confirm, app.cty.entities));
          return { name: a.name, hint: a.hint, w: tt.worked, c: tt.confirmed, pct: awardProgress(a, tt).pct };
        })
      : [],
  );

  // F4
  const tot = $derived(totals(app.log, app.cty.entities));
  const my = $derived(isGrid(app.station.grid) ? gridToLatLon(app.station.grid) : undefined);
  // anda com o relógio: o programa pode ficar dias aberto
  let now = $state(new Date());
  const tick = setInterval(() => (now = new Date()), 60_000);
  onDestroy(() => clearInterval(tick));
  const sun = $derived(my ? sunTimes(my.lat, my.lon, now) : null);
  $effect(() => {
    if (app.topTab === 'my' && my) void prop.my.at(my.lat, my.lon);
  });
  const perBand = $derived.by(() => {
    if (app.topTab !== 'my') return [];
    const m = new Map<string, number>();
    for (const q of app.log) m.set(q.band, (m.get(q.band) ?? 0) + 1);
    const max = Math.max(1, ...m.values());
    return MATRIX_BANDS.filter((b) => m.has(b)).map((b) => ({ band: b, n: m.get(b)!, pct: (m.get(b)! / max) * 100 }));
  });
</script>

<section class="cstats">
  <nav class="tabs">
    {#each TABS as [id, label] (id)}
      <button class:sel={app.topTab === id} onclick={() => app.setTop(id)}>{label}</button>
    {/each}
  </nav>

  <div class="body">
    {#if app.topTab === 'stats'}
      <div class="stats">
        <div class="left">
          <div class="lamps">
            {#each lamps as l (l.id)}<span class="lamp {l.id}" class:on={l.on} title={l.tip}>{l.label}</span>{/each}
          </div>
          {#if call}<ClubBadges {call} />{/if}

          <div class="qsl">
            {#each SCOPES as [k, label] (k)}
              <table>
                <thead><tr><th colspan="3">{label}</th></tr></thead>
                <tbody>
                  {#each QSL_SERVICES as s (s)}
                    {@const c = qsl?.[k][s]}
                    <tr>
                      <td class="svc">{SVC[s]}</td>
                      <td class="c {c?.entity ?? 'none'}" title="{t('País')}: {cellTitle(c?.entity ?? 'none')}"></td>
                      <td class="c {c?.call ?? 'none'}" title="{call || t('Indicativo')}: {cellTitle(c?.call ?? 'none')}"></td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            {/each}
          </div>

          <table class="grid">
            <thead>
              <tr>
                <th></th>
                {#each MATRIX_BANDS as b (b)}<th class:cur={b === app.draft.band}>{b.replace('m', '')}</th>{/each}
              </tr>
            </thead>
            <tbody>
              {#each GROUPS as g (g)}
                <tr>
                  <th>{GLBL[g]}</th>
                  {#each MATRIX_BANDS as b (b)}
                    {@const c = matrix?.cells[b]?.[g] ?? 'none'}
                    <td class="c {c}" class:cur={b === app.draft.band} title="{t('País')} · {b} {GLBL[g]}: {cellTitle(c)}"></td>
                  {/each}
                </tr>
              {/each}
            </tbody>
          </table>
          <div class="legend"><span class="c worked"></span>{t('trabalhado')} <span class="c confirmed"></span>{t('confirmado')} <i>{t('(quadro do país)')}</i></div>
        </div>

        <div class="right">
          {#if qd}
            <StationCard d={qd} km={dx.path?.km} az={dx.path?.az} fit />
          {:else if info}
            <div class="ent">
              <div class="cname">{info.name}</div>
              <div class="facts mono">
                <span>{info.prefix}</span><span>{info.cont}</span><span>CQ {info.cqz}</span><span>ITU {info.ituz}</span>
                {#if dx.path}<span>{Math.round(dx.path.km).toLocaleString(LOCALE)} km</span><span>{Math.round(dx.path.az)}°</span>{/if}
              </div>
              {#if matrix}<div class="n">{t('{0} QSOs com este país', matrix.qsos)}</div>{/if}
              <div class="n"><LotwBadge call={dx.call} /></div>
              {#if lookup.loading}<div class="n">{t('Consultando…')}</div>{/if}
            </div>
          {:else}
            <div class="ent empty">{t('Digite um indicativo')}</div>
          {/if}
        </div>
      </div>
    {:else if app.topTab === 'info'}
      <div class="fill"><CallPanel /></div>
    {:else if app.topTab === 'awards'}
      <div class="awards">
        {#each awardRows as a (a.name)}
          <div class="aw" title={a.hint}>
            <b>{a.name}</b>
            <span class="track"><span class="fillbar" style:width="{a.pct}%"></span></span>
            <span class="mono">{t('{0} conf. · {1} trab.', a.c, a.w)}</span>
          </div>
        {/each}
        <button class="small" onclick={() => app.setBottom('diplomas')}>{t('Abrir os diplomas')}</button>
      </div>
    {:else if app.topTab === 'my'}
      <div class="my">
        <dl>
          <dt>{t('Indicativo')}</dt><dd class="mono">{app.station.call || '—'}</dd>
          <dt>{t('Nome')}</dt><dd>{app.station.name || '—'}</dd>
          <dt>QTH</dt><dd>{app.station.qth || '—'}</dd>
          {#if addressLines(app.station).length}<dt>{t('Endereço')}</dt><dd>{addressLines(app.station).join(' · ')}</dd>{/if}
          <dt>{t('Zonas')}</dt><dd class="mono">{app.station.cont || '—'} · CQ {app.station.cqz || '—'} · ITU {app.station.ituz || '—'}{app.station.dxcc ? ` · DXCC ${app.station.dxcc}` : ''}</dd>
          <dt>{t('Grid')}</dt><dd class="mono">{app.station.grid || '—'}</dd>
          <dt>{t('Potência')}</dt><dd class="mono">{app.station.txPwr || '—'} W</dd>
          <dt>{t('Rádio')}</dt><dd>{rig.standby !== 'none' ? 'WSJT-X' : (rig.active?.name ?? '—')} {rig.live.connected ? '●' : ''}</dd>
          <dt>{t('Rotor')}</dt><dd>{rotor.cfg.enabled ? (rotor.live.connected ? t('ligado') : t('sem resposta')) : '—'}</dd>
          {#if prop.my.data}<dt>{t('Tempo')}</dt><dd><span class="mono">{prop.my.data.temp?.toFixed(1) ?? '—'}°C</span> · {t(weatherText(prop.my.data.code))} · <span class="mono">{prop.my.data.humidity ?? '—'}%</span> · <span class="mono">{Math.round(prop.my.data.wind ?? 0)} km/h</span></dd>{/if}
          {#if sun}<dt>{t('Sol')}</dt><dd class="mono">☀ {fmtMinutes(sun.rise)}Z · ☾ {fmtMinutes(sun.set)}Z</dd>{/if}
          <dt>{t('Log')}</dt><dd class="mono">{t('{0} QSOs · DXCC {1}/{2}', tot.qsos.toLocaleString(LOCALE), tot.dxccConfirmed, tot.dxccWorked)}</dd>
        </dl>
        <div class="bands">
          {#each perBand as b (b.band)}
            <div class="bar"><span class="mono">{b.band}</span><span class="track"><span class="fillbar" style:width="{b.pct}%"></span></span><span class="mono">{b.n}</span></div>
          {/each}
        </div>
        <button class="small" onclick={() => app.openSettings()}>{t('Configurar')}</button>
      </div>
    {:else}
      <div class="ext">
        {#if qd}
          <dl>
            {#each [[t('Nome'), qd.name], [t('Apelido'), qd.nick], ['QTH', qd.qth], [t('Estado'), qd.state], [t('Condado'), qd.county], [t('País'), qd.country], [t('Endereço'), [qd.street, qd.zip].filter(Boolean).join(' · ')], ['E-mail', qd.email], ['QSL via', qd.qslVia], ['IOTA', qd.iota], [t('Classe'), qd.licClass], [t('Validade'), qd.expires], ['LoTW', qd.lotw === undefined ? '' : qd.lotw ? t('usa') : t('não usa')], ['eQSL', qd.eqsl === undefined ? '' : qd.eqsl ? t('usa') : t('não usa')], [t('Outros indicativos'), qd.aliases], ['Site', qd.url]] as [k, v] (k)}
              {#if v}<dt>{k}</dt><dd>{v}</dd>{/if}
            {/each}
          </dl>
          <div class="src">{t('Fonte: {0}', qd.source)}</div>
        {:else}
          <div class="empty">{lookup.active ? t('Digite um indicativo para ver a ficha completa do {0}.', lookup.cfg.service === 'qrz' ? 'QRZ.com' : 'HamQTH') : t('Ligue o QRZ.com ou o HamQTH em Configurações para ver a ficha completa.')}</div>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .cstats {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
  }
  .tabs {
    display: flex;
    gap: 2px;
    padding: 6px 6px 0;
  }
  .tabs button {
    padding: 3px 10px;
    font-size: 12px;
    border-radius: 4px 4px 0 0;
    background: var(--s-in, #0d1b30);
    border-color: var(--line);
    border-bottom: none;
    color: var(--muted);
  }
  .tabs button.sel {
    background: var(--s-head, #13294a);
    color: var(--text);
    font-weight: 700;
  }
  .body {
    flex: 1;
    min-height: 0;
    overflow: auto;
    background: var(--s-head, #13294a);
    border-top: 1px solid var(--line-2);
    padding: 8px;
    display: flex;
  }
  .body > * {
    flex: 1;
    min-width: 0;
  }
  .fill {
    display: flex;
  }
  .fill > :global(*) {
    flex: 1;
  }
  .stats {
    display: flex;
    gap: 10px;
  }
  .left {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: none;
  }
  .right {
    flex: 1;
    min-width: 0;
    background: var(--s-in, #0d1b30);
    border: 1px solid var(--line);
    border-radius: 4px;
    overflow: auto;
    display: flex;
  }
  .right > :global(*) {
    flex: 1;
  }
  .lamps {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 4px;
  }
  .lamp {
    font-size: 11px;
    font-weight: 700;
    text-align: center;
    padding: 2px 6px;
    border: 1px solid var(--l-cell, #2a3c58);
    background: var(--s-in, #18263b);
    color: var(--t-off, #4b5d78);
    border-radius: 2px;
  }
  .lamp.on {
    color: #fff;
    background: var(--new);
    border-color: #fca5a5;
    box-shadow: 0 0 8px #ef4444aa;
  }
  .lamp.gband.on,
  .lamp.grid.on {
    background: #7c3aed;
    border-color: #c4b5fd;
    box-shadow: 0 0 8px #7c3aedaa;
  }
  .lamp.mode2.on {
    background: var(--f-ok, #15803d);
    border-color: #86efac;
    box-shadow: none;
  }
  .qsl {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
  }
  table {
    border-collapse: collapse;
    font-size: 11px;
  }
  .qsl th {
    font-weight: 600;
    color: var(--muted);
    text-align: left;
    padding: 0 2px 2px;
    white-space: nowrap;
  }
  .svc {
    padding: 0 4px;
    color: var(--text);
    background: var(--s-in, #0d1b30);
    border: 1px solid var(--line);
    width: 40px;
  }
  td.c {
    width: 16px;
    height: 14px;
    border: 1px solid var(--l-cell, #2a3c58);
    background: var(--s-in, #0b1626);
  }
  .c.worked {
    background: var(--f-warn, #f59e0b);
  }
  .c.confirmed {
    background: var(--f-ok, #22c55e);
  }
  .grid th {
    font-weight: 600;
    color: var(--muted);
    padding: 0 3px;
    font-size: 11px;
  }
  .grid th.cur {
    color: var(--accent);
  }
  .grid td.c {
    width: 18px;
  }
  .grid td.cur {
    outline: 1px solid var(--accent);
    outline-offset: -1px;
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 11px;
    color: var(--muted);
  }
  .legend .c {
    display: inline-block;
    width: 12px;
    height: 10px;
    border: 1px solid var(--l-cell, #2a3c58);
  }
  .ent {
    padding: 10px;
  }
  .cname {
    font-size: 18px;
    font-weight: 700;
  }
  .facts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    color: var(--accent);
    margin: 6px 0;
  }
  .n,
  .empty,
  .src {
    color: var(--muted);
    font-size: 12px;
  }
  .empty {
    display: grid;
    place-items: center;
    text-align: center;
    padding: 10px;
  }
  .awards {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .aw {
    display: grid;
    grid-template-columns: 50px 1fr 150px;
    gap: 10px;
    align-items: center;
    font-size: 12px;
  }
  .track {
    height: 8px;
    background: var(--s-in, #0b1626);
    border-radius: 4px;
    overflow: hidden;
  }
  .fillbar {
    display: block;
    height: 100%;
    background: linear-gradient(90deg, var(--f-ok, #22c55e), #22d3ee);
  }
  .small {
    align-self: flex-start;
    padding: 2px 10px;
    font-size: 12px;
  }
  .my {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 6px 20px;
    align-content: start;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 3px 12px;
    margin: 0;
    font-size: 12px;
  }
  dt {
    color: var(--muted);
  }
  dd {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .bands {
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 11px;
  }
  .bar {
    display: grid;
    grid-template-columns: 38px 1fr 40px;
    gap: 6px;
    align-items: center;
  }
  .ext {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
</style>
