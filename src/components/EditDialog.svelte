<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { BANDS, MODES, bandOf } from '../lib/bands';
  import { endIso, mhzText, parseUtc, typedMhz } from '../lib/qsoentry';
  import { withMode } from '../lib/bulkedit';
  import { isGrid } from '../lib/geo';
  import type { Qso } from '../lib/types';
  import Modal from './Modal.svelte';
  import { clearStatus, diffQso, keepStatus, sameContact, FIELD_LABEL, hasStatus } from '../lib/qsodiff';
  import type { HistItem } from '../lib/store';

  let { qso }: { qso: Qso } = $props();

  // cópia editável, com data e hora separadas
  // svelte-ignore state_referenced_locally
  let q = $state(form(qso));
  /** Versão que está no formulário (a atual ou uma antiga do histórico). */
  // svelte-ignore state_referenced_locally
  let from = $state.raw(qso);
  function form(x: Qso) {
    return {
      ...x,
      date: x.start.slice(0, 10),
      time: x.start.slice(11, 19),
      endDate: x.end?.slice(0, 10) ?? '',
      endTime: x.end?.slice(11, 19) ?? '',
      freqText: x.freq?.toString() ?? '',
    };
  }
  let confirmDelete = $state(false);
  let hist = $state<HistItem[]>([]);
  let showHist = $state(false);
  $effect(() => {
    if (qso.id !== undefined) app.qsoHistory(qso.id).then((h) => (hist = h)).catch(() => undefined);
  });

  /** A versão escolhida é de outro contato: as confirmações de agora não foram junto. */
  let otherContact = $state(false);

  /** Põe uma versão antiga no formulário; só grava quando clicar em Salvar. */
  function useVersion(h: Qso) {
    const same = sameContact(h, qso);
    const old = same ? keepStatus(h, qso) : h;
    otherContact = !same && hasStatus(qso);
    from = old;
    marks = '';
    q = form({ ...old, id: qso.id });
    showHist = false;
  }
  const fmtIso = (s: string) => new Date(s).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' });
  let error = $state('');

  const yn = (v?: string) => v === 'Y';
  const close = () => (app.editing = null);

  // trocou o indicativo: país e zonas são do novo, e as confirmações eram do antigo
  const typedCall = $derived(q.call.trim().toUpperCase());
  const callChanged = $derived(typedCall !== from.call);
  const place = $derived.by(() => {
    if (!callChanged) return { country: q.country, dxcc: q.dxcc, cont: q.cont, cqz: q.cqz, ituz: q.ituz };
    const i = typedCall.length >= 2 ? app.lookup(typedCall) : undefined;
    return { country: i?.name, dxcc: i?.dxcc, cont: i?.cont, cqz: i?.cqz, ituz: i?.ituz };
  });
  let wipe = $state(true);

  /** Mudou data, hora, banda ou modo: pode ser correção de digitação ou outro contato; só o operador sabe. */
  const moved = $derived.by(() => {
    const s = q.date && q.time.trim() ? parseUtc(q.date, q.time) : null;
    return (!!s && Date.parse(s) !== Date.parse(from.start)) || q.band !== from.band || q.mode !== from.mode;
  });
  const askMarks = $derived(moved && !callChanged && hasStatus(from) && hasStatus(q));
  let marks = $state<'' | 'keep' | 'wipe'>('');

  function onFreq() {
    q.freqText = mhzText(q.freqText, q.band);
    const b = bandOf(typedMhz(q.freqText, q.band) ?? undefined);
    if (b) q.band = b;
  }
  /** Escolheu outra banda: a frequência da banda antiga sai (senão ela mandaria na banda). */
  function onBand() {
    const b = bandOf(typedMhz(q.freqText, q.band) ?? undefined);
    if (b && b !== q.band) q.freqText = '';
  }

  let saving = false;
  async function save() {
    if (saving) return;
    if (!q.call.trim()) {
      error = t('Informe o indicativo.');
      return;
    }
    const start = q.date && q.time.trim() ? parseUtc(q.date, q.time) : null;
    if (!start) {
      error = t('Data ou hora inválida.');
      return;
    }
    let end: string | null | undefined;
    const endSame = q.endDate === (from.end?.slice(0, 10) ?? '') && q.endTime === (from.end?.slice(11, 19) ?? '');
    if (endSame && from.end) {
      // só o início mudou: a duração continua a mesma
      const ms = Date.parse(from.end) - Date.parse(from.start);
      end = start === from.start || !(ms >= 0) ? from.end : new Date(Date.parse(start) + ms).toISOString().slice(0, 19) + 'Z';
    } else if (q.endTime.trim()) end = endIso(start, q.endDate, q.endTime, true);
    else if (q.endDate) end = null;
    if (end === null || (end && end < start)) {
      error = t('O fim do QSO é inválido ou antes do início (apague o fim se não souber).');
      return;
    }
    if (q.grid && !isGrid(q.grid)) {
      error = t('Grid inválido.');
      return;
    }
    const freq = typedMhz(q.freqText, q.band);
    if (freq === null) {
      error = t('Frequência inválida (em MHz, ex.: 14.074).');
      return;
    }
    const pwr = q.txPwr as number | null | undefined; // o campo numérico vazio vira null
    if (pwr !== undefined && pwr !== null && !(pwr >= 0)) {
      error = t('Potência inválida.');
      return;
    }
    if (askMarks && !marks) {
      error = t('Escolha o que fazer com as confirmações e os envios deste QSO.');
      return;
    }
    const { date: _d, time: _t, endDate: _ed, endTime: _et, freqText: _f, ...rest } = q;
    let out: Qso = {
      ...rest,
      ...place,
      call: typedCall,
      start,
      end,
      freq,
      txPwr: pwr ?? undefined, // 0 W é 0 W, não vazio (0.42.2)
      submode: withMode({ ...from }, q.mode).submode,
    };
    if (callChanged ? wipe : askMarks && marks === 'wipe') out = clearStatus(out);
    saving = true;
    try {
      await app.updateQso($state.snapshot(out) as Qso, $state.snapshot(qso) as Qso);
      close();
    } catch (e) {
      error = t('Não consegui gravar: {0}', e instanceof Error ? e.message : String(e));
    } finally {
      saving = false;
    }
  }

  async function del() {
    if (!confirmDelete) {
      confirmDelete = true;
      return;
    }
    try {
      await app.deleteQso(qso);
      close();
    } catch (e) {
      error = t('Não consegui excluir: {0}', e instanceof Error ? e.message : String(e));
    }
  }

  function toggle(field: 'lotwRcvd' | 'qslRcvd' | 'eqslRcvd' | 'qslSent', on: boolean) {
    q[field] = on ? 'Y' : 'N';
  }
