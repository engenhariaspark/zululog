<script lang="ts">
  import { t } from '../lib/i18n';
  import { onMount } from 'svelte';
  import { app, emptyDraft } from '../lib/app.svelte';
  import { BANDS, MODES, bandOf, defaultRst } from '../lib/bands';
  import { isGrid } from '../lib/geo';
  import type { Qso } from '../lib/types';
  import { logModeFromRig, rig } from '../lib/rig.svelte';
  import { lookup } from '../lib/net.svelte';

  /** Campos do QRZ.com/HamQTH que vão para o ADIF (estado, condado, IOTA, e-mail, QSL via). */
  function qrzExtra(call: string): Record<string, string> {
    const d = lookup.data;
    const x: Record<string, string> = {};
    if (!d || d.call !== call) return x;
    if (d.state) x.STATE = d.state.toUpperCase();
    if (d.county) x.CNTY = d.county;
    if (d.iota) x.IOTA = d.iota.toUpperCase();
    if (d.email) x.EMAIL = d.email;
    if (d.qslVia) x.QSL_VIA = d.qslVia;
    return x;
  }

  const d = app.draft;
  let callEl: HTMLInputElement;
  /** Hora em que o indicativo começou a ser digitado (início do QSO). */
  let startedAt: Date | null = null;
  let error = $state('');

  onMount(() => callEl?.focus());

  // Com o rádio ligado, frequência, banda e modo seguem o rádio.
  let lastHz = 0;
  let lastRigMode = '';
  $effect(() => {
    const { connected, freqHz, mode } = rig.live;
    if (!connected || !freqHz) return;
    if (freqHz !== lastHz) {
      lastHz = freqHz;
      const mhz = freqHz / 1e6;
      app.draft.freq = mhz.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
      const b = bandOf(mhz);
      if (b) app.draft.band = b;
    }
    // modo do WSJT-X vale mais que o do rádio (o rádio só diz "DATA")
    const wmode = rig.wsjtx && Date.now() - rig.wsjtxSeen < 30_000 ? rig.wsjtx.mode : '';
    const key = mode + '|' + wmode;
    if (key !== lastRigMode) {
      lastRigMode = key;
      const m = wmode && ['DATA-U', 'DATA-L', 'DATA-FM', ''].includes(mode) ? wmode.toUpperCase() : logModeFromRig(mode, app.draft.mode);
      if (m && m !== app.draft.mode) {
        app.draft.mode = m;
        onMode();
      }
    }
  });

  function onCall(e: Event) {
    const el = e.currentTarget as HTMLInputElement;
    const v = el.value.toUpperCase().replace(/[^A-Z0-9/]/g, '');
    app.draft.call = v;
    if (v && !startedAt) startedAt = new Date();
    if (!v) startedAt = null;
    error = '';
  }

  /** Ao sair do indicativo, traz nome, QTH e grid do último QSO com ele. */
  function fillFromLog() {
    const call = app.draft.call;
    if (!call) return;
    for (let i = app.log.length - 1; i >= 0; i--) {
      const q = app.log[i];
      if (q.call !== call) continue;
      if (!app.draft.name && q.name) app.draft.name = q.name;
      if (!app.draft.qth && q.qth) app.draft.qth = q.qth;
      if (!app.draft.grid && q.grid) app.draft.grid = q.grid;
      break;
    }
  }

  function onFreq() {
    const mhz = Number(app.draft.freq.replace(',', '.'));
    const b = bandOf(mhz);
    if (b) app.draft.band = b;
  }

  function onBand() {
    const mhz = Number(app.draft.freq.replace(',', '.'));
    if (app.draft.freq && bandOf(mhz) !== app.draft.band) app.draft.freq = '';
  }

  let lastMode = d.mode;
  function onMode() {
    const oldRst = defaultRst(lastMode);
    const rst = defaultRst(app.draft.mode);
    if (app.draft.rstSent === oldRst) app.draft.rstSent = rst;
    if (app.draft.rstRcvd === oldRst) app.draft.rstRcvd = rst;
    lastMode = app.draft.mode;
  }

  function isCall(c: string) {
    return /^[A-Z0-9/]{3,}$/.test(c) && /\d/.test(c) && /[A-Z]/.test(c);
  }

  function startIso(): string | null {
    const dr = app.draft;
    if (dr.date || dr.time) {
      const date = dr.date || new Date().toISOString().slice(0, 10);
      const hhmm = dr.time.replace(/\D/g, '').padEnd(4, '0').slice(0, 6).padEnd(6, '0');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
      const iso = `${date}T${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}:${hhmm.slice(4, 6)}Z`;
      return isNaN(Date.parse(iso)) ? null : iso;
    }
    return (startedAt ?? new Date()).toISOString().slice(0, 19) + 'Z';
  }

  async function save() {
    const dr = app.draft;
    if (!isCall(dr.call)) {
      error = t('Indicativo inválido');
      callEl.focus();
      return;
    }
    const start = startIso();
    if (!start) {
      error = t('Data ou hora inválida (use AAAA-MM-DD e HHMM)');
      return;
    }
    if (dr.grid && !isGrid(dr.grid)) {
      error = t('Grid inválido (ex.: GI85 ou GI85ma)');
      return;
    }
    const freq = dr.freq ? Number(dr.freq.replace(',', '.')) : undefined;
    const q: Qso = {
      call: dr.call,
      start,
      end: new Date().toISOString().slice(0, 19) + 'Z',
      band: dr.band,
      mode: dr.mode,
      freq: freq && isFinite(freq) ? freq : undefined,
      rstSent: dr.rstSent || undefined,
      rstRcvd: dr.rstRcvd || undefined,
      name: dr.name.trim() || undefined,
      qth: dr.qth.trim() || undefined,
      grid: dr.grid.trim() || undefined,
      comment: dr.comment.trim() || undefined,
      stationCall: app.station.call || undefined,
      myGrid: app.station.grid || undefined,
      txPwr: Number(dr.txPwr) || app.station.txPwr || undefined,
      extra: qrzExtra(dr.call),
    };
    if (q.end! < q.start) q.end = undefined;
    await app.addQso(q);
    clear();
  }

  function clear() {
    Object.assign(app.draft, emptyDraft(app.draft));
    app.draft.rstSent = defaultRst(app.draft.mode);
    app.draft.rstRcvd = defaultRst(app.draft.mode);
    startedAt = null;
    error = '';
    callEl.focus();
  }

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) {
      e.preventDefault();
      if (e.target === callEl) fillFromLog();
      save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      clear();
    }
  }
