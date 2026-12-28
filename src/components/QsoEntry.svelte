<script lang="ts">
  import { t } from '../lib/i18n';
  import { onMount, untrack } from 'svelte';
  import { app, type LockField } from '../lib/app.svelte';
  import { bandConflict, endIso, entryExtra, mhzText, MAX_PARKED, otherCall, parseUtc, typedMhz, typedPower, type Parked } from '../lib/qsoentry';
  import { completeFromLookup } from '../lib/bulkfill';
  import { clubs } from '../lib/clubs.svelte';
  import { PROP_MODES, SATS, SAT_MODES, satExtra } from '../lib/sat';
  import { BANDS, MODES, bandOf, defaultRst } from '../lib/bands';
  import { isGrid } from '../lib/geo';
  import type { Qso } from '../lib/types';
  import { logModeFromRig, rig } from '../lib/rig.svelte';
  import { cluster, lookup } from '../lib/net.svelte';
  import { similarCalls } from '../lib/similar';
  import { stationExtra } from '../lib/station';
  import { prefs } from '../lib/prefs.svelte';
  import { qsyTooFar, shown } from '../lib/prefs';
  import { refsExtra, typedRefs } from '../lib/spotrefs';

  /** Campos do QRZ.com/HamQTH que vão para o ADIF (estado, condado dos EUA, IOTA, e-mail, QSL via). */
  function qrzExtra(call: string): Record<string, string> {
    const d = lookup.data;
    if (!d || d.call !== call) return {};
    const q: Qso = { call, start: '', band: '', mode: '', dxcc: app.lookup(call)?.dxcc, extra: {} };
    const x = completeFromLookup(q, d, ['state', 'county', 'qslVia', 'iota']).qso.extra;
    return d.email ? { ...x, EMAIL: d.email } : x;
  }

  let { variant = 'moderna' }: { variant?: 'moderna' | 'classica' } = $props();
  const d = app.draft;
  const info = $derived(app.draft.call.length >= 2 ? app.lookup(app.draft.call) : undefined);
  /** Já trabalhou esse indicativo nesta banda e modo hoje? (aviso de duplicado) */
  const dupe = $derived.by(() => {
    const c = app.draft.call;
    if (c.length < 3) return false;
    const day = new Date().toISOString().slice(0, 10);
    return app.log.some((q) => q.call === c && q.band === app.draft.band && q.mode === app.draft.mode && q.start.startsWith(day));
  });
  const bandList = $derived(shown(BANDS, (b) => b.band, prefs.cfg.bands, app.draft.band));
  const modeList = $derived(shown(MODES, (m) => m.mode, prefs.cfg.modes, app.draft.mode));
  let callEl = $state<HTMLInputElement>();
  /** Hora em que o indicativo começou a ser digitado (início do QSO). */
  let startedAt: Date | null = null;
  /** Indicativo que a hora de início acompanha: trocado por fora (spot, FLDigi, WSJT-X), a hora era de outra estação (0.42.2). */
  let timed = '';
  let error = $state('');

  const REF_TIP = t('IOTA, POTA, SOTA ou WWFF da estação, separadas por vírgula. Vem sozinha do comentário do spot clicado: confira com o operador.');

  onMount(() => callEl?.focus());

  // macro {LOG} do CW: grava o QSO quando o manipulador termina de mandar
  let lastSave = app.saveSignal;
  $effect(() => {
    const n = app.saveSignal;
    if (n === lastSave) return;
    lastSave = n;
    if (app.draft.call) void save();
  });

  // Com o rádio ligado, frequência, banda e modo seguem o rádio.
  let lastHz = '';
  /** RX Freq segue o rádio em split (a não ser que esteja travada). */
  function rxFromRig() {
    const { connected, freqHz, txHz } = rig.live;
    if (app.locks.rxFreq || !connected || !freqHz) return;
    const split = !!txHz && txHz !== freqHz;
    app.draft.rxFreq = split ? mhzTxt(freqHz) : '';
    app.draft.rxBand = split ? (bandOf(freqHz / 1e6) ?? '') : '';
  }
  const mhzTxt = (hz: number) => (hz / 1e6).toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
  let lastRigMode = '';
  $effect(() => {
    const { connected, freqHz, mode, txHz } = rig.live;
    if (!connected || !freqHz) return;
    // Em split o ADIF quer FREQ = transmissão e FREQ_RX = recepção.
    const split = !!txHz && txHz !== freqHz;
    const tx = split ? txHz! : freqHz;
    const fkey = tx + "|" + (split ? freqHz : 0);
    if (fkey !== lastHz) {
      lastHz = fkey;
      untrack(() => qsyCheck(tx));
      const mhz = tx / 1e6;
      if (!app.locks.freq) app.draft.freq = mhzTxt(tx);
      const b = bandOf(mhz);
      if (b && !app.locks.band) app.draft.band = b;
      rxFromRig();
    }
    // modo do WSJT-X vale mais que o do rádio (o rádio só diz "DATA")
    const wmode = rig.wsjtx && Date.now() - rig.wsjtxSeen < 30_000 ? rig.wsjtx.mode : '';
    const key = mode + '|' + wmode;
    if (key !== lastRigMode) {
      lastRigMode = key;
      const m = wmode && ['DATA-U', 'DATA-L', 'DATA-FM', ''].includes(mode) ? wmode.toUpperCase() : logModeFromRig(mode, app.draft.mode);
      if (m && m !== app.draft.mode && !app.locks.mode) {
        app.setMode(m);
      }
    }
  });

  // Limpar o QSO ao girar o VFO: o indicativo digitado e não gravado era da frequência de antes.
  /** Frequência do rádio quando o indicativo atual entrou, e quando ele mudou. */
  let callHz = 0;
  let callAt = 0;
  let callSeen = '';
  $effect(() => {
    const c = app.draft.call;
    if (c === callSeen) return;
    callSeen = c;
    callAt = Date.now();
    callHz = untrack(() => rigTxHz());
    if (c !== timed) startedAt = null;
    timed = c;
  });
  function rigTxHz(): number {
    const { connected, freqHz, txHz } = rig.live;
    if (!connected || !freqHz) return 0;
    return txHz && txHz !== freqHz ? txHz : freqHz;
  }
  function qsyCheck(tx: number) {
    if (!app.draft.call) return;
    // o indicativo acabou de chegar (spot clicado, WSJT-X): o rádio ainda está indo para a frequência dele
    // no WSJT-X quem escolhe banda e indicativo é ele
    if (rig.followsWsjtx || !callHz || Date.now() - callAt < 3000) {
      callHz = tx;
      return;
    }
    if (!prefs.cfg.clearOnQsy || !qsyTooFar(callHz, tx, prefs.cfg.qsyKHz)) return;
    app.clearDraft();
    app.draftCleared++;
    error = '';
  }

  // o QSO digitado foi limpo por fora (WSJT-X gravou): em split a RX Freq volta, e a hora começa de novo
  let lastCleared = app.draftCleared;
  $effect(() => {
    const n = app.draftCleared;
    if (n === lastCleared) return;
    lastCleared = n;
    startedAt = null;
    untrack(rxFromRig);
  });

  function onCall(e: Event) {
    typing = true;
    const el = e.currentTarget as HTMLInputElement;
    const v = el.value.toUpperCase().replace(/[^A-Z0-9/]/g, '');
    const before = app.draft.call;
    app.setCall(v);
    app.byHand = v;
    timed = v;
    if (v && (!startedAt || otherCall(before, v))) startedAt = new Date();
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
      app.fillAuto(call, { name: q.name, qth: q.qth, grid: q.grid });
      break;
    }
  }

  /** Cópia ruim: os do log e os do cluster parecidos com o digitado, enquanto o cursor está no indicativo (0.40.0). */
  let typing = $state(false);
  const worked = $derived.by(() => {
    const m = new Map<string, number>();
    for (const q of app.log) m.set(q.call, (m.get(q.call) ?? 0) + 1);
    return m;
  });
  const alike = $derived.by(() => {
    if (!typing || app.draft.call.length < 3) return [];
    const m = new Map(worked);
    for (const s of cluster.spots) if (!m.has(s.call)) m.set(s.call, 0);
    return similarCalls(app.draft.call, m);
  });
  function leaveCall() {
    typing = false;
    fillFromLog();
  }
  function pickAlike(c: string) {
    app.setCall(c);
    app.byHand = c;
    timed = c;
    startedAt ??= new Date();
    fillFromLog();
    typing = false;
  }

  function onFreq() {
    app.draft.freq = mhzText(app.draft.freq, app.draft.band);
    const b = bandOf(typedMhz(app.draft.freq, app.draft.band) ?? undefined);
    if (b) app.draft.band = b;
  }

  function onRxFreq() {
    app.draft.rxFreq = mhzText(app.draft.rxFreq, app.draft.rxBand);
    app.draft.rxBand = bandOf(typedMhz(app.draft.rxFreq, app.draft.rxBand) ?? undefined) ?? '';
  }

  function onBand() {
    if (app.draft.freq && bandOf(typedMhz(app.draft.freq, app.draft.band) ?? undefined) !== app.draft.band) app.draft.freq = '';
  }

  const onMode = () => app.modeChanged();

  function isCall(c: string) {
    return /^[A-Z0-9/]{3,}$/.test(c) && /\d/.test(c) && /[A-Z]/.test(c);
  }

  function startIso(): string | null {
    const dr = app.draft;
    if (dr.date || dr.time) return parseUtc(dr.date, dr.time);
    return (startedAt ?? new Date()).toISOString().slice(0, 19) + 'Z';
  }

  let saving = 0;
  async function save() {
    const dr = app.draft;
    // Enter apertado duas vezes: o primeiro já levou o QSO
    if (saving && !dr.call) return;
    const st = app.draftStation ?? app.station;
    if (!isCall(dr.call)) {
      error = t('Indicativo inválido');
      callEl?.focus();
      return;
    }
    const start = startIso();
    if (!start) {
      error = t('Data ou hora inválida (use AAAA-MM-DD e HHMM)');
      return;
    }
    const end = endIso(start, dr.endDate, dr.endTime, !!(dr.date || dr.time));
    if (end === null) {
      error = t('Fim do QSO inválido ou antes do início (use AAAA-MM-DD e HHMM)');
      return;
    }
    if (dr.grid && !isGrid(dr.grid)) {
      error = t('Grid inválido (ex.: GI85 ou GI85ma)');
      return;
    }
    const freq = typedMhz(dr.freq, dr.band);
    if (freq === null || typedMhz(dr.rxFreq, dr.rxBand) === null) {
      error = t('Frequência inválida (em MHz, ex.: 14.074).');
      return;
    }
    // a frequência diz outra banda (banda travada e o rádio em outra): gravar assim mandaria a banda errada ao LoTW (0.34.3)
    const other = bandConflict(freq, dr.band);
    if (other) {
      error = t('A frequência {0} MHz é da banda {1}, não {2}. Corrija a banda ou a frequência.', String(freq), other, dr.band);
      return;
    }
    // "100 W", "0,5", "1,5 kW": como no resto do programa (0.34.3)
    const pwr = typedPower(dr.txPwr);
    if (pwr === null) {
      error = t('Potência inválida.');
      return;
    }
    const sat = satExtra(dr.propMode, dr.satName, dr.satMode);
    if (sat.PROP_MODE === 'SAT' && !sat.SAT_NAME) {
      error = t('Falta o nome do satélite (o LoTW recusa QSO por satélite sem ele).');
      return;
    }
    const badRef = typedRefs(dr.refs).bad;
    if (badRef.length) {
      error = t('Não reconheci a referência {0}. Exemplos: SA-045, US-0001, PY1/RJ-001, PYFF-0001.', badRef[0]);
      return;
    }
    const q: Qso = {
      call: dr.call,
      start,
      end,
      band: dr.band,
      mode: dr.mode,
      freq,
      rstSent: dr.rstSent || undefined,
      rstRcvd: dr.rstRcvd || undefined,
      name: dr.name.trim() || undefined,
      qth: dr.qth.trim() || undefined,
      grid: dr.grid.trim() || undefined,
      comment: dr.comment.trim() || undefined,
      stationCall: st.call || undefined,
      myGrid: st.grid || undefined,
      txPwr: pwr ?? (st.txPwr || undefined), // 0 digitado é 0, não a potência padrão (0.34.3)
      extra: { ...stationExtra(st), ...qrzExtra(dr.call), ...entryExtra(dr.note, dr.rxFreq, dr.rxBand), ...sat, ...clubs.extraFor(dr.call), ...refsExtra(dr.refs) },
    };
    saving++;
    const at = startedAt;
    const r = await app.saveDraft(q, at?.toISOString() ?? '', fresh);
    saving--;
    if (!r) return;
    const why = r.error instanceof Error ? r.error.message : String(r.error);
    if (r.back === 'entrada') {
      // o que foi digitado volta para a tela
      timed = q.call;
      startedAt = at;
      error = t('Não consegui gravar: {0}', why);
    } else error = t('Não gravei o QSO com {0}, e ele foi para a espera: {1}', q.call, why);
  }

  function clear() {
    app.clearDraft();
    fresh();
  }
  /** Depois de limpar: RX Freq do rádio, RST padrão e o foco no indicativo. */
  function fresh() {
    rxFromRig();
    app.draft.rstSent = defaultRst(app.draft.mode);
    app.draft.rstRcvd = defaultRst(app.draft.mode);
    startedAt = null;
    error = '';
    callEl?.focus();
  }

  /** Põe o QSO na espera (atender outra estação) e deixa a entrada limpa. */
  function park() {
    if (!app.draft.call) return;
    if (!app.park(startedAt?.toISOString() ?? '')) {
      error = t('Já há {0} QSOs na espera: grave ou apague um deles.', MAX_PARKED);
      return;
    }
    fresh();
  }
  function unpark(p: Parked) {
    const at = app.unpark(p, startedAt?.toISOString() ?? '');
    if (at === undefined) return;
    timed = app.draft.call;
    startedAt = at ? new Date(at) : null;
    error = '';
    callEl?.focus();
  }

  function onKey(e: KeyboardEvent) {
    // Alt+G: guarda o QSO na espera; com a entrada vazia, traz o último de volta
    if (e.altKey && !e.ctrlKey && !e.metaKey && e.key.toLowerCase() === 'g') {
      e.preventDefault();
      if (app.draft.call) park();
      else if (app.parked.length) unpark(app.parked[app.parked.length - 1]);
      return;
    }
    // Enter com o foco num botão é o clique dele (Limpar, cadeado…), não "gravar"
    if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement) && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (e.target === callEl) fillFromLog();
      // o Enter não dispara o "change": sem isto, a frequência recém-digitada ia com a banda antiga
      else if (e.target instanceof HTMLInputElement) e.target.dispatchEvent(new Event('change', { bubbles: true }));
      save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      clear();
    }
  }