</script>

<Modal title={t('Editar QSO')} onclose={close}>
  <div class="grid g3">
    <label>{t('Indicativo')} <input class="mono" bind:value={q.call} /></label>
    <label>{t('Data UTC')} <input class="mono" type="date" bind:value={q.date} /></label>
    <label>{t('Hora UTC')} <input class="mono" bind:value={q.time} /></label>
  </div>
  <div class="grid g3">
    <span></span>
    <label>{t('Data do fim')} <input class="mono" type="date" bind:value={q.endDate} /></label>
    <label>{t('Hora do fim')} <input class="mono" bind:value={q.endTime} placeholder={t('vazio = não sei')} /></label>
  </div>
  <div class="grid g3">
    <label>{t('Frequência (MHz)')} <input class="mono" bind:value={q.freqText} onchange={onFreq} /></label>
    <label
      >{t('Banda')}
      <select bind:value={q.band} onchange={onBand}>
        {#if q.band && !BANDS.some((b) => b.band === q.band)}<option value={q.band}>{q.band}</option>{/if}
        {#each BANDS as b (b.band)}<option value={b.band}>{b.band}</option>{/each}
      </select>
    </label>
    <label
      >{t('Modo')}
      <select bind:value={q.mode}>
        {#if !MODES.some((m) => m.mode === q.mode)}<option value={q.mode}>{q.mode}</option>{/if}
        {#each MODES as m (m.mode)}<option value={m.mode}>{m.mode}</option>{/each}
      </select>
    </label>
  </div>
  <div class="grid g4">
    <label>{t('RST env')} <input class="mono" bind:value={q.rstSent} /></label>
    <label>{t('RST rec')} <input class="mono" bind:value={q.rstRcvd} /></label>
    <label>{t('Grid')} <input class="mono" bind:value={q.grid} /></label>
    <label>{t('Potência')} <input class="mono" type="number" min="0" step="any" bind:value={q.txPwr} /></label>
  </div>
  <div class="grid g2">
    <label>{t('Nome')} <input bind:value={q.name} /></label>
    <label>QTH <input bind:value={q.qth} /></label>
  </div>
  <label>{t('Comentário')} <input bind:value={q.comment} /></label>

  <div class="checks">
    <span class="t">{t('Confirmações')}</span>
    <label class="ck"><input type="checkbox" checked={yn(q.lotwRcvd)} onchange={(e) => toggle('lotwRcvd', e.currentTarget.checked)} /> {t('LoTW recebido')}</label>
    <label class="ck"><input type="checkbox" checked={yn(q.qslRcvd)} onchange={(e) => toggle('qslRcvd', e.currentTarget.checked)} /> {t('QSL recebido')}</label>
    <label class="ck"><input type="checkbox" checked={yn(q.qslSent)} onchange={(e) => toggle('qslSent', e.currentTarget.checked)} /> {t('QSL enviado')}</label>
    <label class="ck"><input type="checkbox" checked={yn(q.eqslRcvd)} onchange={(e) => toggle('eqslRcvd', e.currentTarget.checked)} /> {t('eQSL recebido')}</label>
  </div>

  <p class="info">{place.country ?? t('País não definido')}{place.dxcc ? t(' · DXCC {0}', place.dxcc) : ''}{place.cqz ? t(' · CQ {0}', place.cqz) : ''}{place.ituz ? t(' · ITU {0}', place.ituz) : ''}</p>
  {#if callChanged && hasStatus(q)}
    <label class="ck"><input type="checkbox" bind:checked={wipe} /> {t('Tirar as confirmações e os envios: eram do {0}', from.call)}</label>
  {/if}

  {#if askMarks}
    <div class="marks">
      <p class="info">⚠ {t('Este QSO já foi enviado ou confirmado com a data, a hora, a banda ou o modo de antes. O que fazer com essas marcas?')}</p>
      <label class="ck"><input type="radio" value="keep" bind:group={marks} /> {t('Manter: só corrigi um erro de digitação')}</label>
      <label class="ck"><input type="radio" value="wipe" bind:group={marks} /> {t('Tirar: a confirmação era de outro contato, ou quero enviar de novo')}</label>
    </div>
  {/if}

  {#if otherContact}
    <p class="info">⚠ {t('Esta versão tem indicativo, data, banda ou modo diferentes: as confirmações e os envios de agora não vieram junto. Confira as marcas acima antes de salvar.')}</p>
  {/if}

  {#if hist.length}
    <div class="hist">
      <button class="ghost small" onclick={() => (showHist = !showHist)}>{showHist ? t('Esconder histórico') : t('Histórico ({0} alterações)', hist.length)}</button>
      {#if showHist}
        <ul>
          {#each hist as h, i (i)}
            {@const newer = i === 0 ? qso : hist[i - 1].qso}
            <li>
              <span class="when">{fmtIso(h.changedAt)}</span>
              <span class="what">
                {#each diffQso(h.qso, newer) as c (c.field)}<span class="mono"><b>{FIELD_LABEL[c.field] ? t(FIELD_LABEL[c.field]) : c.field}</b> {c.before} → {c.after}</span>{/each}
              </span>
              <button class="ghost small" onclick={() => useVersion(h.qso)} title={t('Põe como estava antes desta alteração; grava ao Salvar')}>{t('Voltar a esta')}</button>
            </li>
          {/each}
        </ul>
      {/if}
    </div>
  {/if}

  {#if error}<div class="error">{error}</div>{/if}

  {#snippet footer()}
    <button class="danger" onclick={del}>{confirmDelete ? t('Clique de novo para excluir') : t('Excluir')}</button>
    <span class="sp"></span>
    <button class="ghost" onclick={close}>{t('Cancelar')}</button>
    <button class="primary" onclick={save}>{t('Salvar')}</button>
  {/snippet}
</Modal>

<style>
  .marks {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .hist ul {
    list-style: none;
    margin: 6px 0 0;
    padding: 0;
    max-height: 180px;
    overflow: auto;
    font-size: 12px;
  }
  .hist li {
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 4px 0;
    border-bottom: 1px solid var(--line);
  }
  .when {
    color: var(--muted);
    flex: none;
    width: 110px;
  }
  .what {
    flex: 1;
    display: flex;
    flex-wrap: wrap;
    gap: 2px 12px;
    word-break: break-all;
  }
  .grid {
    display: grid;
    gap: 10px;
  }
  .g2 {
    grid-template-columns: 1fr 1fr;
  }
  .g3 {
    grid-template-columns: 1.3fr 1fr 1fr;
  }
  .g4 {
    grid-template-columns: repeat(4, 1fr);
  }
  .checks {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 16px;
    align-items: center;
  }
  .t {
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    width: 100%;
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
  }
  .ck input {
    width: auto;
  }
  .info {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
  }
  .error {
    color: var(--t-bad, #fecaca);
    background: #7f1d1d55;
    border: 1px solid #7f1d1d;
    border-radius: 7px;
    padding: 6px 10px;
  }
  .sp {
    flex: 1;
  }
</style>
