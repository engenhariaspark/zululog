<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import {
    LABEL_LAYOUTS,
    cardsHtml,
    defaultCard,
    defaultLabelOptions,
    groupForLabels,
    labelsHtml,
    loadCardImage,
    markSent,
    maxRowsFor,
    paperFilter,
    printHtml,
    qslDate,
    qslTime,
    type CardDesign,
    type LabelOptions,
    type PaperFilter,
  } from '../lib/qslprint';
  import type { Qso } from '../lib/types';

  /** QSL de papel: escolher os QSOs, imprimir etiquetas ou cartões e marcar como enviados. */
  const LKEY = 'zululog.labels';
  const CKEY = 'zululog.qslcard';
  function load<T>(key: string, def: T): T {
    try {
      return { ...def, ...JSON.parse(localStorage.getItem(key) ?? '{}') };
    } catch {
      return { ...def };
    }
  }

  let lab = $state<LabelOptions>(load(LKEY, defaultLabelOptions));
  let card = $state<CardDesign>(load(CKEY, defaultCard(app.station)));
  let tab = $state<'etiquetas' | 'cartao'>('etiquetas');
  let filter = $state<PaperFilter>('recebidos');
  let from = $state('');
  let to = $state('');
  let search = $state('');
  /** ids marcados; null = todos os da lista */
  let picked = $state<Set<number> | null>(null);
  let printedIds = $state<number[]>([]);

  const FILTERS: [PaperFilter, string][] = [
    ['recebidos', t('Recebi o cartão e não respondi')],
    ['pedidos', t('Cartão pedido (QSL_SENT = R/Q)')],
    ['pendentes', t('Todos sem cartão enviado')],
    ['todos', t('Todos os QSOs')],
  ];

  const list = $derived.by(() => {
    const s = search.trim().toUpperCase();
    return app.log
      .filter((q) => paperFilter(q, filter))
      .filter((q) => (!from || q.start.slice(0, 10) >= from) && (!to || q.start.slice(0, 10) <= to))
      .filter((q) => !s || q.call.includes(s))
      .slice()
      .reverse()
      .slice(0, 2000);
  });
  const chosen = $derived(list.filter((q) => q.id !== undefined && (picked === null || picked.has(q.id))));
  const layout = $derived(LABEL_LAYOUTS.find((l) => l.id === lab.layout) ?? LABEL_LAYOUTS[0]);
  const groups = $derived(groupForLabels(chosen, tab === 'cartao' ? 4 : Math.min(lab.perLabel, maxRowsFor(layout))).length);

  // amostra para a prévia quando nada está escolhido
  const sample: Qso[] = [
    { call: 'PY2XYZ', start: '2026-12-08T13:05:00Z', band: '20m', mode: 'SSB', freq: 14.205, rstSent: '59', extra: {} },
    { call: 'PY2XYZ', start: '2026-12-09T22:41:00Z', band: '40m', mode: 'FT8', freq: 7.074, rstSent: '-08', extra: {} },
  ];
  const previewQsos = $derived(chosen.length ? chosen.slice(0, 60) : sample);
  const preview = $derived(
    tab === 'etiquetas'
      ? labelsHtml(previewQsos, app.station, lab)
      : cardsHtml(previewQsos.slice(0, 8), app.station, { ...card, paper: 'card' }),
  );

  function saveLab() {
    localStorage.setItem(LKEY, JSON.stringify(lab));
  }
  function saveCard() {
    try {
      localStorage.setItem(CKEY, JSON.stringify(card));
    } catch {
      app.notify(t('A imagem é grande demais para guardar. Use uma menor.'), 'erro');
    }
  }

  function toggle(q: Qso, on: boolean) {
    const s = new Set(picked ?? list.map((x) => x.id!));
    if (on) s.add(q.id!);
    else s.delete(q.id!);
    picked = s;
  }
  const isOn = (q: Qso) => picked === null || picked.has(q.id!);

  async function print() {
    if (!chosen.length) return app.notify(t('Escolha pelo menos um QSO.'), 'erro');
    const html = tab === 'etiquetas' ? labelsHtml(chosen, app.station, lab) : cardsHtml(chosen, app.station, card);
    printedIds = chosen.map((q) => q.id!);
    await printHtml(html);
  }

  async function markPrinted() {
    const ids = new Set(printedIds);
    const qs = app.log.filter((q) => q.id !== undefined && ids.has(q.id)).map((q) => markSent(q));
    await app.updateMany(qs);
    printedIds = [];
    picked = null;
    app.notify(t('{0} QSOs marcados como cartão enviado', qs.length));
  }

  async function pickImage(e: Event) {
    const f = (e.currentTarget as HTMLInputElement).files?.[0];
    if (!f) return;
    try {
      card.bg = await loadCardImage(f);
      saveCard();
    } catch (err) {
      app.notify(String(err instanceof Error ? err.message : err), 'erro');
    }
  }

  let fw = $state(600);
  /** tamanho da prévia em px (96 dpi = 3,78 px/mm), reduzida para caber na largura */
  const pw = $derived((tab === 'etiquetas' ? (layout.page === 'A4' ? 210 : 215.9) : 140) * 3.78);
  const ph = $derived((tab === 'etiquetas' ? (layout.page === 'A4' ? 297 : 279.4) : 90 * Math.min(groups || 1, 8)) * 3.78);
  const scale = $derived(Math.min(1, (fw - 14) / pw));
