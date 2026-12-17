<script lang="ts">
  import { LOCALE, t } from '../../lib/i18n';
  import { app, VERSION } from '../../lib/app.svelte';
  import { BANDS, MODES, fmtMhz } from '../../lib/bands';
  import { fieldOk, SEND_FIELDS, setField, type FieldId } from '../../lib/bulkedit';
  import { hasStatus, sameContact } from '../../lib/qsodiff';
  import { dupGroups, stillDups } from '../../lib/logcheck';
  import { qrzlogConfirmed, qrzlogSent } from '../../lib/online';
  import { fold } from '../../lib/text';
  import { writeAdif } from '../../lib/adif';
  import { ask } from '../../lib/ask.svelte';
  import type { Qso } from '../../lib/types';
  import { lookup } from '../../lib/net.svelte';
  import { completeFromLookup, lookupCall, needsFill, FILL_FIELDS, type FillField } from '../../lib/bulkfill';
  import type { CallData } from '../../lib/qrz';
  import { lotwActivity } from '../../lib/lotwact.svelte';
  import { lotwStatus } from '../../lib/lotwact';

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
  let conf = $state<'' | 'any' | 'none' | 'lotw' | 'qsl' | 'eqsl' | 'qrz' | 'nolotw' | 'noqrz' | 'wait' | 'card'>('');
  let only = $state<'' | 'dup' | 'nocountry' | 'nogrid' | 'noname' | 'nostate' | 'nocounty'>('');

  const CONF: [typeof conf, string][] = [
    ['', t('Qualquer confirmação')],
    ['any', t('Confirmados (qualquer)')],
    ['none', t('Não confirmados')],
    ['lotw', t('Confirmados pelo LoTW')],
    ['qsl', t('Cartão recebido')],
    ['eqsl', t('eQSL recebido')],
    ['qrz', t('Confirmados no QRZ.com')],
    ['nolotw', t('Não enviados ao LoTW')],
    ['noqrz', t('Não enviados ao QRZ.com')],
    ['wait', t('Sem LoTW nem cartão, DX usa o LoTW (esperar)')],
    ['card', t('Sem LoTW nem cartão, DX não usa o LoTW (mandar cartão)')],
  ];
  const ONLY: [typeof only, string][] = [
    ['', t('Todos')],
    ['dup', t('Repetidos: só as cópias (mesmo indicativo, banda e modo em 10 min)')],
    ['nocountry', t('Sem país')],
    ['nogrid', t('Sem grid')],
    ['noname', t('Sem nome')],
    ['nostate', t('EUA sem estado')],
    ['nocounty', t('EUA sem condado')],
  ];
  const US = new Set([291, 6, 110]);
  const lotwMap = $derived(conf === 'wait' || conf === 'card' ? lotwActivity.list() : undefined);

  /** Só as cópias (o que fica e os casos de dúvida não entram): a mesma regra de Conferir o log. */
  const dupIds = $derived(only === 'dup' ? new Set([...dupGroups(app.log, 10 * 60_000)].filter(([, d]) => !d.keep).map(([q]) => q.id)) : new Set<number | undefined>());

  const list = $derived.by(() => {
    const c = call.trim().toUpperCase();
    const ct = fold(country.trim());
    return app.log.filter((q) => {
      if (c && !(c.includes('*') ? new RegExp('^' + c.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(q.call) : q.call.includes(c))) return false;
      const d = q.start.slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      if (band && q.band !== band) return false;
      if (mode && q.mode !== mode) return false;
      if (ct && !fold(q.country).includes(ct)) return false;
      const L = q.lotwRcvd === 'Y';
      const Q = q.qslRcvd === 'Y';
      const E = q.eqslRcvd === 'Y';
      const Z = qrzlogConfirmed(q);
      if (conf === 'any' && !(L || Q || E || Z)) return false;
      if (conf === 'none' && (L || Q || E || Z)) return false;
      if (conf === 'lotw' && !L) return false;
      if (conf === 'qsl' && !Q) return false;
      if (conf === 'eqsl' && !E) return false;
      if (conf === 'qrz' && !Z) return false;
      if (conf === 'noqrz' && qrzlogSent(q)) return false;
      if (conf === 'nolotw' && q.lotwSent === 'Y') return false;
      if (conf === 'wait' || conf === 'card') {
        if (!lotwMap || L || Q) return false;
        const lv = lotwStatus(lotwMap, q.call).level;
        if ((lv === 'recente' || lv === 'antigo') !== (conf === 'wait')) return false;
      }
      if (only === 'dup' && (q.id === undefined || !dupIds.has(q.id))) return false;
      if (only === 'nocountry' && q.country) return false;
      if (only === 'nogrid' && q.grid) return false;
      if (only === 'noname' && q.name) return false;
      if (only === 'nostate' && (!q.dxcc || !US.has(q.dxcc) || q.extra.STATE)) return false;
      if (only === 'nocounty' && (!q.dxcc || !US.has(q.dxcc) || q.extra.CNTY)) return false;
      return true;
    });
  });
  // a tabela mostra os 1000 mais novos; as ações valem para todos os escolhidos
  const shown = $derived(list.slice(-1000).reverse());

  /** null = todos da lista */
  let picked = $state<Set<number> | null>(null);
  // só os filtros refazem a escolha: um QSO novo no log (WSJT-X) não desmarca nem marca nada
  $effect(() => {
    void [call, from, to, band, mode, country, conf, only];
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
    ['lotwSent', t('Envio ao LoTW')],
    ['eqslSent', t('Envio ao eQSL')],
    ['QRZCOM_QSO_UPLOAD_STATUS', t('Envio ao QRZ.com')],
    ['CLUBLOG_QSO_UPLOAD_STATUS', t('Envio ao ClubLog')],
    ['QSL_VIA', t('QSL via')],
  ];
  const SEND: [string, string][] = [
    ['', t('A enviar')],
    ['Y', t('Enviado')],
    ['I', t('Não enviar')],
  ];
  let field = $state<FieldId>('comment');
  let value = $state('');
  let busy = $state(false);

  async function applyField() {
    // quem estava escolhido na hora do clique: o log pode mudar com a pergunta aberta
    const sel = [...chosen];
    if (!sel.length) return;
    if (!fieldOk(field, value)) return app.notify(t('"{0}" não serve para esse campo.', value || t('(vazio)')), 'erro');
    const label = FIELDS.find((x) => x[0] === field)?.[1] ?? field;
    const marked = field === 'band' || field === 'mode' || field === 'stationCall' ? sel.filter((q) => hasStatus(q) && !sameContact(q, setField(q, field, value))).length : 0;
    const warn = marked ? ' ' + t('{0} deles já foram enviados ou confirmados, e essas marcas continuam: confira depois.', marked) : '';
    if (!(await ask(t('Trocar "{0}" para "{1}" em {2} QSOs?', label, (SEND_FIELDS.has(field) && SEND.find((x) => x[0] === value)?.[1]) || value || t('(vazio)'), sel.length) + warn))) return;
    busy = true;
    try {
      const [f, v] = [field, value];
      const { done } = await app.changeMany(sel, (cur) => setField(cur, f, v));
      app.notify(t('{0} QSOs alterados', done.length));
    } catch (e) {
      app.notify(t('Não alterei nada: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      busy = false;
    }
  }

  async function refreshCountry() {
    const sel = [...chosen];
    if (!sel.length) return;
    if (!(await ask(t('Recalcular país, continente e zonas de {0} QSOs pela base de países?', sel.length)))) return;
    busy = true;
    try {
      const { done } = await app.changeMany(sel, (cur) => app.refreshEntity(cur));
      app.notify(t('{0} QSOs corrigidos', done.length));
    } catch (e) {
      app.notify(t('Não alterei nada: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      busy = false;
    }
  }

  // ---- completar pela ficha do QRZ.com / HamQTH
  const FILL_LABEL: Record<FillField, string> = {
    name: t('Nome'),
    qth: 'QTH',
    grid: 'Grid',
    state: t('Estado'),
    county: t('Condado (EUA)'),
    qslVia: t('QSL via'),
    iota: 'IOTA',
  };
  let fillOpen = $state(false);
  let fillWant = $state<Record<FillField, boolean>>({ name: true, qth: true, grid: true, state: true, county: true, qslVia: true, iota: true });
  let fillRun = $state<{ done: number; total: number; changed: number; calls: number; stop: boolean; msg: string } | null>(null);

  async function fillFromLookup() {
    const want = FILL_FIELDS.filter((f) => fillWant[f]);
    const todo = chosen.filter((q) => needsFill(q, want));
    if (!want.length) return app.notify(t('Marque pelo menos um campo.'), 'erro');
    if (!todo.length) return app.notify(t('Nenhum dos {0} QSOs escolhidos tem esses campos vazios.', chosen.length));
    const byCall = new Map<string, Qso[]>();
    for (const q of todo) {
      const c = lookupCall(q.call);
      if (c.length >= 3) byCall.set(c, [...(byCall.get(c) ?? []), q]);
    }
    if (!(await ask(t('Consultar {0} indicativos no {1} para completar {2} QSOs? Só os campos vazios são preenchidos; pode levar alguns minutos.', byCall.size, lookup.cfg.service === 'qrz' ? 'QRZ.com' : 'HamQTH', todo.length)))) return;
    fillRun = { done: 0, total: byCall.size, changed: 0, calls: 0, stop: false, msg: '' };
    let jobs: { q: Qso; c: string; d: CallData }[] = [];
    const flush = async () => {
      const now = jobs;
      jobs = [];
      if (!now.length) return;
      const { done } = await app.changeMany(now.map((j) => j.q), (cur, _seen, i) => {
        // a consulta leva minutos: se o indicativo mudou, a ficha não é mais dele
        if (lookupCall(cur.call) !== now[i].c) return undefined;
        const r = completeFromLookup(cur, now[i].d, want);
        return r.fields.length ? r.qso : cur;
      });
      if (fillRun) fillRun.changed += done.length;
    };
    try {
      for (const [c, qs] of byCall) {
        if (fillRun.stop) break;
        let d;
        try {
          d = await lookup.quiet(c);
        } catch (e) {
          fillRun.msg = '⚠ ' + (e instanceof Error ? e.message : String(e));
          break;
        }
        if (d) fillRun.calls++;
        if (d) for (const q of qs) if (completeFromLookup(q, d, want).fields.length) jobs.push({ q, c, d });
        fillRun.done++;
        if (jobs.length >= 25) await flush();
        await new Promise((r) => setTimeout(r, 250)); // sem pressa: não sobrecarregar o serviço
      }
      await flush();
      if (!fillRun.msg) fillRun.msg = fillRun.stop ? t('Parado.') : t('Pronto.');
      app.notify(t('{0} QSOs completados pela ficha', fillRun.changed));
    } catch (e) {
      await flush().catch(() => undefined);
      fillRun.msg = '⚠ ' + (e instanceof Error ? e.message : String(e));
    }
  }

  async function exportSel() {
    if (!chosen.length) return;
    const name = `${app.station.call || 'zululog'}-selecao-${new Date().toISOString().slice(0, 10)}.adi`.replace(/[\\/]/g, '-');
    const p = await app.saveText(t('Exportar ADIF'), name, 'adi', writeAdif(chosen, VERSION));
    if (p) app.notify(t('{0} QSOs exportados para {1}', chosen.length, p));
  }

  async function deleteSel() {
    const sel = [...chosen];
    if (!sel.length) return;
    const copies = only === 'dup';
    if (!(await ask(t('Excluir {0} QSOs do log? Antes é feita uma cópia do banco na pasta de backup, mas no log eles somem.', sel.length), true))) return;
    busy = true;
    try {
      await app.deleteMany(sel, copies ? (log) => stillDups(log, sel, 10 * 60_000) : undefined);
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
  const qsl = (q: Qso) => [q.lotwRcvd === 'Y' ? 'L' : '', q.qslRcvd === 'Y' ? 'Q' : '', q.eqslRcvd === 'Y' ? 'E' : '', qrzlogConfirmed(q) ? 'Z' : ''].join('') || '—';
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
        <tr><th></th><th>{t('Data / UTC')}</th><th>{t('Indicativo')}</th><th>{t('Banda')}</th><th>{t('Modo')}</th><th>MHz</th><th>RST</th><th>{t('Nome')}</th><th>{t('País')}</th><th>Grid</th><th title={t('L = LoTW, Q = cartão, E = eQSL, Z = QRZ.com')}>QSL</th><th></th></tr>
      </thead>
      <tbody>
        {#each shown as q (q.id)}
          <tr class:off={!isOn(q)} ondblclick={() => (app.editing = { ...q })}>
            <td><input type="checkbox" checked={isOn(q)} onchange={(e) => toggle(q, e.currentTarget.checked)} /></td>
            <td class="mono">{fmt(q)}</td>
            <td class="c">{q.call}</td>
            <td>{q.band}</td>
            <td>{q.mode}</td>
            <td class="mono">{fmtMhz(q.freq)}</td>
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
      <select bind:value={field} onchange={() => (value = '')}>{#each FIELDS as [id, l] (id)}<option value={id}>{l}</option>{/each}</select>
    </label>
    <label class="grow"
      >{t('Novo valor (vazio apaga o campo)')}
      {#if field === 'band'}
        <select bind:value>{#each BANDS as b (b.band)}<option>{b.band}</option>{/each}</select>
      {:else if field === 'mode'}
        <select bind:value>{#each MODES as m (m.mode)}<option>{m.mode}</option>{/each}</select>
      {:else if SEND_FIELDS.has(field)}
        <select bind:value>{#each SEND as [id, l] (id)}<option value={id}>{l}</option>{/each}</select>
      {:else}
        <input bind:value />
      {/if}
    </label>
    <button disabled={busy || !chosen.length} onclick={applyField}>{t('Aplicar nos {0}', chosen.length)}</button>
    <button disabled={busy || !chosen.length} onclick={refreshCountry} title={t('Refaz país, continente e zonas pela base de países')}>{t('Recalcular país')}</button>
    <button disabled={busy || !chosen.length} class:primary={fillOpen} onclick={() => (fillOpen = !fillOpen)} title={t('Preenche nome, QTH, grid, estado, condado… que estão vazios, pela ficha do QRZ.com ou HamQTH')}>{t('Completar pela ficha…')}</button>
    <button disabled={!chosen.length} onclick={exportSel}>{t('Exportar ADIF')}</button>
    <button class="danger" disabled={busy || !chosen.length} onclick={deleteSel}>{t('Excluir {0}', chosen.length)}</button>
  </div>

  {#if fillOpen}
    <div class="row fill">
      {#if !lookup.active}
        <span class="hint">{t('Ligue a consulta ao QRZ.com ou HamQTH em Configurações → Consulta (só no programa instalado).')}</span>
      {:else}
        <span class="hint">{t('Preencher quando vazio:')}</span>
        {#each FILL_FIELDS as f (f)}<label class="ck"><input type="checkbox" bind:checked={fillWant[f]} /> {FILL_LABEL[f]}</label>{/each}
        <span class="grow"></span>
        {#if fillRun && fillRun.done < fillRun.total && !fillRun.msg}
          <span class="hint">{t('{0} de {1} indicativos · {2} QSOs completados', fillRun.done, fillRun.total, fillRun.changed)}</span>
          <button class="danger small" onclick={() => fillRun && (fillRun.stop = true)}>{t('Parar')}</button>
        {:else}
          {#if fillRun}<span class="hint">{fillRun.msg} {t('{0} de {1} indicativos · {2} achados · {3} QSOs completados', fillRun.done, fillRun.total, fillRun.calls, fillRun.changed)}</span>{/if}
          <button class="primary" disabled={!chosen.length} onclick={fillFromLookup}>{t('Completar os {0}', chosen.length)}</button>
        {/if}
      {/if}
    </div>
  {/if}
</div>

<style>
  .fill {
    border-top: 1px dashed var(--line);
    padding-top: 8px;
  }
  tr.off td {
    opacity: 0.45;
  }
  .actions {
    border-top: 1px solid var(--line);
    padding-top: 10px;
  }
</style>
