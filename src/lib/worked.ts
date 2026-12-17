/** "Já trabalhado / confirmado" por país, banda e modo, como o quadro do Logger32. */
import type { CallInfo, Entity, Qso } from './types';
import { entityKeys, isSat } from './entity';
import { MATRIX_BANDS, modeGroup } from './bands';
import { t } from './i18n';

export type Cell = 'none' | 'worked' | 'confirmed';
export const GROUPS = ['PHONE', 'CW', 'DIGI'] as const;
export type Group = (typeof GROUPS)[number];

/** QSO confirmado para DXCC: LoTW ou QSL de papel. */
export function isConfirmed(q: Qso): boolean {
  return q.lotwRcvd === 'Y' || q.qslRcvd === 'Y';
}

function norm(s: string | undefined): string {
  return (s ?? '').trim().toUpperCase();
}

/** O QSO é da mesma entidade? Pelo número DXCC quando os dois têm; senão pelo nome. */
export function sameEntity(q: Qso, info: Pick<CallInfo, 'dxcc' | 'name'>): boolean {
  if (info.dxcc && q.dxcc) return info.dxcc === q.dxcc;
  return !!q.country && norm(q.country) === norm(info.name);
}

const noModes = (): Record<Group, boolean> => ({ PHONE: false, CW: false, DIGI: false });

export interface Matrix {
  cells: Record<string, Record<Group, Cell>>;
  /** Situação da entidade inteira. */
  entity: Cell;
  qsos: number;
  /** Modos trabalhados em qualquer banda, inclusive as que não têm coluna (70 cm…). */
  modes: Record<Group, boolean>;
}

export function entityMatrix(log: Qso[], info: Pick<CallInfo, 'dxcc' | 'name'>): Matrix {
  const cells: Record<string, Record<Group, Cell>> = {};
  for (const b of MATRIX_BANDS) cells[b] = { PHONE: 'none', CW: 'none', DIGI: 'none' };
  let entity: Cell = 'none';
  let n = 0;
  const modes = noModes();
  for (const q of log) {
    if (!sameEntity(q, info)) continue;
    n++;
    if (isSat(q)) continue; // satélite não conta no DXCC comum: continua sendo país novo
    const st: Cell = isConfirmed(q) ? 'confirmed' : 'worked';
    if (entity !== 'confirmed') entity = st === 'confirmed' ? 'confirmed' : 'worked';
    const g = modeGroup(q.mode);
    modes[g] = true;
    const row = cells[q.band];
    if (!row) continue;
    if (row[g] !== 'confirmed') row[g] = st;
  }
  return { cells, entity, qsos: n, modes };
}

export type Alert = 'NEW_ONE' | 'NEW_BAND' | 'NEW_MODE' | 'NEW_SLOT' | 'WORKED' | 'CONFIRMED';

/** O que esse contato vale agora: país novo, banda nova, modo novo... */
export function alertFor(m: Matrix, band: string, mode: string): Alert {
  if (m.entity === 'none') return 'NEW_ONE';
  const g = modeGroup(mode);
  const row = m.cells[band];
  const bandWorked = row ? GROUPS.some((x) => row[x] !== 'none') : true;
  if (row && !bandWorked) return 'NEW_BAND';
  if (!m.modes[g]) return 'NEW_MODE';
  if (row && row[g] === 'none') return 'NEW_SLOT';
  if (row && row[g] === 'confirmed') return 'CONFIRMED';
  return 'WORKED';
}

export interface Totals {
  qsos: number;
  dxccWorked: number;
  dxccConfirmed: number;
}

export function totals(log: Qso[], entities: Entity[] = []): Totals {
  const key = entityKeys(log, entities);
  const worked = new Set<string>();
  const conf = new Set<string>();
  for (const q of log) {
    const k = key(q);
    if (!k || isSat(q)) continue;
    worked.add(k);
    if (isConfirmed(q)) conf.add(k);
  }
  return { qsos: log.length, dxccWorked: worked.size, dxccConfirmed: conf.size };
}

const EMPTY: Matrix = (() => {
  const cells: Record<string, Record<Group, Cell>> = {};
  for (const b of MATRIX_BANDS) cells[b] = { PHONE: 'none', CW: 'none', DIGI: 'none' };
  return { cells, entity: 'none', qsos: 0, modes: noModes() };
})();

/**
 * Quadro de todas as entidades de uma vez (para colorir os spots sem varrer o log a cada um).
 * Cada QSO entra uma vez: no número DXCC ou, sem número, no nome; a consulta junta os dois.
 */
export function matrixIndex(log: Qso[]): (info: Pick<CallInfo, 'dxcc' | 'name'>) => Matrix {
  const byKey = new Map<string, Matrix>();
  const get = (k: string) => {
    let m = byKey.get(k);
    if (!m) {
      const cells: Record<string, Record<Group, Cell>> = {};
      for (const b of MATRIX_BANDS) cells[b] = { PHONE: 'none', CW: 'none', DIGI: 'none' };
      m = { cells, entity: 'none', qsos: 0, modes: noModes() };
      byKey.set(k, m);
    }
    return m;
  };
  for (const q of log) {
    const k = q.dxcc ? `#${q.dxcc}` : norm(q.country);
    if (!k) continue;
    const st: Cell = isConfirmed(q) ? 'confirmed' : 'worked';
    const m = get(k);
    m.qsos++;
    if (isSat(q)) continue;
    if (m.entity !== 'confirmed') m.entity = st;
    const g = modeGroup(q.mode);
    m.modes[g] = true;
    const row = m.cells[q.band];
    if (!row) continue;
    if (row[g] !== 'confirmed') row[g] = st;
  }
  const merged = new Map<string, Matrix>();
  return (info) => {
    const a = info.dxcc ? byKey.get(`#${info.dxcc}`) : undefined;
    const b = byKey.get(norm(info.name));
    if (!a || !b) return a ?? b ?? EMPTY;
    const id = `#${info.dxcc}|${norm(info.name)}`;
    let m = merged.get(id);
    if (!m) merged.set(id, (m = join(a, b)));
    return m;
  };
}