</script>

<section class="panel paper">
  <div class="left">
    <div class="filters">
      <select bind:value={filter} onchange={() => (picked = null)}>
        {#each FILTERS as [id, label] (id)}<option value={id}>{label}</option>{/each}
      </select>
      <input class="mono call" placeholder={t('Indicativo')} bind:value={search} oninput={() => (picked = null)} />
      <label class="d">{t('De')} <input type="date" bind:value={from} onchange={() => (picked = null)} /></label>
      <label class="d">{t('Até')} <input type="date" bind:value={to} onchange={() => (picked = null)} /></label>
    </div>
    <div class="count">
      <span>{t('{0} QSOs escolhidos de {1}', chosen.length, list.length)}</span>
      <button class="ghost small" onclick={() => (picked = null)}>{t('Todos')}</button>
      <button class="ghost small" onclick={() => (picked = new Set())}>{t('Nenhum')}</button>
    </div>
    <div class="list">
      <table>
        <thead><tr><th></th><th>{t('Indicativo')}</th><th>{t('Data')}</th><th>UTC</th><th>{t('Banda')}</th><th>{t('Modo')}</th><th>QSL</th></tr></thead>
        <tbody>
          {#each list as q (q.id)}
            <tr class:off={!isOn(q)}>
              <td><input type="checkbox" checked={isOn(q)} onchange={(e) => toggle(q, e.currentTarget.checked)} /></td>
              <td class="mono b">{q.call}</td>
              <td class="mono">{qslDate(q.start)}</td>
              <td class="mono">{qslTime(q.start)}</td>
              <td>{q.band}</td>
              <td>{q.mode}</td>
              <td class="mono">{q.qslSent ?? '-'}/{q.qslRcvd ?? '-'}</td>
            </tr>
          {:else}
            <tr><td colspan="7" class="empty">{t('Nenhum QSO neste filtro.')}</td></tr>
          {/each}
        </tbody>
      </table>
    </div>
  </div>

  <div class="right">
    <nav class="tabs">
      <button class:sel={tab === 'etiquetas'} onclick={() => (tab = 'etiquetas')}>{t('Etiquetas')}</button>
      <button class:sel={tab === 'cartao'} onclick={() => (tab = 'cartao')}>{t('Cartão QSL')}</button>
    </nav>

    {#if tab === 'etiquetas'}
      <div class="opts">
        <label class="w2"
          >{t('Folha de etiquetas')}
          <select bind:value={lab.layout} onchange={saveLab}>
            {#each LABEL_LAYOUTS as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
          </select>
        </label>
        <label
          >{t('QSOs por etiqueta')}
          <input type="number" min="1" max={maxRowsFor(layout)} bind:value={lab.perLabel} onchange={saveLab} />
        </label>
        <label
          >{t('Pular etiquetas já usadas')}
          <input type="number" min="0" max={layout.cols * layout.rows - 1} bind:value={lab.skip} onchange={saveLab} />
        </label>
        <label
          >{t('Ajuste → (mm)')}
          <input type="number" step="0.5" bind:value={lab.dx} onchange={saveLab} />
        </label>
        <label
          >{t('Ajuste ↓ (mm)')}
          <input type="number" step="0.5" bind:value={lab.dy} onchange={saveLab} />
        </label>
        <label class="w2"
          >{t('Frase de baixo (vazio = PSE QSL / TNX QSL sozinho)')}
          <input bind:value={lab.footer} onchange={saveLab} />
        </label>
        <label class="ck"><input type="checkbox" bind:checked={lab.border} onchange={saveLab} /> {t('Desenhar a borda (teste em folha comum)')}</label>
      </div>
    {:else}
      <div class="opts">
        <label class="w2"
          >{t('Imagem de fundo (foto da estação, paisagem...)')}
          <span class="row">
            <input type="file" accept="image/*" onchange={pickImage} />
            {#if card.bg}<button class="ghost small" onclick={() => ((card.bg = ''), saveCard())}>{t('Tirar')}</button>{/if}
          </span>
        </label>
        <label
          >{t('Cor do indicativo')}
          <input type="color" bind:value={card.callColor} onchange={saveCard} />
        </label>
        <label
          >{t('Cor do texto')}
          <input type="color" bind:value={card.textColor} onchange={saveCard} />
        </label>
        <label class="w2"
          >{t('Linhas embaixo do indicativo')}
          <textarea rows="3" bind:value={card.lines} onchange={saveCard}></textarea>
        </label>
        <label
          >{t('Quadro do QSO')}
          <select bind:value={card.box} onchange={saveCard}>
            <option value="br">{t('Embaixo, à direita')}</option>
            <option value="bl">{t('Embaixo, à esquerda')}</option>
            <option value="tr">{t('Em cima, à direita')}</option>
            <option value="tl">{t('Em cima, à esquerda')}</option>
          </select>
        </label>
        <label
          >{t('Fundo do quadro')}
          <input type="range" min="0" max="100" bind:value={card.boxShade} onchange={saveCard} />
        </label>
        <label class="w2"
          >{t('Mensagem')}
          <input bind:value={card.message} onchange={saveCard} />
        </label>
        <label class="w2"
          >{t('Papel')}
          <select bind:value={card.paper} onchange={saveCard}>
            <option value="a4">{t('A4, 3 cartões por folha (com linha de corte)')}</option>
            <option value="card">{t('Papel do tamanho do cartão (14 × 9 cm)')}</option>
          </select>
        </label>
      </div>
    {/if}

    <div class="prev" bind:clientWidth={fw}>
      <div class="sizer" style="width:{pw * scale}px;height:{ph * scale}px">
        <iframe title={t('Prévia')} srcdoc={preview} style="width:{pw}px;height:{ph}px;transform:scale({scale})"></iframe>
      </div>
      {#if !chosen.length}<div class="tag">{t('Prévia com QSOs de exemplo')}</div>{/if}
    </div>

    <div class="actions">
      <span class="muted">
        {tab === 'etiquetas' ? t('{0} etiquetas', groups.toLocaleString(LOCALE)) : t('{0} cartões', groups.toLocaleString(LOCALE))}
      </span>
      {#if printedIds.length}
        <button onclick={markPrinted}>{t('Marcar {0} QSOs como cartão enviado', printedIds.length)}</button>
      {/if}
      <button class="primary" onclick={print} disabled={!chosen.length}>{t('Imprimir / PDF')}</button>
    </div>
  </div>
</section>

<style>
  .paper {
    display: grid;
    grid-template-columns: minmax(360px, 0.8fr) minmax(560px, 1.4fr);
    overflow: hidden;
    gap: 12px;
    padding: 10px;
    min-height: 0;
  }
  .right {
    display: grid;
    grid-template-columns: minmax(270px, 1fr) minmax(260px, 1fr);
    grid-template-rows: auto minmax(0, 1fr) auto;
    gap: 8px 12px;
    min-height: 0;
    min-width: 0;
  }
  .right .tabs,
  .right .actions {
    grid-column: 1 / -1;
  }
  .left {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
    min-width: 0;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    align-items: end;
  }
  .filters .call {
    width: 110px;
  }
  .d {
    flex-direction: row;
    align-items: center;
    gap: 4px;
  }
  .count {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 12px;
    color: var(--muted);
  }
  .small {
    padding: 1px 8px;
    font-size: 11px;
  }
  .list {
    flex: 1;
    min-height: 0;
    overflow: auto;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 12px;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--panel);
    text-align: left;
    color: var(--muted);
    font-weight: 600;
    padding: 4px 6px;
    border-bottom: 1px solid var(--line);
  }
  td {
    padding: 2px 6px;
    border-bottom: 1px solid #ffffff08;
  }
  td.b {
    font-weight: 700;
  }
  tr.off td {
    opacity: 0.45;
  }
  .empty {
    text-align: center;
    color: var(--muted);
    padding: 18px;
  }
  .tabs {
    display: flex;
    gap: 4px;
  }
  .tabs button {
    padding: 3px 12px;
    font-size: 12px;
    background: transparent;
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .tabs button.sel {
    color: var(--text);
    border-color: var(--accent);
    background: #22d3ee14;
  }
  .opts {
    overflow-y: auto;
    align-content: start;
    padding-right: 4px;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 10px;
  }
  .w2 {
    grid-column: span 2;
  }
  .ck {
    flex-direction: row;
    justify-content: flex-start;
    align-items: center;
    gap: 6px;
    grid-column: span 2;
  }
  .row {
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .prev {
    position: relative;
    min-height: 0;
    overflow: auto;
    background: #0004;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .sizer {
    overflow: hidden;
    margin: 6px auto;
    box-shadow: 0 4px 16px #0008;
  }
  .prev iframe {
    border: 0;
    background: #fff;
    transform-origin: 0 0;
    display: block;
  }
  .tag {
    position: absolute;
    top: 6px;
    right: 8px;
    font-size: 11px;
    padding: 2px 8px;
    border-radius: 4px;
    background: #000a;
    color: #fbbf24;
  }
  .actions {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: flex-end;
  }
  .muted {
    color: var(--muted);
    font-size: 12px;
    margin-right: auto;
  }
</style>
