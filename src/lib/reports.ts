/**
 * Relatórios para o papel: o logbook impresso e o relatório de um diploma (a lista dos QSOs que
 * comprovam cada item, como pedem a ARRL, a CQ e a RSGB). Tudo em HTML com medidas em milímetros,
 * impresso pela janela de impressão do QSL Manager.
 */
import { confirmedBy, findAward, itemResolver, type AwardDef, type AwardId, type ConfirmBy } from './awards';
import { fmtMhz } from './bands';
import { ownCalls } from './entity';
import { esc, page, qslMode } from './qslprint';
import type { Entity, Qso, Station } from './types';

// ---------- logbook

export interface LogbookOptions {
  /** 'a4p' = A4 em pé; 'a4l' = A4 deitada (cabe nome e QTH) */
  paper: 'a4p' | 'a4l';
  title: string;
  /** mostrar nome/QTH/comentário (só na deitada) */
  wide: boolean;
}

const ROWS_PER_PAGE = { a4p: 46, a4l: 30 };

function confText(q: Qso): string {
  const c: string[] = [];
  if (q.qslRcvd === 'Y') c.push('Q');
  if (q.lotwRcvd === 'Y') c.push('L');
  if (q.eqslRcvd === 'Y') c.push('E');
  return c.join('');
}

/** Folhas do logbook: cabeçalho com a estação, linhas numeradas, rodapé com a página. */
export function logbookHtml(qsos: Qso[], st: Station, o: LogbookOptions): string {
  const per = ROWS_PER_PAGE[o.paper];
  const wide = o.paper === 'a4l' && o.wide;
  const pages: string[] = [];
  // QSOs de mais de um indicativo próprio: cada linha diz de qual
  const multi = ownCalls(qsos).length > 1;
  const total = Math.max(1, Math.ceil(qsos.length / per));
  const head =
    `<tr><th>#</th><th>DATA</th><th>UTC</th><th>INDICATIVO</th>${multi ? '<th>ESTAÇÃO</th>' : ''}<th>MHz</th><th>BANDA</th><th>MODO</th><th>RST ↑</th><th>RST ↓</th>` +
    (wide ? `<th>NOME</th><th>QTH</th><th>PAÍS</th><th>OBS.</th>` : `<th>PAÍS</th>`) +
    `<th>QSL</th></tr>`;
  for (let p = 0; p < total; p++) {
    const rows = qsos
      .slice(p * per, (p + 1) * per)
      .map((q, i) => {
        const n = p * per + i + 1;
        return (
          `<tr><td class="n">${n}</td><td>${q.start.slice(8, 10)}/${q.start.slice(5, 7)}/${q.start.slice(0, 4)}</td><td>${q.start.slice(11, 16)}</td>` +
          `<td class="c">${esc(q.call)}</td>${multi ? `<td>${esc(q.stationCall ?? '')}</td>` : ''}<td>${fmtMhz(q.freq)}</td><td>${esc(q.band)}</td><td>${esc(qslMode(q))}</td>` +
          `<td>${esc(q.rstSent ?? '')}</td><td>${esc(q.rstRcvd ?? '')}</td>` +
          (wide
            ? `<td>${esc(q.name ?? '')}</td><td>${esc(q.qth ?? '')}</td><td>${esc(q.country ?? '')}</td><td>${esc(q.comment ?? '')}</td>`
            : `<td>${esc(q.country ?? '')}</td>`) +
          `<td>${confText(q)}</td></tr>`
        );
      })
      .join('');
    pages.push(
      `<section class="pg"><div class="hd"><b>${esc(o.title || `Logbook ${st.call}`)}</b><span>${esc(st.call)} · ${esc(st.name)} · ${esc(st.grid)}</span></div>` +
        `<table>${head}${rows}</table>` +
        `<div class="ft"><span>ZuluLog · QSL: Q = cartão, L = LoTW, E = eQSL</span><span>${p + 1} / ${total}</span></div></section>`,
    );
  }
  const land = o.paper === 'a4l';
  const W = land ? 297 : 210;
  const H = land ? 210 : 297;
  return page(
    `@page{size:${W}mm ${H}mm;margin:0}
    .pg{width:${W}mm;height:${H}mm;box-sizing:border-box;padding:10mm 10mm 8mm;display:flex;flex-direction:column;page-break-after:always;font-family:Arial,Helvetica,sans-serif;color:#000}
    .pg:last-child{page-break-after:auto}
    .hd{display:flex;justify-content:space-between;align-items:baseline;border-bottom:0.4mm solid #000;padding-bottom:1.5mm;margin-bottom:2mm}
    .hd b{font-size:14pt}
    .hd span{font-size:9pt}
    table{border-collapse:collapse;width:100%;font-size:${land ? '8pt' : '7.6pt'}}
    th{font-size:6.6pt;text-align:left;background:#eee;border-bottom:0.3mm solid #000}
    td,th{padding:0.6mm 1mm;white-space:nowrap;overflow:hidden;max-width:45mm;text-overflow:ellipsis}
    tr:nth-child(odd) td{background:#f7f7f7}
    td.c{font-weight:bold;font-family:'Courier New',monospace;font-size:${land ? '8.6pt' : '8.2pt'}}
    td.n{color:#666}
    .ft{margin-top:auto;display:flex;justify-content:space-between;font-size:7pt;color:#444;border-top:0.2mm solid #999;padding-top:1mm}`,
    pages.join(''),
  );
}

// ---------- relatório de diploma

export interface AwardReportRow {
  key: string;
  label: string;
  /** QSO escolhido para comprovar (o confirmado mais antigo; senão o primeiro trabalhado) */
  qso: Qso;
  confirmed: boolean;
  /** por onde confirmou: LoTW, QSL, eQSL */
  via: string;
}

