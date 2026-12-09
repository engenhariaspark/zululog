<script lang="ts">
  import { LOCALE, t } from '../../lib/i18n';
  import { app, VERSION } from '../../lib/app.svelte';
  import { BANDS, MODES } from '../../lib/bands';
  import { writeAdif } from '../../lib/adif';
  import { saveTextFile } from '../../lib/fileio';
  import { ask } from '../../lib/ask.svelte';
  import type { Qso } from '../../lib/types';

  /**
   * Gerenciador de QSOs: achar QSOs por vários filtros e mexer em muitos de uma vez
   * (trocar um campo, recalcular o país, exportar, excluir).
   */
  let call = $state('');
  let from = $state('');
  let to = $state('');
  let band = $state('');
  let mode = $state('');
  let country = $state('');
  let conf = $state<'' | 'any' | 'none' | 'lotw' | 'qsl' | 'eqsl' | 'nolotw'>('');
  let only = $state<'' | 'dup' | 'nocountry' | 'nogrid' | 'noname'>('');

  const CONF: [typeof conf, string][] = [
    ['', t('Qualquer confirmação')],
    ['any', t('Confirmados (qualquer)')],
    ['none', t('Não confirmados')],
    ['lotw', t('Confirmados pelo LoTW')],
    ['qsl', t('Cartão recebido')],
    ['eqsl', t('eQSL recebido')],
    ['nolotw', t('Não enviados ao LoTW')],
  ];
  const ONLY: [typeof only, string][] = [
    ['', t('Todos')],
    ['dup', t('Repetidos (mesmo indicativo, banda e modo em 10 min)')],
    ['nocountry', t('Sem país')],
    ['nogrid', t('Sem grid')],
    ['noname', t('Sem nome')],
  ];

  /** QSOs repetidos: mesmo indicativo, banda e modo com menos de 10 minutos de diferença. */
  const dupIds = $derived.by(() => {
    if (only !== 'dup') return new Set<number>();
    const ids = new Set<number>();
    const last = new Map<string, Qso>();
    for (const q of app.log) {
      const k = `${q.call}|${q.band}|${q.mode}`;
      const p = last.get(k);
      if (p && Date.parse(q.start) - Date.parse(p.start) < 10 * 60_000) {
        if (p.id !== undefined) ids.add(p.id);
        if (q.id !== undefined) ids.add(q.id);
      }
      last.set(k, q);
    }
    return ids;
  });

  const list = $derived.by(() => {
    const c = call.trim().toUpperCase();
    const ct = country.trim().toLowerCase();
    return app.log.filter((q) => {
      if (c && !(c.includes('*') ? new RegExp('^' + c.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(q.call) : q.call.includes(c))) return false;
      const d = q.start.slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      if (band && q.band !== band) return false;
      if (mode && q.mode !== mode) return false;
      if (ct && !(q.country ?? '').toLowerCase().includes(ct)) return false;
      const L = q.lotwRcvd === 'Y';
      const Q = q.qslRcvd === 'Y';
      const E = q.eqslRcvd === 'Y';
      if (conf === 'any' && !(L || Q || E)) return false;
      if (conf === 'none' && (L || Q || E)) return false;
      if (conf === 'lotw' && !L) return false;
      if (conf === 'qsl' && !Q) return false;
      if (conf === 'eqsl' && !E) return false;
      if (conf === 'nolotw' && q.lotwSent === 'Y') return false;
      if (only === 'dup' && (q.id === undefined || !dupIds.has(q.id))) return false;
      if (only === 'nocountry' && q.country) return false;
      if (only === 'nogrid' && q.grid) return false;
      if (only === 'noname' && q.name) return false;
      return true;
    });
  });
  // a tabela mostra os 1000 mais novos; as ações valem para todos os escolhidos
  const shown = $derived(list.slice(-1000).reverse());

  /** null = todos da lista */
  let picked = $state<Set<number> | null>(null);
  $effect(() => {
    void list;
    picked = null;
  });
  const chosen = $derived(picked === null ? list : list.filter((q) => q.id !== undefined && picked!.has(q.id)));
  const isOn = (q: Qso) => picked === null || (q.id !== undefined && picked.has(q.id));
  function toggle(q: Qso, on: boolean) {
    const s = new Set(picked ?? list.map((x) => x.id!));
    if (on) s.add(q.id!);
    else s.delete(q.id!);
    picked = s;
  }

  // ---- mudar um campo em todos os escolhidos
  type FieldId = 'band' | 'mode' | 'rstSent' | 'rstRcvd' | 'comment' | 'stationCall' | 'myGrid' | 'txPwr' | 'qslSent' | 'qslRcvd' | 'lotwSent' | 'eqslSent' | 'QSL_VIA' | 'OPERATOR' | 'CONTEST_ID' | 'MY_RIG' | 'MY_ANTENNA';
  const FIELDS: [FieldId, string][] = [
    ['band', t('Banda')],
    ['mode', t('Modo')],
    ['rstSent', t('RST enviado')],
    ['rstRcvd', t('RST recebido')],
    ['comment', t('Comentário')],
    ['stationCall', t('Indicativo da estação (STATION_CALLSIGN)')],
    ['OPERATOR', t('Operador (OPERATOR)')],
    ['myGrid', t('Meu grid (MY_GRIDSQUARE)')],
    ['txPwr', t('Potência (TX_PWR)')],
    ['MY_RIG', t('Meu rádio (MY_RIG)')],
    ['MY_ANTENNA', t('Minha antena (MY_ANTENNA)')],
    ['CONTEST_ID', t('Concurso (CONTEST_ID)')],
    ['qslSent', t('Cartão enviado (Y/N/R/Q)')],
    ['qslRcvd', t('Cartão recebido (Y/N)')],
    ['lotwSent', t('Enviado ao LoTW (Y/N)')],
    ['eqslSent', t('Enviado ao eQSL (Y/N)')],
    ['QSL_VIA', t('QSL via')],
  ];
  const EXTRA = new Set<FieldId>(['QSL_VIA', 'OPERATOR', 'CONTEST_ID', 'MY_RIG', 'MY_ANTENNA']);
  let field = $state<FieldId>('comment');
  let value = $state('');
  let busy = $state(false);

  function setField(q: Qso, f: FieldId, v: string): Qso {
    const val = v.trim();
    if (EXTRA.has(f)) {
      const extra = { ...q.extra };
      if (val) extra[f] = f === 'QSL_VIA' ? val.toUpperCase() : val;
      else delete extra[f];
      return { ...q, extra };
    }
    if (f === 'txPwr') return { ...q, txPwr: val ? Number(val.replace(',', '.')) || undefined : undefined };
    if (f === 'stationCall' || f === 'qslSent' || f === 'qslRcvd' || f === 'lotwSent' || f === 'eqslSent') return { ...q, [f]: val.toUpperCase() || undefined };
    if (f === 'band' || f === 'mode') return val ? { ...q, [f]: val } : q;
    return { ...q, [f]: val || undefined };
  }

  async function applyField() {
    if (!chosen.length) return;
    const label = FIELDS.find((x) => x[0] === field)?.[1] ?? field;
    if (!(await ask(t('Trocar "{0}" para "{1}" em {2} QSOs?', label, value || t('(vazio)'), chosen.length)))) return;
    busy = true;
    try {
      await app.updateMany(chosen.map((q) => setField(q, field, value)));
      app.notify(t('{0} QSOs alterados', chosen.length));
    } finally {
      busy = false;
    }
  }

  async function refreshCountry() {
    if (!chosen.length) return;
    if (!(await ask(t('Recalcular país, continente e zonas de {0} QSOs pela base de países?', chosen.length)))) return;
    busy = true;
    try {
      const changed = chosen.map((q) => app.refreshEntity(q)).filter((q, i) => JSON.stringify(q) !== JSON.stringify(chosen[i]));
      await app.updateMany(changed);
      app.notify(t('{0} QSOs corrigidos', changed.length));
    } finally {
      busy = false;
    }
  }

  async function exportSel() {
    if (!chosen.length) return;
    const name = `${app.station.call || 'zululog'}-selecao-${new Date().toISOString().slice(0, 10)}.adi`.replace(/[\\/]/g, '-');
    const p = await saveTextFile(t('Exportar ADIF'), name, 'adi', writeAdif(chosen, VERSION));
    if (p) app.notify(t('{0} QSOs exportados para {1}', chosen.length, p));
  }

  async function deleteSel() {
    if (!chosen.length) return;
    if (!(await ask(t('Excluir {0} QSOs do log? Antes é feita uma cópia do banco na pasta de backup, mas no log eles somem.', chosen.length), true))) return;
    busy = true;
    try {
      await app.deleteMany(chosen);
    } finally {
      busy = false;
    }
  }

  function clear() {
    call = from = to = band = mode = country = '';
    conf = '';
    only = '';
  }
  const fmt = (q: Qso) => `${q.start.slice(8, 10)}/${q.start.slice(5, 7)}/${q.start.slice(0, 4)} ${q.start.slice(11, 16)}`;
  const qsl = (q: Qso) => [q.lotwRcvd === 'Y' ? 'L' : '', q.qslRcvd === 'Y' ? 'Q' : '', q.eqslRcvd === 'Y' ? 'E' : ''].join('') || '—';
</script>

<div class="tool">
  <div class="row">
    <label>{t('Indicativo (* = qualquer)')}<input class="mono" style="width:150px" bind:value={call} placeholder="PY2* / *ABC" /></label>
    <label>{t('De')}<input type="date" bind:value={from} /></label>
    <label>{t('Até')}<input type="date" bind:value={to} /></label>
    <label
      >{t('Banda')}<select bind:value={band}
        ><option value="">{t('Todas')}</option>{#each BANDS as b (b.band)}<option>{b.band}</option>{/each}</select
      ></label
    >
    <label
      >{t('Modo')}<select bind:value={mode}
        ><option value="">{t('Todos')}</option>{#each MODES as m (m.mode)}<option>{m.mode}</option>{/each}</select
      ></label
    >
    <label>{t('País')}<input style="width:140px" bind:value={country} /></label>
    <label>{t('Confirmação')}<select bind:value={conf}>{#each CONF as [id, l] (id)}<option value={id}>{l}</option>{/each}</select></label>
    <label>{t('Mostrar')}<select bind:value={only}>{#each ONLY as [id, l] (id)}<option value={id}>{l}</option>{/each}</select></label>
    <button class="ghost small" onclick={clear}>{t('Limpar filtros')}</button>
  </div>

  <div class="row">
    <span class="hint">
      {t('{0} QSOs no filtro · {1} escolhidos', list.length.toLocaleString(LOCALE), chosen.length.toLocaleString(LOCALE))}
      {#if list.length > shown.length}· {t('a tabela mostra os {0} mais novos', shown.length)}{/if}
    </span>
    <button class="ghost small" onclick={() => (picked = null)}>{t('Todos')}</button>
    <button class="ghost small" onclick={() => (picked = new Set())}>{t('Nenhum')}</button>
  </div>

  <div class="scroll">
    <table class="grid">
      <thead>
        <tr><th></th><th>{t('Data / UTC')}</th><th>{t('Indicativo')}</th><th>{t('Banda')}</th><th>{t('Modo')}</th><th>MHz</th><th>RST</th><th>{t('Nome')}</th><th>{t('País')}</th><th>Grid</th><th>QSL</th><th></th></tr>
      </thead>
      <tbody>
        {#each shown as q (q.id)}
          <tr class:off={!isOn(q)} ondblclick={() => (app.editing = { ...q })}>
            <td><input type="checkbox" checked={isOn(q)} onchange={(e) => toggle(q, e.currentTarget.checked)} /></td>
            <td class="mono">{fmt(q)}</td>
            <td class="c">{q.call}</td>
            <td>{q.band}</td>
            <td>{q.mode}</td>
            <td class="mono">{q.freq?.toFixed(3) ?? ''}</td>
            <td class="mono">{q.rstSent ?? ''}/{q.rstRcvd ?? ''}</td>
            <td>{q.name ?? ''}</td>
            <td>{q.country ?? ''}</td>
            <td class="mono">{q.grid ?? ''}</td>
            <td class="mono">{qsl(q)}</td>
            <td><button class="ghost small" onclick={() => (app.editing = { ...q })}>{t('Editar')}</button></td>
          </tr>
        {:else}
          <tr><td colspan="12" class="hint" style="padding:14px">{t('Nenhum QSO neste filtro.')}</td></tr>
        {/each}
      </tbody>
    </table>
  </div>

  <div class="row actions">
    <label
      >{t('Campo')}
      <select bind:value={field}>{#each FIELDS as [id, l] (id)}<option value={id}>{l}</option>{/each}</select>
    </label>
    <label class="grow"
      >{t('Novo valor (vazio apaga o campo)')}
      {#if field === 'band'}
        <select bind:value>{#each BANDS as b (b.band)}<option>{b.band}</option>{/each}</select>
      {:else if field === 'mode'}
        <select bind:value>{#each MODES as m (m.mode)}<option>{m.mode}</option>{/each}</select>
      {:else}
        <input bind:value />
      {/if}
    </label>
    <button disabled={busy || !chosen.length} onclick={applyField}>{t('Aplicar nos {0}', chosen.length)}</button>
    <button disabled={busy || !chosen.length} onclick={refreshCountry} title={t('Refaz país, continente e zonas pela base de países')}>{t('Recalcular país')}</button>
    <button disabled={!chosen.length} onclick={exportSel}>{t('Exportar ADIF')}</button>
    <button class="danger" disabled={busy || !chosen.length} onclick={deleteSel}>{t('Excluir {0}', chosen.length)}</button>
  </div>
</div>

<style>
  tr.off td {
    opacity: 0.45;
  }
  .actions {
    border-top: 1px solid var(--line);
    padding-top: 10px;
  }
</style>
