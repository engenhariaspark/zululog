/**
 * QSL de papel: etiquetas para colar no cartão e cartão QSL pronto, montados em HTML com
 * medidas em milímetros. A impressão (ou "Salvar como PDF") é a do próprio Windows.
 */
import { t } from './i18n';
import { listGet, listPut } from './idblists';
import { isTauri } from './store';
import { addressLines } from './station';
import { fmtMhz } from './bands';
import type { Qso, Station } from './types';

// ---------- folhas de etiquetas ----------

export interface LabelLayout {
  id: string;
  name: string;
  page: 'A4' | 'Letter';
  cols: number;
  rows: number;
  /** largura e altura da etiqueta (mm) */
  w: number;
  h: number;
  /** margem de cima e da esquerda até a primeira etiqueta (mm) */
  top: number;
  left: number;
  /** distância de uma etiqueta à próxima, contando a etiqueta (mm) */
  hPitch: number;
  vPitch: number;
}

export const LABEL_LAYOUTS: LabelLayout[] = [
  { id: 'pimaco-a4356', name: 'Pimaco A4356 · A4 · 33 (63,5 × 25,4)', page: 'A4', cols: 3, rows: 11, w: 63.5, h: 25.4, top: 8.8, left: 7.2, hPitch: 66.0, vPitch: 25.4 },
  { id: 'pimaco-a4351', name: 'Pimaco A4351 · A4 · 21 (63,5 × 38,1)', page: 'A4', cols: 3, rows: 7, w: 63.5, h: 38.1, top: 15.15, left: 7.2, hPitch: 66.0, vPitch: 38.1 },
  { id: 'pimaco-a4363', name: 'Pimaco A4363 · A4 · 14 (99,0 × 38,1)', page: 'A4', cols: 2, rows: 7, w: 99.0, h: 38.1, top: 15.15, left: 4.7, hPitch: 101.6, vPitch: 38.1 },
  { id: 'avery-l7160', name: 'Avery L7160 · A4 · 21 (63,5 × 38,1)', page: 'A4', cols: 3, rows: 7, w: 63.5, h: 38.1, top: 15.15, left: 7.25, hPitch: 66.04, vPitch: 38.1 },
  { id: 'avery-l7163', name: 'Avery L7163 · A4 · 14 (99,1 × 38,1)', page: 'A4', cols: 2, rows: 7, w: 99.1, h: 38.1, top: 15.15, left: 4.65, hPitch: 101.6, vPitch: 38.1 },
  { id: 'pimaco-6180', name: 'Pimaco 6180 / Avery 5160 · Carta · 30 (66,7 × 25,4)', page: 'Letter', cols: 3, rows: 10, w: 66.7, h: 25.4, top: 12.7, left: 4.8, hPitch: 69.85, vPitch: 25.4 },
  { id: 'pimaco-6181', name: 'Pimaco 6181 / Avery 5161 · Carta · 20 (101,6 × 25,4)', page: 'Letter', cols: 2, rows: 10, w: 101.6, h: 25.4, top: 12.7, left: 4.0, hPitch: 104.8, vPitch: 25.4 },
];

/** Folhas que o usuário desenhou no Designer de etiquetas (guardadas no localStorage). */
export const CUSTOM_SHEETS_KEY = 'zululog.labelsheets';

