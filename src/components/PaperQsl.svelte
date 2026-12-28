<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import {
    CARD_FONTS,
    LABEL_LAYOUTS,
    allLayouts,
    customLayouts,
    saveCustomLayouts,
    sheetProblem,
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
    type LabelLayout,
    type LabelOptions,
    type PaperFilter,
  } from '../lib/qslprint';
  import type { Qso } from '../lib/types';
  import { tools } from '../lib/tools.svelte';
  import { ask } from '../lib/ask.svelte';
  import { sameContact } from '../lib/qsodiff';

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
  let tab = $state<'etiquetas' | 'cartao'>(tools.qslReq?.paper ?? 'etiquetas');
  // o menu Utilitários pede etiquetas ou cartão
  $effect(() => {
    const r = tools.qslReq;
    if (!r?.paper) return;
    tab = r.paper;
    tools.qslReq = null;
  });

  // ---- Designer de etiquetas: folhas do usuário
  let layouts = $state<LabelLayout[]>(allLayouts());
  let sheet = $state<LabelLayout | null>(null);
  const sheetErr = $derived(sheet ? sheetProblem(sheet) : '');
  /** A folha do designer só entra na prévia com as medidas certas (campo vazio = ainda digitando). */
  const draftSheet = $derived(sheet && !sheetErr ? sheet : null);
  const isCustom = (id: string) => !LABEL_LAYOUTS.some((l) => l.id === id);
  function newSheet(from?: LabelLayout) {
    const b = from ?? LABEL_LAYOUTS[0];
    sheet = { ...b, id: 'user-' + Date.now(), name: from ? t('{0} (cópia)', b.name) : t('Minha folha') };
  }
  function saveSheet() {
    if (!sheet || sheetErr) return;
    const list = customLayouts().filter((l) => l.id !== sheet!.id);
    list.push({ ...sheet, name: sheet.name.trim() || t('Minha folha') });
    saveCustomLayouts(list);
    layouts = allLayouts();
    lab.layout = sheet.id;
    saveLab();
    sheet = null;
  }
  async function deleteSheet() {
    if (!isCustom(lab.layout)) return;
    if (!(await ask(t('Apagar a folha "{0}"?', layout.name), true))) return;
    saveCustomLayouts(customLayouts().filter((l) => l.id !== lab.layout));
    layouts = allLayouts();
    lab.layout = LABEL_LAYOUTS[0].id;
    saveLab();
  }
  function resetPositions() {
    Object.assign(card, { callSize: 34, linesSize: 9, callDx: 0, callDy: 0, linesDx: 0, linesDy: 0, boxDx: 0, boxDy: 0 });
    saveCard();
  }
  let filter = $state<PaperFilter>('recebidos');
  let from = $state('');
  let to = $state('');
  let search = $state('');
  /** ids marcados; null = todos os da lista */
  let picked = $state<Set<number> | null>(null);
  /** Os QSOs como estavam ao imprimir: a marca vale para o cartão que saiu no papel. */
  let printed = $state.raw<Qso[]>([]);
  /** O que sai no papel para um QSO, com a folha, o desenho e a estação daquela impressão. */
  let paper: (q: Qso) => string = () => '';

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
  const layout = $derived(draftSheet ?? layouts.find((l) => l.id === lab.layout) ?? LABEL_LAYOUTS[0]);
  const groups = $derived(groupForLabels(chosen, tab === 'cartao' ? 4 : Math.min(lab.perLabel, maxRowsFor(layout)), app.station.call).length);

  // amostra para a prévia quando nada está escolhido
  const sample: Qso[] = [
    { call: 'PY2XYZ', start: '2026-12-08T13:05:00Z', band: '20m', mode: 'SSB', freq: 14.205, rstSent: '59', extra: {} },
    { call: 'PY2XYZ', start: '2026-12-09T22:41:00Z', band: '40m', mode: 'FT8', freq: 7.074, rstSent: '-08', extra: {} },
  ];
  const previewQsos = $derived(chosen.length ? chosen.slice(0, 60) : sample);
  const preview = $derived(
    tab === 'etiquetas'
      ? labelsHtml(previewQsos, app.station, draftSheet ? { ...lab, layout: draftSheet.id, border: true } : lab, draftSheet ? [...layouts, draftSheet] : layouts)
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

  /** Uma impressão de cada vez: a janela demora a abrir, e um segundo clique misturava os QSOs das duas. */
  let printing = $state(false);

  async function print() {
    if (printing) return;
    printing = true;
    printed = [];
    try {
      if (!chosen.length) {
        // nada escolhido: em vez de não fazer nada, oferece uma página de teste (acertar etiqueta/papel)
        const ok = await ask(
          t('Nenhum QSO escolhido neste filtro. Imprimir uma página de teste com os QSOs de exemplo da prévia? Serve para conferir o alinhamento no papel.'),
        );
        if (!ok) return;
        await printHtml(tab === 'etiquetas' ? labelsHtml(sample, app.station, lab) : cardsHtml(sample, app.station, card));
        return;
      }
      const sent = [...chosen];
      const html = tab === 'etiquetas' ? labelsHtml(chosen, app.station, lab) : cardsHtml(chosen, app.station, card);
      const st = $state.snapshot(app.station);
      const [l, c, sheets] = [$state.snapshot(lab), { ...$state.snapshot(card), bg: '' }, $state.snapshot(layouts)];
      const newPaper: typeof paper = tab === 'etiquetas' ? (q) => labelsHtml([q], st, l, sheets) : (q) => cardsHtml([q], st, c);
      await printHtml(html);
      // só com a impressão aberta; se saiu mesmo no papel, quem diz é o operador, no botão
      paper = newPaper;
      printed = sent;
    } catch (e) {
      app.notify(t('Não consegui abrir a impressão: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      printing = false;
    }
  }

  async function markPrinted() {
    let r: { done: Qso[]; skipped: Qso[] };
    try {
      r = await app.changeMany(printed, (cur, seen) => (sameContact(cur, seen) && paper(cur) === paper(seen) ? markSent(cur) : undefined));
    } catch (e) {
      app.notify(t('Não alterei nada: {0}', e instanceof Error ? e.message : String(e)), 'erro');
      return;
    }
    printed = [];
    picked = null;
    app.notify(t('{0} QSOs marcados como cartão enviado', r.done.length));
    if (r.skipped.length) app.notify(t('{0} mudou depois da impressão e não foi marcado: confira o cartão.', r.skipped.map((q) => q.call).slice(0, 5).join(', ')), 'erro');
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
      <span>{t('{0} QSOs escolhidos de {1}', chosen.length, list.length)}{list.length === 2000 ? ' · ' + t('a lista mostra os 2000 mais novos: use as datas para os outros') : ''}</span>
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
            {#each layouts as l (l.id)}<option value={l.id}>{isCustom(l.id) ? '★ ' : ''}{l.name}</option>{/each}
          </select>
        </label>
        <div class="w2 row">
          <button class="small" onclick={() => newSheet()}>{t('Nova folha…')}</button>
          <button class="small" onclick={() => newSheet(layout)}>{t('Copiar esta folha…')}</button>
          {#if isCustom(lab.layout)}
            <button class="small" onclick={() => (sheet = { ...layout })}>{t('Editar…')}</button>
            <button class="small danger" onclick={deleteSheet}>{t('Apagar')}</button>
          {/if}
        </div>
        {#if sheet}
          <fieldset class="w2 designer">
            <legend>{t('Designer de etiquetas — medidas em mm, como na caixa da folha')}</legend>
            <label class="w2">{t('Nome')}<input bind:value={sheet.name} /></label>
            <label
              >{t('Papel')}<select bind:value={sheet.page}><option value="A4">A4</option><option value="Letter">{t('Carta')}</option></select></label
            >
            <span></span>
            <label>{t('Colunas')}<input type="number" min="1" max="6" bind:value={sheet.cols} /></label>
            <label>{t('Linhas')}<input type="number" min="1" max="20" bind:value={sheet.rows} /></label>
            <label>{t('Largura da etiqueta')}<input type="number" step="0.1" bind:value={sheet.w} /></label>
            <label>{t('Altura da etiqueta')}<input type="number" step="0.1" bind:value={sheet.h} /></label>
            <label>{t('Margem de cima')}<input type="number" step="0.1" bind:value={sheet.top} /></label>
            <label>{t('Margem da esquerda')}<input type="number" step="0.1" bind:value={sheet.left} /></label>
            <label>{t('Passo horizontal')}<input type="number" step="0.01" bind:value={sheet.hPitch} /></label>
            <label>{t('Passo vertical')}<input type="number" step="0.01" bind:value={sheet.vPitch} /></label>
            <p class="w2 hint">{t('Passo = do começo de uma etiqueta ao começo da próxima (etiqueta + vão).')}</p>
            {#if sheetErr}<p class="w2 err">{sheetErr}</p>{/if}
            <div class="w2 row">
              <button class="small primary" disabled={!!sheetErr} onclick={saveSheet}>{t('Salvar folha')}</button>
              <button class="small ghost" onclick={() => (sheet = null)}>{t('Cancelar')}</button>
            </div>
          </fieldset>
        {/if}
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
        <label class="ck"><input type="checkbox" bind:checked={lab.showFreq} onchange={saveLab} /> {t('Frequência (MHz) no lugar da banda')}</label>
        <label class="ck"><input type="checkbox" bind:checked={lab.showRst} onchange={saveLab} /> {t('Coluna RST')}</label>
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
        <fieldset class="w2 designer">
          <legend>{t('Designer do cartão')}</legend>
          <label class="w2"
            >{t('Fonte do indicativo')}
            <select bind:value={card.font} onchange={saveCard}>{#each CARD_FONTS as [v, n] (v)}<option value={v}>{n}</option>{/each}</select>
          </label>
          <label>{t('Tamanho do indicativo (pt)')}<input type="number" min="12" max="80" bind:value={card.callSize} onchange={saveCard} /></label>
          <label>{t('Tamanho das linhas (pt)')}<input type="number" min="5" max="20" step="0.5" bind:value={card.linesSize} onchange={saveCard} /></label>
          <label>{t('Indicativo → (mm)')}<input type="number" step="1" bind:value={card.callDx} oninput={saveCard} /></label>
          <label>{t('Indicativo ↓ (mm)')}<input type="number" step="1" bind:value={card.callDy} oninput={saveCard} /></label>
          <label>{t('Linhas → (mm)')}<input type="number" step="1" bind:value={card.linesDx} oninput={saveCard} /></label>
          <label>{t('Linhas ↓ (mm)')}<input type="number" step="1" bind:value={card.linesDy} oninput={saveCard} /></label>
          <label>{t('Quadro → (mm)')}<input type="number" step="1" bind:value={card.boxDx} oninput={saveCard} /></label>
          <label>{t('Quadro ↓ (mm)')}<input type="number" step="1" bind:value={card.boxDy} oninput={saveCard} /></label>
          <div class="w2 row"><button class="small ghost" onclick={resetPositions}>{t('Voltar posições e tamanhos ao padrão')}</button></div>
        </fieldset>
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
      {#if printed.length}
        <button onclick={markPrinted} title={t('Clique só depois de conferir que os cartões saíram no papel: o programa não sabe se a impressão terminou.')}>{t('Marcar {0} QSOs como cartão enviado', printed.length)}</button>
      {/if}
      <button class="primary" onclick={print} disabled={printing} title={chosen.length ? '' : t('Sem QSO escolhido: imprime uma página de teste')}>{chosen.length ? t('Imprimir / PDF') : t('Imprimir teste')}</button>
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
    border-bottom: 1px solid var(--s-hair, #ffffff08);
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
    background: var(--s-acc, #22d3ee14);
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
  .designer {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 10px;
    border: 1px solid var(--line-2);
    border-radius: 6px;
    padding: 8px 10px;
    margin: 0;
  }
  .designer legend {
    font-size: 11px;
    color: var(--accent);
    padding: 0 4px;
  }
  .hint {
    margin: 0;
    font-size: 11px;
    color: var(--muted);
  }
  .err {
    margin: 0;
    font-size: 12px;
    color: var(--t-bad, #fca5a5);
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
    color: var(--t-warn, #fbbf24);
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
  /* área pequena: rola inteiro, em vez de cortar os botões de baixo (0.48.2) */
  @media (max-width: 1280px), (max-height: 760px) {
    .paper {
      overflow: auto;
      grid-template-columns: minmax(280px, 0.8fr) minmax(520px, 1.4fr);
      grid-template-rows: minmax(320px, 1fr);
    }
  }
</style>
