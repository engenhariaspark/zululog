<script lang="ts">
  import { onDestroy } from 'svelte';
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { cluster } from '../lib/net.svelte';
  import { dx } from '../lib/dxpath.svelte';
  import { prop } from '../lib/propagation.svelte';
  import { predict, PRED_BANDS } from '../lib/hfpred';
  import { alertFor, matrixIndex, type Alert } from '../lib/worked';
  import { bestOpening, dxccCount, entityKey, neededEntities, type NeedKind } from '../lib/needed';
  import type { SpotItem } from '../lib/spots';
  import PropForecast from './PropForecast.svelte';

  /**
   * O que falta: entidades DXCC que faltam (trabalhar ou confirmar), quem delas está no cluster agora,
   * e quando cada uma deve abrir (pela previsão simplificada de hora × banda).
   */
  let kind = $state<NeedKind>((localStorage.getItem('zululog.falta.tipo') as NeedKind) || 'unworked');
  let band = $state(localStorage.getItem('zululog.falta.banda') ?? '');
  let cont = $state('');
  let sort = $state<'now' | 'km' | 'name'>('now');
  let open = $state<string | null>(null);
  $effect(() => {
    localStorage.setItem('zululog.falta.tipo', kind);
    localStorage.setItem('zululog.falta.banda', band);
  });

  let nowMs = $state(Date.now());
  const tick = setInterval(() => (nowMs = Date.now()), 60_000);
  onDestroy(() => clearInterval(tick));
  const hour = $derived(new Date(nowMs).getUTCHours());

  const BANDS = PRED_BANDS.map((b) => b[0]);
  const CONTS: [string, string][] = [['AF', t('África')], ['AS', t('Ásia')], ['EU', t('Europa')], ['NA', t('América do Norte')], ['OC', t('Oceania')], ['SA', t('América do Sul')]];
  const sfi = $derived(prop.solar?.sfi ?? 120);
  const k = $derived(prop.solar?.k ?? 2);

  const count = $derived(dxccCount(app.log, app.cty.entities));
  const need = $derived(neededEntities(app.log, app.cty.entities, kind, band, dx.myPos));

  /** O spot mais novo de cada entidade que falta, e os spots que valem país/banda novos. */
  const index = $derived(matrixIndex(app.log));
  const live = $derived.by(() => {
    const byKey = new Map<string, SpotItem>();
    const hot: { s: SpotItem; country: string; alert: Alert }[] = [];
    for (const s of cluster.spots) {
      if (nowMs - s.at > 30 * 60_000) continue;
      const info = app.lookup(s.call);
      if (!info) continue;
      const key = entityKey(info);
      if (!byKey.has(key)) byKey.set(key, s);
      const a = alertFor(index(info), s.band, s.mode);
      if ((a === 'NEW_ONE' || a === 'NEW_BAND') && hot.length < 30) hot.push({ s, country: info.name, alert: a });
    }
    return { byKey, hot };
  });

  const rows = $derived.by(() => {
    const out = need
      .filter((r) => !cont || r.entity.cont === cont)
      .map((r) => {
        const pred = dx.myPos ? bestOpening(predict(dx.myPos, r.entity, sfi, k), hour, band || undefined) : undefined;
        return { ...r, pred, spot: live.byKey.get(r.key) };
      });
    out.sort((a, b) => {
      if (sort === 'name') return a.entity.name.localeCompare(b.entity.name);
      if (sort === 'km') return (a.km ?? 0) - (b.km ?? 0);
      // agora: quem está no cluster primeiro, depois a maior chance nesta hora
      return (b.spot ? 1 : 0) - (a.spot ? 1 : 0) || (b.pred?.now ?? 0) - (a.pred?.now ?? 0) || a.entity.name.localeCompare(b.entity.name);
    });
    return out;
  });

  const ago = (s: SpotItem) => Math.max(0, Math.round((nowMs - s.at) / 60_000));
  const pct = (v: number) => `${Math.round(v * 100)}%`;
  const lvl = (v: number) => (v >= 0.75 ? 'g3' : v >= 0.5 ? 'g2' : v >= 0.2 ? 'g1' : 'g0');
  const ALERT_TXT: Record<string, string> = { NEW_ONE: t('País novo'), NEW_BAND: t('Banda nova') };
