/** "Já trabalhado / confirmado" por país, banda e modo, como o quadro do Logger32. */
import type { CallInfo, Qso } from './types';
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

export interface Matrix {
  cells: Record<string, Record<Group, Cell>>;
  /** Situação da entidade inteira. */
  entity: Cell;
  qsos: number;
}

export function entityMatrix(log: Qso[], info: Pick<CallInfo, 'dxcc' | 'name'>): Matrix {
  const cells: Record<string, Record<Group, Cell>> = {};
  for (const b of MATRIX_BANDS) cells[b] = { PHONE: 'none', CW: 'none', DIGI: 'none' };
  let entity: Cell = 'none';
  let n = 0;
  for (const q of log) {
    if (!sameEntity(q, info)) continue;
    n++;
    const st: Cell = isConfirmed(q) ? 'confirmed' : 'worked';
    if (entity !== 'confirmed') entity = st === 'confirmed' ? 'confirmed' : 'worked';
    const row = cells[q.band];
    if (!row) continue;
    const g = modeGroup(q.mode);
    if (row[g] !== 'confirmed') row[g] = st;
  }
  return { cells, entity, qsos: n };
}

export type Alert = 'NEW_ONE' | 'NEW_BAND' | 'NEW_MODE' | 'NEW_SLOT' | 'WORKED' | 'CONFIRMED';

/** O que esse contato vale agora: país novo, banda nova, modo novo... */
export function alertFor(m: Matrix, band: string, mode: string): Alert {
  if (m.entity === 'none') return 'NEW_ONE';
  const g = modeGroup(mode);
  const row = m.cells[band];
  const bandWorked = row ? GROUPS.some((x) => row[x] !== 'none') : true;
  const modeWorked = Object.values(m.cells).some((r) => r[g] !== 'none');
  if (row && !bandWorked) return 'NEW_BAND';
  if (!modeWorked) return 'NEW_MODE';
  if (row && row[g] === 'none') return 'NEW_SLOT';
  if (row && row[g] === 'confirmed') return 'CONFIRMED';
  return 'WORKED';
}

export interface Totals {
  qsos: number;
  dxccWorked: number;
  dxccConfirmed: number;
}

export function totals(log: Qso[]): Totals {
  const worked = new Set<string>();
  const conf = new Set<string>();
  for (const q of log) {
    const k = q.dxcc ? `#${q.dxcc}` : norm(q.country);
    if (!k) continue;
    worked.add(k);
    if (isConfirmed(q)) conf.add(k);
  }
  return { qsos: log.length, dxccWorked: worked.size, dxccConfirmed: conf.size };
}

const EMPTY: Matrix = (() => {
  const cells: Record<string, Record<Group, Cell>> = {};
  for (const b of MATRIX_BANDS) cells[b] = { PHONE: 'none', CW: 'none', DIGI: 'none' };
  return { cells, entity: 'none', qsos: 0 };
})();

/**
 * Quadro de todas as entidades de uma vez (para colorir os spots sem varrer o log a cada um).
 * Chave: "#<dxcc>" e também o nome do país.
 */
export function matrixIndex(log: Qso[]): (info: Pick<CallInfo, 'dxcc' | 'name'>) => Matrix {
  const byKey = new Map<string, Matrix>();
  const get = (k: string) => {
    let m = byKey.get(k);
    if (!m) {
      const cells: Record<string, Record<Group, Cell>> = {};
      for (const b of MATRIX_BANDS) cells[b] = { PHONE: 'none', CW: 'none', DIGI: 'none' };
      m = { cells, entity: 'none', qsos: 0 };
      byKey.set(k, m);
    }
    return m;
  };
  for (const q of log) {
    const keys = [q.dxcc ? `#${q.dxcc}` : '', norm(q.country)].filter(Boolean);
    const st: Cell = isConfirmed(q) ? 'confirmed' : 'worked';
    for (const k of keys) {
      const m = get(k);
      m.qsos++;
      if (m.entity !== 'confirmed') m.entity = st === 'confirmed' ? 'confirmed' : 'worked';
      const row = m.cells[q.band];
      if (!row) continue;
      const g = modeGroup(q.mode);
      if (row[g] !== 'confirmed') row[g] = st;
    }
  }
  return (info) => (info.dxcc ? byKey.get(`#${info.dxcc}`) : undefined) ?? byKey.get(norm(info.name)) ?? EMPTY;
}
