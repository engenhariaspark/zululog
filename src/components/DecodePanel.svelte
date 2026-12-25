<script lang="ts">
  import { t } from '../lib/i18n';
  import { onDestroy } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { rig } from '../lib/rig.svelte';
  import { decodes, WORTH_LABEL, type DecodeRow } from '../lib/decodes.svelte';
  import { isNeeded, WORTH_ORDER, type Worth } from '../lib/ft8';
  import { CONTINENTS } from '../lib/awards';
  import LotwMark from './LotwMark.svelte';

  /** Linhas do WSJT-X/JTDX coloridas pelo que valem (alertas tipo JTAlert). */
  let { compact = false }: { compact?: boolean } = $props();

  let showCfg = $state(false);
  let now = $state(Date.now());
  const tick = setInterval(() => (now = Date.now()), 5000);
  onDestroy(() => clearInterval(tick));

  const c = decodes.cfg;
  $effect(() => {
    void [c.sound, c.highlight, c.onlyCq, c.onlyNeeded, c.hideB4, c.soundOn.length, c.hideMine, c.hideConts.length];
    decodes.save();
  });

  const rows = $derived(
    decodes.rows.filter((r) => {
      if (!r.msg) return !c.onlyCq && !c.onlyNeeded;
      if (c.onlyCq && !r.msg.cq && r.worth !== 'ME') return false;
      if (c.onlyNeeded && !isNeeded(r.worth)) return false;
      if (c.hideB4 && r.worth === 'B4') return false;
      if (decodes.hidden(r)) return false;
      return true;
    }),
  );

  const live = $derived(now - decodes.lastAt < 60_000);
  const hhmmss = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${String(Math.floor(s / 3600)).padStart(2, '0')}${String(Math.floor(s / 60) % 60).padStart(2, '0')}${String(s % 60).padStart(2, '0')}`;
  };

  function pick(r: DecodeRow) {
    if (!r.msg) return;
    app.setCall(r.msg.call);
    if (r.msg.grid) app.fillAuto(r.msg.call, { grid: r.msg.grid });
  }

  const flipCont = (k: string) => (c.hideConts = c.hideConts.includes(k) ? c.hideConts.filter((x) => x !== k) : [...c.hideConts, k]);
  /** O que está escondido, para não esquecer o filtro ligado. */
  const hiding = $derived([...(c.hideMine ? [app.lookup(app.station.call)?.name ?? t('meu país')] : []), ...CONTINENTS.filter(([k]) => c.hideConts.includes(k)).map(([, n]) => n)]);

  function toggleSound(w: Worth) {
    c.soundOn = c.soundOn.includes(w) ? c.soundOn.filter((x) => x !== w) : [...c.soundOn, w];
  }
</script>

<section class="dp" class:compact>
  <div class="head">
    <span class="dot" class:on={live}></span>
    <b>{t('Alertas FT8')}</b>
    {#if !compact}<span class="src">{rig.wsjtx?.id ?? 'WSJT-X'}{rig.wsjtx ? ` · ${(rig.wsjtx.dialHz / 1e6).toFixed(3)} MHz ${rig.wsjtx.mode}` : ''}</span>{/if}
    <span class="sp"></span>
    <label class="ck" title={t('Só CQ e quem chama você')}><input type="checkbox" bind:checked={c.onlyCq} />CQ</label>
    <label class="ck" title={t('Só o que vale (país, banda, modo, grid ou indicativo novo)')}><input type="checkbox" bind:checked={c.onlyNeeded} />{t('Preciso')}</label>
    {#if !compact}<label class="ck"><input type="checkbox" bind:checked={c.hideB4} />{t('Sem B4')}</label>{/if}
    {#if hiding.length}<button class="ghost hid" onclick={() => (showCfg = !showCfg)} title={t('Escondidos: {0}', hiding.join(', '))}>{t('sem {0}', compact || hiding.length > 2 ? hiding.length : hiding.join(', '))}</button>{/if}
    <button class="ghost ic" class:off={!c.sound} onclick={() => (c.sound = !c.sound)} title={c.sound ? t('Som ligado') : t('Som desligado')} aria-label={t('Som')}>
      <svg viewBox="0 0 24 24"><path d="M4 9v6h4l5 4V5L8 9H4z" />{#if c.sound}<path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11" />{:else}<path d="m17 9 5 6m0-6-5 6" />{/if}</svg>
    </button>
    <button class="ghost ic" onclick={() => (showCfg = !showCfg)} title={t('Opções dos alertas')} aria-label={t('Opções')}>
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>
    </button>
    <button class="ghost ic" onclick={() => decodes.clear()} title={t('Limpar a lista')} aria-label={t('Limpar')}>
      <svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" /></svg>
    </button>
  </div>

  {#if showCfg}
    <div class="cfg">
      <div class="h">{t('Tocar som quando aparecer:')}</div>
      <div class="opts">
        {#each WORTH_ORDER.filter((w) => isNeeded(w)) as w (w)}
          <label class="ck"><input type="checkbox" checked={c.soundOn.includes(w)} onchange={() => toggleSound(w)} /><span class="sw {w}"></span>{WORTH_LABEL[w]}</label>
        {/each}
      </div>
      <div class="h">{t('Esconder estações de (país novo e quem chama você aparecem sempre):')}</div>
      <div class="opts">
        <label class="ck"><input type="checkbox" bind:checked={c.hideMine} />{t('Meu país')}</label>
        {#each CONTINENTS as [k, label] (k)}<label class="ck"><input type="checkbox" checked={c.hideConts.includes(k)} onchange={() => flipCont(k)} />{label}</label>{/each}
      </div>
      <label class="ck"><input type="checkbox" bind:checked={c.highlight} />{t('Pintar os indicativos na janela Band Activity do WSJT-X')}</label>
      <p class="tip">{t('Um clique põe o indicativo no QSO; dois cliques fazem o WSJT-X chamar a estação. Para usar junto com o JTAlert ou GridTracker, ligue o multicast em Configurações → WSJT-X.')}</p>
    </div>
  {/if}

  {#if decodes.lastAlert && !compact}
    {@const a = decodes.lastAlert}
    <button class="last {a.worth}" onclick={() => pick(a)} ondblclick={() => decodes.reply(a)}>
      <b>{a.worth ? WORTH_LABEL[a.worth] : ''}</b> <span class="mono">{a.msg?.call}</span> {a.country} <span class="mono dim">{a.band} · {hhmmss(a.raw.timeMs)}Z</span>
    </button>
  {/if}

  <div class="list mono">
    {#each rows as r, i (r.key)}
      {#if i > 0 && rows[i - 1].raw.timeMs !== r.raw.timeMs}<div class="sep"></div>{/if}
      <button
        class="row {r.worth ?? ''}"
        class:cq={r.msg?.cq}
        class:old={!r.raw.isNew}
        onclick={() => pick(r)}
        ondblclick={() => decodes.reply(r)}
        title={r.worth ? WORTH_LABEL[r.worth] + (r.country ? ' · ' + r.country : '') : r.country}
      >
        {#if !compact}<span class="tm">{hhmmss(r.raw.timeMs)}</span>{/if}
        <span class="db">{r.raw.snr > 0 ? '+' : ''}{r.raw.snr}</span>
        {#if !compact}<span class="df">{r.raw.df}</span>{/if}
        <span class="msg">{r.raw.message}</span>
        {#if r.msg}<LotwMark call={r.msg.call} />{/if}
        <span class="co">{r.country}</span>
        {#if r.worth && isNeeded(r.worth)}<span class="tag">{WORTH_LABEL[r.worth]}</span>{/if}
      </button>
    {:else}
      <div class="empty">
        {#if !rig.wsjtxCfg.enabled}{t('Ligue o WSJT-X em Configurações → WSJT-X.')}
        {:else if decodes.rows.length}{t('Nada com esse filtro.')}
        {:else}{t('Esperando as decodificações do WSJT-X/JTDX…')}{/if}
      </div>
    {/each}
  </div>

  {#if !compact}
    <div class="legend">
      {#each WORTH_ORDER.filter((w) => w !== 'WORKED' && w !== 'CONFIRMED') as w (w)}<span><i class="sw {w}"></i>{WORTH_LABEL[w]}</span>{/each}
    </div>
  {/if}
</section>

<style>
  .dp {
    display: flex;
    flex-direction: column;
    min-height: 0;
    min-width: 0;
    background: var(--panel);
    border: 1px solid var(--line);
    border-radius: 4px;
  }
  .head {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    border-bottom: 1px solid var(--line);
    font-size: 12px;
    flex-wrap: wrap;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--dim);
  }
  .dot.on {
    background: var(--ok);
    box-shadow: 0 0 6px var(--ok);
  }
  .src {
    color: var(--muted);
  }
  .sp {
    flex: 1;
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 4px;
    text-transform: none;
    letter-spacing: 0;
    font-size: 12px;
    color: var(--text);
    cursor: pointer;
  }
  .ck input {
    width: auto;
  }
  .hid {
    padding: 0 6px;
    font-size: 11px;
    color: var(--t-warn, #f59e0b);
  }
  .ic {
    padding: 2px;
  }
  .ic svg {
    width: 17px;
    height: 17px;
    display: block;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .ic.off {
    color: var(--new);
  }
  .cfg {
    padding: 8px 10px;
    border-bottom: 1px solid var(--line);
    background: var(--s-in, #0b1626);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .cfg .h {
    font-size: 12px;
    color: var(--muted);
  }
  .opts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 14px;
  }
  .tip {
    margin: 0;
    font-size: 11px;
    color: var(--muted);
  }
  .last {
    margin: 6px 8px 0;
    text-align: left;
    padding: 5px 10px;
    border-radius: 4px;
    font-size: 13px;
    border: none;
  }
  .dim {
    opacity: 0.75;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 4px 0;
    font-size: 12px;
  }
  .sep {
    height: 1px;
    background: var(--line-2);
    margin: 3px 0;
  }
  .row {
    display: flex;
    gap: 8px;
    width: 100%;
    text-align: left;
    padding: 1px 8px;
    background: transparent;
    border: none;
    border-radius: 0;
    font: inherit;
    color: var(--muted);
    white-space: nowrap;
  }
  .row:hover {
    background: #ffffff10;
  }
  .row.cq {
    color: var(--text);
  }
  .row.old {
    opacity: 0.55;
  }
  .tm {
    width: 50px;
    color: var(--dim);
  }
  .db {
    width: 26px;
    text-align: right;
  }
  .df {
    width: 34px;
    text-align: right;
    color: var(--dim);
  }
  .msg {
    min-width: 150px;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .co {
    color: var(--dim);
    overflow: hidden;
    text-overflow: ellipsis;
    max-width: 140px;
  }
  .compact .co {
    display: none;
  }
  .tag {
    font-family: 'Segoe UI', sans-serif;
    font-size: 10px;
    font-weight: 700;
    padding: 0 6px;
    border-radius: 3px;
    background: #0008;
  }
  .compact .tag {
    display: none;
  }
  /* cores: as mesmas que vão para o WSJT-X */
  .row.ME,
  .last.ME,
  .sw.ME {
    background: #dc2626;
    color: #fff;
  }
  .row.NEW_ONE,
  .last.NEW_ONE,
  .sw.NEW_ONE {
    background: #ff4081;
    color: #fff;
  }
  .row.NEW_BAND,
  .row.NEW_MODE,
  .last.NEW_BAND,
  .last.NEW_MODE,
  .sw.NEW_BAND,
  .sw.NEW_MODE {
    background: #ffa500;
    color: #000;
  }
  .row.NEW_SLOT,
  .last.NEW_SLOT,
  .sw.NEW_SLOT {
    background: #ffd250;
    color: #000;
  }
  .row.NEW_GRID,
  .last.NEW_GRID,
  .sw.NEW_GRID {
    background: #a78bfa;
    color: #000;
  }
  .row.NEW_CALL .msg,
  .sw.NEW_CALL {
    color: var(--t-ok, #4ade80);
  }
  .sw.NEW_CALL {
    background: var(--f-ok, #4ade80);
  }
  .row.B4 {
    color: #6b7280;
    text-decoration: line-through;
  }
  .sw.B4 {
    background: #6b7280;
  }
  .row.ME .co,
  .row.NEW_ONE .co,
  .row.NEW_BAND .co,
  .row.NEW_MODE .co,
  .row.NEW_SLOT .co,
  .row.NEW_GRID .co {
    color: inherit;
    opacity: 0.8;
  }
  .sw {
    display: inline-block;
    width: 10px;
    height: 10px;
    border-radius: 2px;
    margin-right: 4px;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 12px;
    padding: 4px 8px;
    border-top: 1px solid var(--line);
    font-size: 11px;
    color: var(--muted);
  }
  .empty {
    padding: 14px;
    color: var(--muted);
    font-family: 'Segoe UI', sans-serif;
  }
</style>