function viaOf(q: Qso, by: ConfirmBy): string {
  if (by.worked) return 'log';
  if (by.lotw && q.lotwRcvd === 'Y') return 'LoTW';
  if (by.qsl && q.qslRcvd === 'Y') return 'QSL';
  if (by.eqsl && q.eqslRcvd === 'Y') return 'eQSL';
  return '';
}

/**
 * Uma linha por item do diploma (país, zona, estado...). Prefere o QSO confirmado pelo LoTW,
 * depois pelo cartão, depois eQSL; entre os iguais, o mais antigo.
 * `band` e `group` limitam a uma banda ou a um grupo de modo (diploma por banda/modo).
 */
export function awardReport(
  d: AwardId | AwardDef,
  log: Qso[],
  by: ConfirmBy,
  onlyConfirmed: boolean,
  band = '',
  modeIs?: (q: Qso) => boolean,
  refs?: Map<string, string>,
  entities: Entity[] = [],
): AwardReportRow[] {
  const def = typeof d === 'string' ? findAward(d)! : d;
  const rank = (q: Qso) => (by.lotw && q.lotwRcvd === 'Y' ? 0 : by.qsl && q.qslRcvd === 'Y' ? 1 : by.eqsl && q.eqslRcvd === 'Y' ? 2 : 9);
  const best = new Map<string, AwardReportRow>();
  const itemsFor = itemResolver(def, log, entities, refs);
  for (const q of log) {
    if (band && (def.bandOf ? def.bandOf(q) : q.band) !== band) continue;
    if (modeIs && !modeIs(q)) continue;
    for (const it of itemsFor(q)) {
      const cur = best.get(it.key);
      const better = !cur || rank(q) < rank(cur.qso) || (rank(q) === rank(cur.qso) && q.start < cur.qso.start);
      if (better) best.set(it.key, { key: it.key, label: it.label, qso: q, confirmed: confirmedBy(q, by), via: viaOf(q, by) });
    }
  }
  const byLabel = def.id === 'waz' || def.id === 'dxcc' || def.id === 'dxccsat';
  return [...best.values()]
    .filter((r) => !onlyConfirmed || r.confirmed)
    .sort((a, b) => (byLabel ? a.label.localeCompare(b.label) : a.key.localeCompare(b.key)));
}

const csvCell = (v: unknown) => {
  const s = String(v ?? '');
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV com ponto e vírgula (abre direto no Excel em português). */
export function awardReportCsv(rows: AwardReportRow[]): string {
  const head = ['Item', 'Código', 'Indicativo', 'Data', 'UTC', 'Banda', 'Modo', 'Confirmado', 'Por', 'Estação'];
  const lines = rows.map((r) =>
    [r.label, r.key, r.qso.call, r.qso.start.slice(0, 10), r.qso.start.slice(11, 16), r.qso.band, qslMode(r.qso), r.confirmed ? 'S' : 'N', r.via, r.qso.stationCall ?? ''].map(csvCell).join(';'),
  );
  return '﻿' + [head.join(';'), ...lines].join('\r\n') + '\r\n';
}

export function awardReportHtml(d: AwardId | AwardDef, rows: AwardReportRow[], st: Station, subtitle: string): string {
  const name = typeof d === 'string' ? (findAward(d)?.name ?? d.toUpperCase()) : d.name;
  const conf = rows.filter((r) => r.confirmed).length;
  const own = ownCalls(rows.map((r) => r.qso));
  const multi = own.length > 1 || (own.length === 1 && own[0] !== st.call.toUpperCase());
  const body = rows
    .map(
      (r, i) =>
        `<tr><td class="n">${i + 1}</td><td>${esc(r.label)}</td><td>${esc(r.key)}</td><td class="c">${esc(r.qso.call)}</td>${multi ? `<td>${esc(r.qso.stationCall ?? '')}</td>` : ''}<td>${r.qso.start.slice(0, 10)}</td><td>${r.qso.start.slice(11, 16)}</td><td>${esc(r.qso.band)}</td><td>${esc(qslMode(r.qso))}</td><td>${r.confirmed ? esc(r.via) : '—'}</td></tr>`,
    )
    .join('');
  return page(
    `@page{size:210mm 297mm;margin:12mm 10mm}
    body{font-family:Arial,Helvetica,sans-serif;color:#000}
    h1{font-size:15pt;margin:0 0 1mm}
    .sub{font-size:9pt;margin-bottom:4mm}
    table{border-collapse:collapse;width:100%;font-size:8pt}
    thead{display:table-header-group}
    th{font-size:7pt;text-align:left;background:#eee;border-bottom:0.3mm solid #000}
    td,th{padding:0.7mm 1.2mm;white-space:nowrap}
    tr:nth-child(even) td{background:#f6f6f6}
    td.c{font-weight:bold;font-family:'Courier New',monospace}
    td.n{color:#666}
    .tot{margin-top:3mm;font-size:9pt}`,
    `<h1>${esc(name)} — ${esc(st.call)}</h1><div class="sub">${esc(st.name)} · ${esc(st.grid)} · ${esc(subtitle)} · ${new Date().toISOString().slice(0, 10)}</div>` +
      `<table><thead><tr><th>#</th><th>ITEM</th><th>CÓDIGO</th><th>INDICATIVO</th>${multi ? '<th>ESTAÇÃO</th>' : ''}<th>DATA</th><th>UTC</th><th>BANDA</th><th>MODO</th><th>CONFIRMAÇÃO</th></tr></thead><tbody>${body}</tbody></table>` +
      `<div class="tot">${rows.length} itens · ${conf} confirmados · gerado pelo ZuluLog</div>`,
  );
}