</script>

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<section class="panel entry" onkeydown={onKey} role="form" aria-label={t('Novo QSO')}>
  <div class="panel-title">
    {t('Novo QSO')}
    <span class="hint">{t('Enter grava · Esc limpa')}</span>
  </div>

  <div class="body">
    <label class="call">
      {t('Indicativo')}
      <input
        bind:this={callEl}
        class="mono"
        value={app.draft.call}
        oninput={onCall}
        onblur={fillFromLog}
        spellcheck="false"
        autocomplete="off"
        placeholder={t('PY…')}
      />
    </label>

    <div class="row r3">
      <label>
        {t('Frequência (MHz)')}
        <input class="mono" bind:value={app.draft.freq} onchange={onFreq} placeholder="14.074" inputmode="decimal" />
      </label>
      <label>
        {t('Banda')}
        <select bind:value={app.draft.band} onchange={onBand}>
          {#each BANDS as b (b.band)}<option value={b.band}>{b.band}</option>{/each}
        </select>
      </label>
      <label>
        {t('Modo')}
        <select bind:value={app.draft.mode} onchange={onMode}>
          {#each MODES as m (m.mode)}<option value={m.mode}>{m.mode}</option>{/each}
        </select>
      </label>
    </div>

    <div class="row r2">
      <label>
        {t('RST enviado')}
        <input class="mono" bind:value={app.draft.rstSent} />
      </label>
      <label>
        {t('RST recebido')}
        <input class="mono" bind:value={app.draft.rstRcvd} />
      </label>
    </div>

    <div class="row r2">
      <label>
        {t('Nome')}
        <input bind:value={app.draft.name} />
      </label>
      <label>
        QTH
        <input bind:value={app.draft.qth} />
      </label>
    </div>

    <div class="row r3">
      <label>
        {t('Grid')}
        <input class="mono" bind:value={app.draft.grid} placeholder={t('GI85')} maxlength="8" />
      </label>
      <label>
        {t('Data UTC')}
        <input class="mono" bind:value={app.draft.date} placeholder={t('agora')} />
      </label>
      <label>
        {t('Hora UTC')}
        <input class="mono" bind:value={app.draft.time} placeholder={t('agora')} />
      </label>
    </div>

    <label>
      {t('Comentário')}
      <input bind:value={app.draft.comment} />
    </label>

    {#if error}<div class="error">{error}</div>{/if}

    <div class="actions">
      <button class="ghost" onclick={clear}>{t('Limpar')}</button>
      <button class="primary" onclick={save}>{t('Gravar QSO')}</button>
    </div>
  </div>
</section>

<style>
  .entry {
    display: flex;
    flex-direction: column;
    overflow: auto;
  }
  .hint {
    margin-left: auto;
    font-weight: 400;
    text-transform: none;
    letter-spacing: 0;
    color: var(--dim);
  }
  .body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 14px;
  }
  .call input {
    font-size: 24px;
    font-weight: 700;
    letter-spacing: 0.05em;
    padding: 5px 12px;
    text-transform: uppercase;
  }
  .row {
    display: grid;
    gap: 8px;
  }
  .r2 {
    grid-template-columns: 1fr 1fr;
  }
  .r3 {
    grid-template-columns: 1.2fr 1fr 1fr;
  }
  .error {
    color: #fecaca;
    background: #7f1d1d55;
    border: 1px solid #7f1d1d;
    border-radius: 7px;
    padding: 6px 10px;
    font-size: 13px;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 2px;
  }
</style>