export function customLayouts(): LabelLayout[] {
  try {
    const v = JSON.parse(localStorage.getItem(CUSTOM_SHEETS_KEY) ?? '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function saveCustomLayouts(list: LabelLayout[]): void {
  localStorage.setItem(CUSTOM_SHEETS_KEY, JSON.stringify(list));
}

/** Prontas + as do usuário. */
export function allLayouts(): LabelLayout[] {
  return [...LABEL_LAYOUTS, ...customLayouts()];
}

/** Confere se a folha cabe no papel (etiquetas não podem passar da borda). */
export function sheetProblem(l: LabelLayout): string {
  const W = l.page === 'A4' ? 210 : 215.9;
  const H = l.page === 'A4' ? 297 : 279.4;
  if (!(l.cols >= 1 && l.rows >= 1 && l.w > 10 && l.h > 10)) return t('colunas, linhas e tamanho da etiqueta precisam ser maiores');
  if (l.hPitch < l.w - 0.01 || l.vPitch < l.h - 0.01) return t('o passo não pode ser menor que a etiqueta');
  if (l.left + (l.cols - 1) * l.hPitch + l.w > W + 0.5) return t('as colunas passam da largura do papel');
  if (l.top + (l.rows - 1) * l.vPitch + l.h > H + 0.5) return t('as linhas passam da altura do papel');
  return '';
}

export interface LabelOptions {
  layout: string;
  /** quantas etiquetas já foram usadas na primeira folha */
  skip: number;
  /** quantos QSOs, no máximo, do mesmo indicativo numa etiqueta */
  perLabel: number;
  /** ajuste fino da impressora (mm, positivo = direita/baixo) */
  dx: number;
  dy: number;
  /** linha de baixo: vazio escolhe "PSE QSL TNX" ou "TNX QSL" sozinho */
  footer: string;
  /** desenha a borda de cada etiqueta (para conferir o alinhamento numa folha comum) */
  border: boolean;
  /** coluna MHz no lugar da banda */
  showFreq: boolean;
  /** coluna RST */
  showRst: boolean;
}

export const defaultLabelOptions: LabelOptions = {
  layout: 'pimaco-a4356',
  skip: 0,
  perLabel: 3,
  dx: 0,
  dy: 0,
  footer: '',
  border: false,
  showFreq: false,
  showRst: true,
};

/** Quantos QSOs cabem na altura da etiqueta (cabeçalho, títulos e rodapé ocupam ~13 mm). */
export function maxRowsFor(l: LabelLayout): number {
  return Math.max(1, Math.floor((l.h - 13) / 3.6));
}

/** O indicativo usado no QSO (PR8EP/P…); sem ele gravado, o da estação ativa. */
export const ownCall = (q: Qso, active = '') => (q.stationCall?.trim() || active).toUpperCase();

/** Junta os QSOs do mesmo indicativo, do mesmo QSL via e feitos com o mesmo indicativo nosso, em grupos de até `per`. */
export function groupForLabels(qsos: Qso[], per: number, active = ''): Qso[][] {
  const by = new Map<string, Qso[]>();
  for (const q of [...qsos].sort((a, b) => a.call.localeCompare(b.call) || a.start.localeCompare(b.start))) {
    const k = `${q.call}|${qslVia(q)}|${ownCall(q, active)}`;
    (by.get(k) ?? by.set(k, []).get(k)!).push(q);
  }
  const out: Qso[][] = [];
  // campo vazio ou 0 na tela: sem o mínimo de 1, o laço não acaba e o programa trava
  per = Math.max(1, Math.floor(per) || 1);
  for (const list of by.values()) for (let i = 0; i < list.length; i += per) out.push(list.slice(i, i + per));
  return out;
}

export const qslVia = (q: Qso) => (q.extra?.QSL_VIA ?? '').trim().toUpperCase();

/** "2026-12-08T13:05:00Z" → "08 DEC 2026" (o jeito de cartão QSL, que todo mundo lê). */
export function qslDate(iso: string): string {
  const m = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
  return `${iso.slice(8, 10)} ${m[Number(iso.slice(5, 7)) - 1] ?? '???'} ${iso.slice(0, 4)}`;
}

export const qslTime = (iso: string) => iso.slice(11, 13) + iso.slice(14, 16);

export const qslMode = (q: Qso) => (q.mode === 'SSB' || q.mode === 'CW' ? q.mode : q.submode || q.mode);

export const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/** Frase do rodapé: pede cartão se ainda não recebeu, agradece se já recebeu. */
export function footerFor(group: Qso[], custom: string): string {
  if (custom.trim()) return custom.trim();
  return group.every((q) => q.qslRcvd === 'Y') ? 'TNX QSL · 73' : 'PSE QSL TNX · 73';
}

/** Só o RST gravado: sem ele vai um traço, nunca um 59 inventado. */
function rstOf(q: Qso) {
  return q.rstSent?.trim() || '—';
}

export function labelsHtml(qsos: Qso[], station: Station, o: LabelOptions, layouts: LabelLayout[] = allLayouts()): string {
  const l = layouts.find((x) => x.id === o.layout) ?? LABEL_LAYOUTS[0];
  const showRst = o.showRst !== false;
  const band = (q: Qso) => (o.showFreq && q.freq ? fmtMhz(q.freq) : q.band.toUpperCase());
  const per = Math.max(1, Math.min(o.perLabel, maxRowsFor(l)));
  const groups = groupForLabels(qsos, per, station.call);
  // folha com colunas ou linhas em branco (sendo editada): sem o mínimo de 1 seriam infinitas páginas
  const perPage = Math.max(1, Math.floor(l.cols * l.rows) || 1);
  const skip = Math.max(0, Math.min(perPage - 1, Math.floor(o.skip)));
  const slots = groups.length + skip;
  const pages = Math.max(1, Math.ceil(slots / perPage));
  const small = l.h < 30;
  const out: string[] = [];
  for (let p = 0; p < pages; p++) {
    const cells: string[] = [];
    for (let i = 0; i < perPage; i++) {
      const g = groups[p * perPage + i - skip];
      if (!g) continue;
      const cols = Math.max(1, l.cols || 1);
      const c = i % cols;
      const r = Math.floor(i / cols);
      const via = qslVia(g[0]);
      const rows = g
        .map(
          (q) =>
            `<tr><td>${qslDate(q.start)}</td><td>${qslTime(q.start)}</td><td>${esc(band(q))}</td><td>${esc(qslMode(q))}</td>${showRst ? `<td>${esc(rstOf(q))}</td>` : ''}</tr>`,
        )
        .join('');
      cells.push(
        `<div class="lb" style="left:${(l.left + c * l.hPitch + o.dx).toFixed(2)}mm;top:${(l.top + r * l.vPitch + o.dy).toFixed(2)}mm;width:${l.w}mm;height:${l.h}mm">` +
          `<div class="to"><span>To: <b>${esc(g[0].call)}</b></span>${via ? `<span class="via">via ${esc(via)}</span>` : ''}</div>` +
          `<table><tr><th>DATE</th><th>UTC</th><th>${o.showFreq ? 'MHz' : 'BAND'}</th><th>MODE</th>${showRst ? '<th>RST</th>' : ''}</tr>${rows}</table>` +
          `<div class="ft"><span>${esc(footerFor(g, o.footer))}</span><span>de ${esc(ownCall(g[0], station.call))}</span></div></div>`,
      );
    }
    out.push(`<section class="pg">${cells.join('')}</section>`);
  }
  const size = l.page === 'A4' ? '210mm 297mm' : '215.9mm 279.4mm';
  return page(
    `@page{size:${size};margin:0}
    .pg{position:relative;width:${l.page === 'A4' ? '210mm;height:297mm' : '215.9mm;height:279.4mm'};page-break-after:always;overflow:hidden}
    .pg:last-child{page-break-after:auto}
    .lb{position:absolute;box-sizing:border-box;padding:${small ? '1.2mm 2.2mm' : '2.5mm 3mm'};display:flex;flex-direction:column;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:#000;${o.border ? 'outline:0.2mm dashed #999;' : ''}}
    .to{display:flex;justify-content:space-between;align-items:baseline;font-size:${small ? '8.5pt' : '10pt'}}
    .to b{font-size:${small ? '11pt' : '13pt'};letter-spacing:.3mm}
    .via{font-size:7.5pt;font-weight:bold}
    table{border-collapse:collapse;width:100%;margin-top:${small ? '0.4mm' : '1.2mm'};font-size:${small ? '6.6pt' : '7.6pt'};font-family:'Courier New',monospace}
    th{font-family:Arial,sans-serif;font-size:${small ? '5.4pt' : '6pt'};text-align:left;border-bottom:0.2mm solid #000}
    td,th{padding:0 0.6mm;white-space:nowrap}
    .ft{margin-top:auto;display:flex;justify-content:space-between;font-size:${small ? '6.4pt' : '7.2pt'};font-weight:bold}`,
    out.join(''),
  );
}

// ---------- cartão QSL ----------

export interface CardDesign {
  /** imagem de fundo (data URL); vazio usa o fundo padrão */
  bg: string;
  callColor: string;
  textColor: string;
  /** linhas do lado esquerdo de cima (nome, QTH, grid...) */
  lines: string;
  /** canto do quadro com os dados do QSO */
  box: 'br' | 'bl' | 'tr' | 'tl';
  /** escurecer o fundo atrás do quadro (0–100) */
  boxShade: number;
  message: string;
  /** 'a4' = 3 cartões numa folha A4 (com marcas de corte); 'card' = um por página 140 × 90 mm */
  paper: 'a4' | 'card';
  /** Designer: fonte e tamanho (pt) do indicativo e das linhas, e deslocamento (mm) de cada bloco */
  font: string;
  callSize: number;
  linesSize: number;
  callDx: number;
  callDy: number;
  linesDx: number;
  linesDy: number;
  boxDx: number;
  boxDy: number;
}

export const CARD_FONTS: [string, string][] = [
  ["'Arial Black',Arial,sans-serif", 'Arial Black'],
  ["Impact,'Arial Narrow',sans-serif", 'Impact'],
  ["Georgia,'Times New Roman',serif", 'Georgia'],
  ["'Segoe UI',Arial,sans-serif", 'Segoe UI'],
  ["'Courier New',monospace", 'Courier New'],
  ["'Comic Sans MS',cursive", 'Comic Sans'],
];

export function defaultCard(st: Station): CardDesign {
  return {
    bg: '',
    callColor: '#ffae00',
    textColor: '#ffffff',
    lines: [
      st.name,
      ...(addressLines(st).length ? addressLines(st) : [st.qth]),
      [st.grid ? `Grid ${st.grid}` : '', st.cqz ? `CQ ${st.cqz}` : '', st.ituz ? `ITU ${st.ituz}` : ''].filter(Boolean).join(' · '),
    ]
      .filter(Boolean)
      .join('\n'),
    box: 'br',
    boxShade: 70,
    message: 'Thanks for the QSO · 73!',
    paper: 'a4',
    font: CARD_FONTS[0][0],
    callSize: 34,
    linesSize: 9,
    callDx: 0,
    callDy: 0,
    linesDx: 0,
    linesDy: 0,
    boxDx: 0,
    boxDy: 0,
  };
}

const mv = (dx = 0, dy = 0) => (dx || dy ? `transform:translate(${Number(dx) || 0}mm,${Number(dy) || 0}mm);` : '');

/** Cartão padrão: 140 × 90 mm (o tamanho comum de QSL). */
export const CARD_W = 140;
export const CARD_H = 90;

function cardHtml(g: Qso[], st: Station, d: CardDesign): string {
  const pos = { br: 'right:4mm;bottom:4mm', bl: 'left:4mm;bottom:4mm', tr: 'right:4mm;top:4mm', tl: 'left:4mm;top:4mm' }[d.box];
  const callPos = d.box[0] === 't' ? 'bottom:5mm' : 'top:4mm';
  const linesPos = d.box[0] === 't' ? 'bottom:22mm' : 'top:21mm';
  const side = d.box[1] === 'r' ? 'left:5mm' : 'right:5mm;text-align:right';
  const via = qslVia(g[0]);
  const rows = g
    .map(
      (q) =>
        `<tr><td>${qslDate(q.start)}</td><td>${qslTime(q.start)}</td><td>${esc(q.freq ? fmtMhz(q.freq) : q.band.toUpperCase())}</td><td>${esc(qslMode(q))}</td><td>${esc(rstOf(q))}</td><td>${q.qslRcvd === 'Y' ? 'TNX' : 'PSE'}</td></tr>`,
    )
    .join('');
  const shade = Math.max(0, Math.min(100, d.boxShade)) / 100;
  const bg = d.bg
    ? `<img class="bg" src="${d.bg}" alt="" />`
    : `<div class="bg def"></div>`;
  return (
    `<div class="card">${bg}` +
    `<div class="call" style="${callPos};${side};color:${esc(d.callColor)};${mv(d.callDx, d.callDy)}${d.font ? `font-family:${esc(d.font)};` : ''}${d.callSize ? `font-size:${Number(d.callSize)}pt;` : ''}">${esc(ownCall(g[0], st.call))}</div>` +
    `<div class="lines" style="${linesPos};${side};color:${esc(d.textColor)};${mv(d.linesDx, d.linesDy)}${d.linesSize ? `font-size:${Number(d.linesSize)}pt;` : ''}">${d.lines
      .split('\n')
      .filter((x) => x.trim())
      .map((x) => `<div>${esc(x)}</div>`)
      .join('')}</div>` +
    `<div class="box" style="${pos};background:rgba(0,0,0,${shade});${mv(d.boxDx, d.boxDy)}">` +
    `<div class="to">To Radio <b>${esc(g[0].call)}</b>${via ? ` <span>via ${esc(via)}</span>` : ''}</div>` +
    `<table><tr><th>DATE</th><th>UTC</th><th>${g.some((q) => q.freq) ? 'MHz' : 'BAND'}</th><th>MODE</th><th>RST</th><th>QSL</th></tr>${rows}</table>` +
    `<div class="msg">${esc(d.message)}</div></div></div>`
  );
}

export function cardsHtml(qsos: Qso[], st: Station, d: CardDesign): string {
  const groups = groupForLabels(qsos, 4, st.call);
  const cards = groups.map((g) => cardHtml(g, st, d));
  let body: string;
  let pageCss: string;
  if (d.paper === 'card') {
    pageCss = `@page{size:${CARD_W}mm ${CARD_H}mm;margin:0} .sheet{page-break-after:always} .sheet:last-child{page-break-after:auto}`;
    body = cards.map((c) => `<section class="sheet one">${c}</section>`).join('');
  } else {
    // 3 cartões em pé numa A4, centralizados, com marcas de corte
    pageCss = `@page{size:210mm 297mm;margin:0}
      .sheet{width:210mm;height:297mm;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6mm;page-break-after:always}
      .sheet:last-child{page-break-after:auto}
      .sheet .card{outline:0.2mm dashed #bbb;outline-offset:1mm}`;
    const pages: string[] = [];
    for (let i = 0; i < cards.length; i += 3) pages.push(`<section class="sheet">${cards.slice(i, i + 3).join('')}</section>`);
    body = pages.join('');
  }
  return page(
    `${pageCss}
    .card{position:relative;width:${CARD_W}mm;height:${CARD_H}mm;overflow:hidden;font-family:'Segoe UI',Arial,sans-serif;background:#0b1a30}
    .bg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
    .bg.def{background:radial-gradient(ellipse at 25% 20%,#1e3a5f 0%,#0b1a30 55%,#050b16 100%)}
    .call{position:absolute;font-family:'Arial Black',Arial,sans-serif;font-weight:900;font-size:34pt;letter-spacing:1mm;line-height:1;text-shadow:0 0.6mm 2mm rgba(0,0,0,.7)}
    .lines{position:absolute;font-size:9pt;line-height:1.35;text-shadow:0 0.3mm 1.2mm rgba(0,0,0,.8)}
    .box{position:absolute;color:#fff;padding:2mm 2.6mm;border-radius:1.6mm;min-width:70mm}
    .box .to{font-size:8.5pt}
    .box .to b{font-size:12pt;letter-spacing:.4mm}
    .box .to span{font-size:7.5pt}
    .box table{border-collapse:collapse;margin-top:1mm;font-size:7.4pt;font-family:'Courier New',monospace;width:100%}
    .box th{font-family:Arial,sans-serif;font-size:6pt;text-align:left;border-bottom:0.2mm solid rgba(255,255,255,.7)}
    .box td,.box th{padding:0.2mm 1mm;white-space:nowrap}
    .box .msg{margin-top:1mm;font-size:7.4pt;font-style:italic}`,
    body,
  );
}

export function page(css: string, body: string): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>ZuluLog QSL</title><style>
    *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
    html,body{margin:0;padding:0;background:#fff}
    ${css}</style></head><body>${body}</body></html>`;
}

/** Chave onde a página a imprimir espera a janela de impressão abrir. */
export const PRINT_KEY = 'zululog.print';

/**
 * Abre a impressão do Windows (dá para escolher "Microsoft Print to PDF").
 * No programa instalado abre uma janela própria com a prévia e o botão Imprimir — o print() do
 * WebView2 é assíncrono e não funciona num quadro escondido. No navegador usa um quadro na página.
 */
export async function printHtml(html: string, title = 'ZuluLog — Imprimir'): Promise<void> {
  if (isTauri()) {
    // IndexedDB: no localStorage só cabem uns 5 milhões de letras (logbook grande, cartões com foto)
    await listPut(PRINT_KEY, html);
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('abrir_janela', { label: 'imprimir', title, width: 980, height: 820, recriar: true });
    return;
  }
  return new Promise((resolve) => {
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-10000px;top:0;width:900px;height:1200px;border:0';
    document.body.appendChild(f);
    f.onload = () => {
      const w = f.contentWindow!;
      const imgs = [...w.document.images];
      Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r))))).then(() => {
        w.focus();
        w.print();
        // a janela de impressão pode ser assíncrona: só tira o quadro bem depois
        setTimeout(() => f.remove(), 120_000);
        resolve();
      });
    };
    f.srcdoc = html;
  });
}

/** Página da janela "imprimir": mostra o que vai sair no papel, com Imprimir e Fechar (sem aparecer na impressão). */
export async function showPrintPage(): Promise<void> {
  const html = (await listGet<string>(PRINT_KEY).catch(() => undefined)) ?? `<p>${t('Nada para imprimir.')}</p>`;
  document.open();
  document.write(html);
  document.close();
  const css = document.createElement('style');
  css.textContent = `
    @media screen{html{background:#5b6472}body{margin:72px auto 24px!important;background:#fff;box-shadow:0 4px 24px #0006;width:fit-content;min-width:140mm}}
    @media print{.zl-bar{display:none!important}}
    .zl-bar{position:fixed;top:0;left:0;right:0;z-index:99;display:flex;gap:10px;align-items:center;padding:8px 14px;background:#0f2138;color:#e6eef9;font:14px 'Segoe UI',sans-serif;box-shadow:0 2px 8px #0008}
    .zl-bar button{font:inherit;padding:6px 16px;border-radius:6px;border:1px solid #2a4b78;background:#142a48;color:#e6eef9;cursor:pointer}
    .zl-bar button.p{background:#2563eb;border-color:#2563eb;font-weight:600}
    .zl-bar span{margin-left:auto;color:#8fa6c6;font-size:12px}`;
  document.head.appendChild(css);
  const bar = document.createElement('div');
  bar.className = 'zl-bar';
  bar.innerHTML = `<button class="p" id="zl-print">${t('Imprimir / PDF')}</button><button id="zl-close">${t('Fechar')}</button><span>${t('Para PDF, escolha "Microsoft Print to PDF" como impressora. Margens: Nenhuma; escala 100%.')}</span>`;
  document.body.appendChild(bar);
  // janela de impressão do Windows (escolher impressora); se não der, a do navegador
  const doPrint = async () => {
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('imprimir_dialogo');
    } catch (e) {
      console.warn('imprimir_dialogo', e);
      window.print();
    }
  };
  document.getElementById('zl-print')!.addEventListener('click', () => void doPrint());
  document.getElementById('zl-close')!.addEventListener('click', async () => {
    const { getCurrentWindow } = await import('@tauri-apps/api/window');
    await getCurrentWindow().close();
  });
  // abre a impressão sozinho quando as imagens carregarem
  const imgs = [...document.images];
  void Promise.all(imgs.map((i) => (i.complete ? null : new Promise((r) => (i.onload = i.onerror = r))))).then(() => setTimeout(() => void doPrint(), 400));
}

/** Lê uma imagem e reduz para no máximo 1654 × 1063 px (140 × 90 mm a 300 dpi), em JPEG. */
export async function loadCardImage(file: Blob): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error(t('Não consegui abrir a imagem.')));
      i.src = url;
    });
    const s = Math.min(1, 1654 / img.width, 1063 / img.height);
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * s);
    c.height = Math.round(img.height * s);
    c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---------- quais QSOs ----------

export type PaperFilter = 'pedidos' | 'recebidos' | 'pendentes' | 'todos';

/** pedidos: QSL_SENT R/Q · recebidos: cartão chegou e não respondi · pendentes: nada enviado ainda */
export function paperFilter(q: Qso, f: PaperFilter): boolean {
  const s = (q.qslSent ?? '').toUpperCase();
  if (f === 'pedidos') return s === 'R' || s === 'Q';
  if (f === 'recebidos') return q.qslRcvd === 'Y' && s !== 'Y';
  if (f === 'pendentes') return s !== 'Y' && s !== 'I';
  return true;
}

/** Marca como cartão enviado hoje (QSL_SENT=Y e QSL_SDATE). */
export function markSent(q: Qso, today = new Date()): Qso {
  const d = today.toISOString().slice(0, 10).replace(/-/g, '');
  return { ...q, qslSent: 'Y', extra: { ...q.extra, QSL_SDATE: d } };
}