</script>

{#snippet lk(f: LockField)}
  <button
    type="button"
    class="lock"
    class:on={app.locks[f]}
    tabindex="-1"
    onclick={() => app.toggleLock(f)}
    title={app.locks[f] ? t('Travado: fica para o próximo QSO e o rádio não muda (clique para soltar)') : t('Travar este campo')}
    aria-pressed={!!app.locks[f]}
  >{app.locks[f] ? '🔒' : '🔓'}</button>
{/snippet}

{#snippet waiting()}
  {#if app.draftElsewhere}
    <div class="error">{t('Este QSO é da estação {0} ({1}) e será gravado com ela, não com a do perfil ativo.', app.draftStation?.call || '—', app.draftStation?.grid || '—')}
      <button type="button" class="ghost small" onclick={() => (app.draftStation = null)}>{t('Usar o perfil ativo')}</button></div>
  {/if}
  {#if app.parked.length}
    <div class="parked" role="group" aria-label={t('QSOs na espera')}>
      <span class="k">{t('Na espera')}</span>
      {#each app.parked as p (p.id)}
        <span class="pk">
          <button type="button" class="go" onclick={() => unpark(p)} title={t('Voltar para este QSO (o que está sendo digitado vai para a espera)')}
            ><b class="mono">{p.draft.call}</b> {p.draft.band} {p.draft.mode}{p.startedAt ? ` ${p.startedAt.slice(11, 16)}Z` : ''}{app.isElsewhere(p.station) ? ` · ${p.station?.call ?? ''} ${p.station?.grid ?? ''}` : ''}</button
          ><button type="button" class="rm" onclick={() => app.dropParked(p)} title={t('Apagar da espera')} aria-label={t('Apagar {0} da espera', p.draft.call)}>✕</button>
        </span>
      {/each}
    </div>
  {/if}
{/snippet}

{#snippet similar()}
  {#if alike.length}
    <div class="alike" role="group" aria-label={t('Indicativos parecidos')}>
      {#each alike as c (c)}
        <!-- mousedown sem tirar o foco: o clique chega antes de a lista sumir -->
        <button type="button" class="mono" tabindex="-1" onmousedown={(e) => e.preventDefault()} onclick={() => pickAlike(c)} title={worked.has(c) ? t('{0} QSOs no log', worked.get(c)!) : t('No cluster')}>{c}{#if worked.has(c)}<i>✓</i>{/if}</button>
      {/each}
    </div>
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
{#if variant === 'classica'}
<section class="cl-entry" class:compact={app.compact} onkeydown={onKey} role="form" aria-label={t('Novo QSO')}>
  <div class="cl-row top">
    <input
      bind:this={callEl}
      class="mono cl-call"
      value={app.draft.call}
      oninput={onCall}
      onblur={leaveCall}
      spellcheck="false"
      autocomplete="off"
      placeholder={t('INDICATIVO')}
      aria-label={t('Indicativo')}
    />
    <label class="in">S<input class="mono" bind:value={app.draft.rstSent} title={t('RST enviado')} /></label>
    <label class="in">R<input class="mono" bind:value={app.draft.rstRcvd} title={t('RST recebido')} /></label>
    <span class="acts">
      {#if dupe}<span class="dupe" title={t('Já tem QSO com ele hoje nesta banda e modo')}>!</span>{/if}
      <button class="ghost small" onclick={() => app.toggleCompact()} title={app.compact ? t('Mostrar todos os campos') : t('Entrada compacta: só o essencial')}>{app.compact ? t('Completa') : t('Compacta')}</button>
      <button class="ghost hold" onclick={park} disabled={!app.draft.call} title={t('Deixar este QSO na espera e atender outro (Alt+G)')} aria-label={t('Espera')}
        ><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14M16 5v14" /></svg></button>
      <button class="ghost" onclick={clear} title="Esc">{t('Limpar')}</button>
      <button class="primary" onclick={save} title="Enter">{t('Gravar')}</button>
    </span>
    {@render similar()}
  </div>
  {@render waiting()}
  <div class="cl-grid">
    <span class="k">{t('Nome')}</span><input bind:value={app.draft.name} placeholder={t('Nome do operador')} />
    <span class="k" class:full={!app.draft.refs}>{t('Grid / Ref.')}</span>
    <span class="pair" class:full={!app.draft.refs}><input class="mono up" bind:value={app.draft.grid} placeholder="GI85" maxlength="8" aria-label={t('Grid')} /><input class="mono up" bind:value={app.draft.refs} placeholder="SA-045" title={REF_TIP} aria-label={t('Referência')} /></span>

    <span class="k full">QTH</span><input class="full" bind:value={app.draft.qth} />
    <span class="k full">{t('Início')}</span>
    <span class="w full"><span class="pair"><input class="mono" bind:value={app.draft.date} placeholder={t('data agora')} title={t('Data UTC (AAAA-MM-DD)')} /><input class="mono" bind:value={app.draft.time} placeholder={t('hora agora')} title={t('Hora UTC (HHMM)')} /></span>{@render lk('start')}</span>

    <span class="k">{t('Banda')}</span>
    <span class="w"><select bind:value={app.draft.band} onchange={onBand}>
      {#each bandList as b (b.band)}<option value={b.band}>{b.band}</option>{/each}
    </select>{@render lk('band')}</span>
    <span class="k full">{t('Fim')}</span>
    <span class="w full"><span class="pair"><input class="mono" bind:value={app.draft.endDate} placeholder={t('data')} title={t('Data UTC do fim (AAAA-MM-DD); vazio = a do início')} /><input class="mono" bind:value={app.draft.endTime} placeholder={t('ao gravar')} title={t('Hora UTC do fim (HHMM); vazio = hora de gravar')} /></span>{@render lk('end')}</span>

    <span class="k">{t('Modo')}</span>
    <span class="w"><select bind:value={app.draft.mode} onchange={onMode}>
      {#each modeList as m (m.mode)}<option value={m.mode}>{m.mode}</option>{/each}
    </select>{@render lk('mode')}</span>
    <span class="k full">{t('Potência')}</span><span class="w full"><input class="mono" bind:value={app.draft.txPwr} placeholder={String(app.station.txPwr || '')} title={t('Potência (W)')} />{@render lk('txPwr')}</span>

    <span class="k">{t('Comentário')}</span><span class="w"><input bind:value={app.draft.comment} />{@render lk('comment')}</span>
    <span class="k full">{t('Nota')}</span><span class="w full"><input bind:value={app.draft.note} title={t('Nota (NOTES no ADIF), separada do comentário')} />{@render lk('note')}</span>

    <span class="k full">{t('País')}</span><input readonly tabindex="-1" class="ro full" value={info?.name ?? ''} />
    <span class="k full">ITU / CQ</span>
    <span class="pair full"><input readonly tabindex="-1" class="ro mono" value={info?.ituz ?? ''} /><input readonly tabindex="-1" class="ro mono" value={info?.cqz ?? ''} /></span>

    <span class="k">{t('Freq')}</span>
    <span class="w"><input class="mono" bind:value={app.draft.freq} onchange={onFreq} placeholder="14.074" inputmode="decimal" title={t('Frequência de TX (MHz)')} />{@render lk('freq')}</span>
    <span class="k full">{t('RX Freq')}</span>
    <span class="w full"><span class="pair"><input class="mono" bind:value={app.draft.rxFreq} onchange={onRxFreq} placeholder={t('split/sat')} inputmode="decimal" title={t('Frequência de recepção (MHz): split ou satélite. Com o rádio em split vem sozinha.')} /><input readonly tabindex="-1" class="ro mono" value={app.draft.rxBand} title={t('Banda de RX')} /></span>{@render lk('rxFreq')}</span>

    <span class="k full">{t('Propagação')}</span>
    <select class="full" bind:value={app.draft.propMode} title={t('Modo de propagação (PROP_MODE no ADIF)')}>
      {#each PROP_MODES as [v, label] (v)}<option value={v}>{v ? `${v} · ${t(label)}` : label}</option>{/each}
    </select>
    <span class="k full">{t('Satélite')}</span>
    <span class="w full"><span class="pair"><input class="mono" list="zl-sats" bind:value={app.draft.satName} oninput={() => { if (app.draft.satName && !app.draft.propMode) app.draft.propMode = 'SAT'; }} placeholder="SO-50" title={t('Nome do satélite como o LoTW usa (SAT_NAME)')} /><input class="mono" list="zl-satmodes" bind:value={app.draft.satMode} placeholder="V/U" title={t('Modo do satélite (SAT_MODE): subida/descida')} /></span>{@render lk('sat')}</span>
    <datalist id="zl-sats">{#each SATS as [n, d] (n)}<option value={n}>{d}</option>{/each}</datalist>
    <datalist id="zl-satmodes">{#each SAT_MODES as m (m)}<option value={m}></option>{/each}</datalist>

  </div>
  {#if error}<div class="error">{error}</div>{/if}
</section>
{:else}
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
        onblur={leaveCall}
        spellcheck="false"
        autocomplete="off"
        placeholder={t('PY…')}
      />
      {@render similar()}
    </label>

    <div class="row r3">
      <label>
        {t('Frequência (MHz)')}
        <input class="mono" bind:value={app.draft.freq} onchange={onFreq} placeholder="14.074" inputmode="decimal" />
      </label>
      <label>
        {t('Banda')}
        <select bind:value={app.draft.band} onchange={onBand}>
          {#each bandList as b (b.band)}<option value={b.band}>{b.band}</option>{/each}
        </select>
      </label>
      <label>
        {t('Modo')}
        <select bind:value={app.draft.mode} onchange={onMode}>
          {#each modeList as m (m.mode)}<option value={m.mode}>{m.mode}</option>{/each}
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

    <div class="row r2">
      <label>
        {t('Comentário')}
        <input bind:value={app.draft.comment} />
      </label>
      <label>
        {t('Nota')}
        <input bind:value={app.draft.note} />
      </label>
    </div>
    <label>
      {t('Referência')}
      <input class="mono" bind:value={app.draft.refs} placeholder="SA-045, US-0001" title={REF_TIP} />
    </label>

    {#if error}<div class="error">{error}</div>{/if}

    {@render waiting()}
    <div class="actions">
      <button class="ghost" onclick={park} disabled={!app.draft.call} title={t('Deixar este QSO na espera e atender outro (Alt+G)')}>{t('Espera')}</button>
      <button class="ghost" onclick={clear}>{t('Limpar')}</button>
      <button class="primary" onclick={save}>{t('Gravar QSO')}</button>
    </div>
  </div>
</section>
{/if}

<style>
  /* por cima do que vem abaixo: a tela não pula enquanto se digita */
  .alike {
    position: absolute;
    top: 100%;
    left: 0;
    z-index: 20;
    display: flex;
    gap: 4px;
    max-width: 100%;
    overflow: hidden;
    padding: 4px;
    background: var(--s-pop, #0f1d33);
    border: 1px solid var(--line-2);
    border-radius: 6px;
    box-shadow: 0 8px 24px #000a;
  }
  .alike button {
    flex: none;
    padding: 2px 8px;
    font-size: 13px;
  }
  .alike i {
    margin-left: 4px;
    font-style: normal;
    font-size: 11px;
    color: var(--ok);
  }
  .cl-row.top,
  label.call {
    position: relative;
  }
  .cl-entry {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px 10px;
    overflow: auto;
  }
  .cl-row {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .cl-call {
    /* largura de um indicativo longo (PY2ABC/MM), não da linha toda */
    flex: 0 1 auto;
    width: 14ch;
    min-width: 9.5ch;
    font-size: 22px;
    font-weight: 800;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    padding: 3px 8px;
    background: var(--s-call, #f8fafc);
    color: var(--t-call, #0b1a2f);
    border-radius: 3px;
  }
  .cl-call::placeholder {
    color: var(--t-ph, #94a3b8);
  }
  .in {
    flex-direction: row;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    flex: none;
    width: 64px;
  }
  .parked {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 6px;
    align-items: center;
  }
  .pk {
    display: inline-flex;
    border: 1px solid #f59e0b88;
    border-radius: 4px;
    background: #f59e0b22;
    overflow: hidden;
  }
  .pk button {
    background: transparent;
    border: 0;
    border-radius: 0;
    padding: 2px 7px;
    font-size: 12px;
  }
  .pk .rm {
    border-left: 1px solid #f59e0b55;
    color: var(--muted);
  }
  .cl-grid {
    display: grid;
    grid-template-columns: auto 1fr auto 1fr;
    gap: 5px 8px;
    align-items: center;
  }
  .cl-grid input,
  .cl-grid select {
    padding: 3px 6px;
    border-radius: 3px;
    font-size: 13px;
  }
  .k {
    font-size: 12px;
    color: var(--muted);
    text-align: right;
    white-space: nowrap;
  }
  .up {
    text-transform: uppercase;
  }
  .ro {
    background: var(--s-pop, #0f1d33);
    color: var(--accent);
    border-style: dashed;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }
  .w {
    display: flex;
    gap: 3px;
    align-items: center;
    min-width: 0;
  }
  .w > input,
  .w > select,
  .w > .pair {
    flex: 1;
    min-width: 0;
  }
  .lock {
    flex: 0 0 auto;
    width: 22px;
    height: 22px;
    padding: 0;
    font-size: 11px;
    line-height: 1;
    border-radius: 3px;
    background: transparent;
    border: 1px solid transparent;
    opacity: 0.6;
    filter: grayscale(1) brightness(1.6);
  }
  .lock:hover {
    opacity: 0.8;
  }
  .lock.on {
    opacity: 1;
    filter: none;
    background: #f59e0b22;
    border-color: #f59e0b88;
  }
  .compact .full {
    display: none;
  }
  .small {
    font-size: 11px;
  }
  .acts {
    margin-left: auto;
    display: flex;
    gap: 6px;
    justify-content: flex-end;
    align-items: center;
  }
  .acts button {
    padding: 3px 9px;
    white-space: nowrap;
  }
  .acts .hold {
    padding: 3px 5px;
  }
  .hold svg {
    display: block;
    width: 15px;
    height: 15px;
    fill: none;
    stroke: currentColor;
    stroke-width: 3;
    stroke-linecap: round;
  }
  .dupe {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--new);
    color: #fff;
    font-weight: 800;
    display: grid;
    place-items: center;
    box-shadow: 0 0 8px var(--new);
  }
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
    /* largura de um indicativo longo (PY2ABC/MM), não do painel todo */
    width: 14ch;
    max-width: 100%;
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
    color: var(--t-bad, #fecaca);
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
  /* o Gravar fica à vista mesmo quando os campos rolam (0.48.2) */
  .entry .actions {
    position: sticky;
    bottom: 0;
    margin: 2px -14px -12px;
    padding: 0 14px 12px;
    background: var(--panel);
  }
  .cl-row.top {
    flex-wrap: wrap;
  }
  @media (max-width: 1280px) {
    .cl-call {
      width: 10ch;
      min-width: 8ch;
      font-size: 19px;
    }
    .in {
      width: 54px;
    }
    .in input {
      padding: 4px 5px;
    }
    .cl-row,
    .acts {
      gap: 4px;
    }
    .acts button {
      padding: 3px 7px;
    }
  }
  @media (max-height: 620px) {
    .cl-entry {
      padding: 5px 10px;
      gap: 4px;
    }
    .cl-grid {
      gap: 2px 8px;
    }
    .cl-grid input,
    .cl-grid select {
      padding: 1px 6px;
    }
  }
  @media (max-height: 760px) {
    .body {
      gap: 4px;
      padding: 6px 14px;
    }
    .body input,
    .body select {
      padding: 2px 8px;
    }
    .call input {
      font-size: 20px;
    }
    .entry .actions {
      margin-bottom: -6px;
      padding: 4px 14px 6px;
    }
    .actions button {
      padding: 3px 12px;
    }
  }
</style>
