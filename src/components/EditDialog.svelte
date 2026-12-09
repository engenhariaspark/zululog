<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { BANDS, MODES, bandOf } from '../lib/bands';
  import { isGrid } from '../lib/geo';
  import type { Qso } from '../lib/types';
  import Modal from './Modal.svelte';
  import { diffQso, FIELD_LABEL } from '../lib/qsodiff';
  import type { HistItem } from '../lib/store';

  let { qso }: { qso: Qso } = $props();

  // cópia editável, com data e hora separadas
  // svelte-ignore state_referenced_locally
  let q = $state({
    ...qso,
    date: qso.start.slice(0, 10),
    time: qso.start.slice(11, 19),
    freqText: qso.freq?.toString() ?? '',
  });
  let confirmDelete = $state(false);
  let hist = $state<HistItem[]>([]);
  let showHist = $state(false);
  $effect(() => {
    if (qso.id !== undefined) app.qsoHistory(qso.id).then((h) => (hist = h)).catch(() => undefined);
  });

  /** Põe uma versão antiga no formulário; só grava quando clicar em Salvar. */
  function useVersion(old: Qso) {
    q = { ...old, id: qso.id, date: old.start.slice(0, 10), time: old.start.slice(11, 19), freqText: old.freq?.toString() ?? '' };
    showHist = false;
  }
  const fmtIso = (s: string) => new Date(s).toLocaleString(LOCALE, { dateStyle: 'short', timeStyle: 'short' });
  let error = $state('');

  const yn = (v?: string) => v === 'Y';
  const close = () => (app.editing = null);

  async function save() {
    const start = `${q.date}T${q.time.length === 5 ? q.time + ':00' : q.time}Z`;
    if (isNaN(Date.parse(start))) {
      error = t('Data ou hora inválida.');
      return;
    }
    if (q.grid && !isGrid(q.grid)) {
      error = t('Grid inválido.');
      return;
    }
    const freq = q.freqText ? Number(q.freqText.replace(',', '.')) : undefined;
    const { date: _d, time: _t, freqText: _f, ...rest } = q;
    const out: Qso = {
      ...rest,
      call: q.call.trim().toUpperCase(),
      start,
      freq: freq && isFinite(freq) ? freq : undefined,
      band: freq && bandOf(freq) ? bandOf(freq)! : q.band,
    };
    await app.updateQso($state.snapshot(out) as Qso);
    close();
  }

  async function del() {
    if (!confirmDelete) {
      confirmDelete = true;
      return;
    }
    await app.deleteQso(qso);
    close();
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
    <label>{t('Frequência (MHz)')} <input class="mono" bind:value={q.freqText} /></label>
    <label
      >{t('Banda')}
      <select bind:value={q.band}>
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
    <label>{t('Potência')} <input class="mono" type="number" bind:value={q.txPwr} /></label>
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

  <p class="info">{q.country ?? t('País não definido')}{q.dxcc ? t(' · DXCC {0}', q.dxcc) : ''}{q.cqz ? t(' · CQ {0}', q.cqz) : ''}{q.ituz ? t(' · ITU {0}', q.ituz) : ''}</p>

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
    color: #fecaca;
    background: #7f1d1d55;
    border: 1px solid #7f1d1d;
    border-radius: 7px;
    padding: 6px 10px;
  }
  .sp {
    flex: 1;
  }
</style>