const best = (a: Cell, b: Cell): Cell => (a === 'confirmed' || b === 'confirmed' ? 'confirmed' : a === 'worked' || b === 'worked' ? 'worked' : 'none');
function join(a: Matrix, b: Matrix): Matrix {
  const cells: Matrix['cells'] = {};
  for (const band of MATRIX_BANDS) cells[band] = { PHONE: 'none', CW: 'none', DIGI: 'none' };
  for (const band of MATRIX_BANDS) for (const g of GROUPS) cells[band][g] = best(a.cells[band][g], b.cells[band][g]);
  const modes = noModes();
  for (const g of GROUPS) modes[g] = a.modes[g] || b.modes[g];
  return { cells, entity: best(a.entity, b.entity), qsos: a.qsos + b.qsos, modes };
}

// ---------------------------------------------------------------- tela clássica

export type QslService = 'QSL' | 'EQSL' | 'LOTW' | 'QRZCOM';
export const QSL_SERVICES: QslService[] = ['QSL', 'EQSL', 'LOTW', 'QRZCOM'];

function confirmedBy(q: Qso, s: QslService): boolean {
  if (s === 'QSL') return q.qslRcvd === 'Y';
  if (s === 'EQSL') return q.eqslRcvd === 'Y';
  if (s === 'LOTW') return q.lotwRcvd === 'Y';
  return (q.extra.QRZCOM_QSO_DOWNLOAD_STATUS ?? '').toUpperCase() === 'Y';
}

/** Situação de uma confirmação: do país (ou da banda/modo) e do próprio indicativo. */
export type QslCells = Record<'country' | 'band' | 'mode', Record<QslService, { entity: Cell; call: Cell }>>;

/**
 * Quadro de confirmações do painel de estatísticas: para o país, para o país nesta banda e
 * para o país neste modo, se já foi confirmado por QSL de papel, eQSL, LoTW ou QRZ.com —
 * e o mesmo só com o indicativo digitado.
 */
export function qslCells(log: Qso[], info: Pick<CallInfo, 'dxcc' | 'name'>, call: string, band: string, mode: string): QslCells {
  const g = modeGroup(mode);
  const scopes = {
    country: (_q: Qso) => true,
    band: (q: Qso) => q.band === band,
    mode: (q: Qso) => modeGroup(q.mode) === g,
  };
  const out = {} as QslCells;
  for (const [name, fits] of Object.entries(scopes) as [keyof QslCells, (q: Qso) => boolean][]) {
    const row = {} as Record<QslService, { entity: Cell; call: Cell }>;
    for (const s of QSL_SERVICES) row[s] = { entity: 'none', call: 'none' };
    for (const q of log) {
      if (!sameEntity(q, info) || !fits(q)) continue;
      const mine = q.call === call;
      for (const s of QSL_SERVICES) {
        const st: Cell = confirmedBy(q, s) ? 'confirmed' : 'worked';
        const c = row[s];
        if (c.entity !== 'confirmed') c.entity = st;
        if (mine && c.call !== 'confirmed') c.call = st;
      }
    }
    out[name] = row;
  }
  return out;
}

/** Os QSOs com esta estação que têm confirmação: "LoTW 20m FT8"… Vazio = nenhum dela (o país pode estar confirmado por outra). */
export function callConfirmations(log: Qso[], call: string): string[] {
  const NAME: Record<QslService, string> = { QSL: 'QSL', EQSL: 'eQSL', LOTW: 'LoTW', QRZCOM: 'QRZ' };
  const out = new Set<string>();
  for (const q of log) {
    if (q.call !== call) continue;
    for (const s of QSL_SERVICES) if (confirmedBy(q, s)) out.add(`${NAME[s]} ${q.band} ${q.mode}`);
  }
  return [...out];
}

/** Bandas × PH/CW/DIG só do indicativo (não do país). */
export function callMatrix(log: Qso[], call: string): Record<string, Record<Group, Cell>> {
  const cells: Record<string, Record<Group, Cell>> = {};
  for (const q of log) {
    if (q.call !== call) continue;
    const row = (cells[q.band] ??= { PHONE: 'none', CW: 'none', DIGI: 'none' });
    const g = modeGroup(q.mode);
    if (row[g] !== 'confirmed') row[g] = isConfirmed(q) ? 'confirmed' : 'worked';
  }
  return cells;
}

/** Quadrado de 4 letras (GI85) que nunca apareceu no log; na mesma banda, quando `band` vem. */
export function isNewGrid(log: Qso[], grid: string, band?: string): boolean {
  const g = grid.trim().slice(0, 4).toUpperCase();
  if (g.length < 4) return false;
  return !log.some((q) => (q.grid ?? '').slice(0, 4).toUpperCase() === g && (!band || q.band === band));
}