</script>

<div class="miss">
  <div class="top">
    <div class="tot">
      <b>{count.worked}</b><span>{t('trabalhadas')}</span>
      <b>{count.confirmed}</b><span>{t('confirmadas')}</span>
      <b>{count.total - count.worked}</b><span>{t('faltam trabalhar (de {0})', count.total)}</span>
    </div>
    <div class="filters">
      <select bind:value={kind} title={t('O que mostrar')}>
        <option value="unworked">{t('Não trabalhadas')}</option>
        <option value="unconfirmed">{t('Trabalhadas, sem confirmação')}</option>
      </select>
      <select bind:value={band} title={t('Banda')}>
        <option value="">{t('Qualquer banda')}</option>
        {#each BANDS as b (b)}<option value={b}>{b}</option>{/each}
      </select>
      <select bind:value={cont} title={t('Continente')}>
        <option value="">{t('Todos os continentes')}</option>
        {#each CONTS as [c, n] (c)}<option value={c}>{n}</option>{/each}
      </select>
      <select bind:value={sort} title={t('Ordem')}>
        <option value="now">{t('No ar e chance agora')}</option>
        <option value="km">{t('Mais perto primeiro')}</option>
        <option value="name">{t('Nome')}</option>
      </select>
    </div>
  </div>

  <div class="hot">
    <b>{t('No cluster agora')}</b>
    {#if live.hot.length}
      {#each live.hot as h (h.s.call + h.s.freqKhz + h.s.at)}
        <button class="spot {h.alert}" onclick={() => app.takeSpot(h.s)} title={t('{0} · {1} · há {2} min · por {3}', ALERT_TXT[h.alert], h.country, ago(h.s), h.s.spotter)}>
          <span class="mono">{h.s.call}</span> <small>{(h.s.freqKhz / 1000).toFixed(3)} {h.s.mode}</small> <em>{h.country}</em>
        </button>
      {/each}
    {:else if !cluster.state.connected}
      <span class="note">{t('Conecte o cluster (F8) para ver aqui quem está no ar valendo país ou banda nova.')}</span>
    {:else}
      <span class="note">{t('Ninguém valendo país ou banda nova nos últimos 30 minutos.')}</span>
    {/if}
  </div>

  {#if !dx.myPos}<p class="note">{t('Coloque o grid da estação em Configurações → Estação para ver distância e previsão.')}</p>{/if}

  <div class="scroll">
    <table>
      <thead>
        <tr>
          <th>{t('Entidade')}</th>
          <th>{t('Prefixo')}</th>
          <th>{t('Cont.')}</th>
          <th class="r">km</th>
          <th class="r">{t('Rumo')}</th>
          <th>{t('Agora ({0}Z)', String(hour).padStart(2, '0'))}</th>
          <th>{t('Melhor banda · horas UTC')}</th>
          <th>{t('No cluster')}</th>
          {#if kind === 'unconfirmed'}<th>{t('Trabalhada em')}</th>{/if}
        </tr>
      </thead>
      <tbody>
        {#each rows as r (r.key)}
          <tr class:sel={open === r.key} onclick={() => (open = open === r.key ? null : r.key)} title={t('Clique para ver a previsão hora a hora')}>
            <td>{r.entity.name}</td>
            <td class="mono">{r.entity.prefix}</td>
            <td>{r.entity.cont}</td>
            <td class="r mono">{r.km != null ? Math.round(r.km).toLocaleString(LOCALE) : '—'}</td>
            <td class="r mono">{r.az != null ? `${Math.round(r.az)}°` : '—'}</td>
            <td>{#if r.pred?.nowBand && r.pred.now >= 0.2}<span class="lv {lvl(r.pred.now)}">{r.pred.nowBand} {pct(r.pred.now)}</span>{:else}<span class="dim">{t('fechado')}</span>{/if}</td>
            <td class="mono">{r.pred?.hours ? `${r.pred.band} · ${r.pred.hours}` : '—'}</td>
            <td>
              {#if r.spot}
                {@const s = r.spot}
                <button class="ghost small take" onclick={(e) => { e.stopPropagation(); app.takeSpot(s); }} title={t('Pegar o spot (indicativo, banda e frequência)')}>{s.call} {(s.freqKhz / 1000).toFixed(3)} · {t('há {0} min', ago(s))}</button>
              {/if}
            </td>
            {#if kind === 'unconfirmed'}<td class="mono dim">{r.bands.join(' ')}</td>{/if}
          </tr>
          {#if open === r.key}
            <tr class="fc"><td colspan={kind === 'unconfirmed' ? 9 : 8}><PropForecast target={r.entity} /></td></tr>
          {/if}
        {:else}
          <tr><td colspan="9" class="note">{kind === 'unworked' ? t('Nenhuma entidade faltando com esse filtro. 🎉') : t('Nada sem confirmação com esse filtro.')}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="note">{t('{0} entidades na lista. A previsão é simplificada (SFI {1}, K {2}): mostra a banda e a hora prováveis, não garante a abertura.', rows.length, sfi, k)}</p>
</div>

<style>
  .miss {
    display: flex;
    flex-direction: column;
    gap: 8px;
    height: 100%;
    min-height: 0;
  }
  .top {
    display: flex;
    gap: 12px;
    align-items: center;
    flex-wrap: wrap;
    justify-content: space-between;
  }
  .tot {
    display: flex;
    gap: 6px;
    align-items: baseline;
    flex-wrap: wrap;
  }
  .tot b {
    font-size: 18px;
    font-variant-numeric: tabular-nums;
  }
  .tot span {
    color: var(--muted);
    font-size: 12px;
    margin-right: 10px;
  }
  .filters {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  .filters select {
    width: auto;
    padding: 3px 6px;
    font-size: 12px;
  }
  .hot {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    align-items: center;
    font-size: 12px;
  }
  .hot .spot {
    padding: 2px 8px;
    font-size: 12px;
    border-radius: 6px;
    border: 1px solid var(--line-2);
  }
  .hot .spot.NEW_ONE {
    border-color: var(--new);
  }
  .hot .spot.NEW_BAND {
    border-color: var(--warn);
  }
  .hot .spot em {
    color: var(--muted);
    font-style: normal;
  }
  .scroll {
    flex: 1;
    min-height: 120px;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12.5px;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--s-head, #13294a);
    color: var(--muted);
    font-weight: 600;
    text-align: left;
    padding: 4px 8px;
    z-index: 1;
  }
  td {
    padding: 3px 8px;
    border-bottom: 1px solid var(--line);
    white-space: nowrap;
  }
  tbody tr:not(.fc) {
    cursor: pointer;
  }
  tbody tr:not(.fc):hover,
  tr.sel {
    background: var(--s-head, #16305a);
  }
  tr.fc td {
    white-space: normal;
    background: var(--s-in, #0b1626);
    padding: 8px;
  }
  .r {
    text-align: right;
  }
  .dim {
    color: var(--dim);
  }
  .note {
    color: var(--muted);
    font-size: 12px;
    margin: 0;
  }
  .lv {
    padding: 0 6px;
    border-radius: 4px;
    font-size: 12px;
  }
  .lv.g3 {
    background: var(--f-ok, #16a34a);
  }
  .lv.g2 {
    background: #65a30d99;
  }
  .lv.g1 {
    background: #ca8a0466;
  }
  .take {
    padding: 0 6px;
    font-size: 12px;
  }
</style>
