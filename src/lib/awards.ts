import { LOCALE, t } from './i18n';
/** Diplomas: DXCC, WAZ, WAS, WAC, WPX e IOTA, por banda, com trabalhado e confirmado. */
import { MATRIX_BANDS, modeGroup } from './bands';
import type { Entity, Qso } from './types';

export type AwardId = 'dxcc' | 'waz' | 'was' | 'wac' | 'wpx' | 'iota';

export interface ConfirmBy {
  lotw: boolean;
  qsl: boolean;
  eqsl: boolean;
}

export interface AwardDef {
  id: AwardId;
  name: string;
  /** Quantos existem (para mostrar o que falta); 0 = sem lista fechada. */
  total: number;
  /** Confirmações aceitas pelo diploma por padrão. */
  confirm: ConfirmBy;
  /** Meta do diploma básico. */
  goal: number;
  hint: string;
}

export const AWARDS: AwardDef[] = [
  { id: 'dxcc', name: 'DXCC', total: 340, confirm: { lotw: true, qsl: true, eqsl: false }, goal: 100, hint: t('ARRL: 100 entidades confirmadas (LoTW ou QSL de papel)') },
  { id: 'waz', name: 'WAZ', total: 40, confirm: { lotw: true, qsl: true, eqsl: true }, goal: 40, hint: t('CQ: as 40 zonas CQ') },
  { id: 'was', name: 'WAS', total: 50, confirm: { lotw: true, qsl: true, eqsl: false }, goal: 50, hint: t('ARRL: os 50 estados dos EUA') },
  { id: 'wac', name: 'WAC', total: 6, confirm: { lotw: true, qsl: true, eqsl: true }, goal: 6, hint: t('IARU: os 6 continentes') },
  { id: 'wpx', name: 'WPX', total: 0, confirm: { lotw: true, qsl: true, eqsl: true }, goal: 300, hint: t('CQ: 300 prefixos confirmados') },
  { id: 'iota', name: 'IOTA', total: 0, confirm: { lotw: true, qsl: true, eqsl: false }, goal: 100, hint: t('RSGB: 100 grupos de ilhas (campo IOTA do QSO)') },
];

export const US_STATES: [string, string][] = [
  ['AL', t('Alabama')], ['AK', t('Alaska')], ['AZ', t('Arizona')], ['AR', t('Arkansas')], ['CA', t('California')], ['CO', t('Colorado')],
  ['CT', t('Connecticut')], ['DE', t('Delaware')], ['FL', t('Florida')], ['GA', t('Georgia')], ['HI', t('Hawaii')], ['ID', t('Idaho')],
  ['IL', t('Illinois')], ['IN', t('Indiana')], ['IA', t('Iowa')], ['KS', t('Kansas')], ['KY', t('Kentucky')], ['LA', t('Louisiana')],
  ['ME', t('Maine')], ['MD', t('Maryland')], ['MA', t('Massachusetts')], ['MI', t('Michigan')], ['MN', t('Minnesota')], ['MS', t('Mississippi')],
  ['MO', t('Missouri')], ['MT', t('Montana')], ['NE', t('Nebraska')], ['NV', t('Nevada')], ['NH', t('New Hampshire')], ['NJ', t('New Jersey')],
  ['NM', t('New Mexico')], ['NY', t('New York')], ['NC', t('North Carolina')], ['ND', t('North Dakota')], ['OH', t('Ohio')], ['OK', t('Oklahoma')],
  ['OR', t('Oregon')], ['PA', t('Pennsylvania')], ['RI', t('Rhode Island')], ['SC', t('South Carolina')], ['SD', t('South Dakota')],
  ['TN', t('Tennessee')], ['TX', t('Texas')], ['UT', t('Utah')], ['VT', t('Vermont')], ['VA', t('Virginia')], ['WA', t('Washington')],
  ['WV', t('West Virginia')], ['WI', t('Wisconsin')], ['WY', t('Wyoming')],
];

export const CONTINENTS: [string, string][] = [
  ['AF', t('África')], ['AS', t('Ásia')], ['EU', t('Europa')], ['NA', t('América do Norte')], ['OC', t('Oceania')], ['SA', t('América do Sul')],
];

/** DXCC dos EUA continental, Alasca e Havaí (contam para o WAS). */
const US_DXCC = new Set([291, 6, 110]);

const PORTABLE = new Set(['P', 'M', 'MM', 'AM', 'QRP', 'A', 'B', 'LH', 'R', 'J']);

/** Prefixo WPX do indicativo (regras do CQ WPX, simplificadas). */
export function wpxPrefix(call: string): string | undefined {
  let c = call.trim().toUpperCase();
  if (!c) return undefined;
  const parts = c.split('/').filter(Boolean);
  let digit: string | undefined;
  // tira /P, /M... e guarda /1 (troca o número da área)
  while (parts.length > 1) {
    const last = parts[parts.length - 1];
    if (PORTABLE.has(last)) parts.pop();
    else if (/^\d$/.test(last)) {
      digit = last;
      parts.pop();
    } else break;
  }
  if (parts.length === 2) {
    // PREFIXO/INDICATIVO: o menor é o prefixo
    const [a, b] = parts;
    const pre = a.length <= b.length ? a : b;
    return /\d$/.test(pre) ? pre : /\d/.test(pre) ? pre : pre + '0';
  }
  c = parts[0];
  // o prefixo vai até o último número antes do sufixo: 3DA0XX → 3DA0, PR8EP → PR8
  const m = /^(.*\d)[A-Z]*$/.exec(c);
  let pre = m ? m[1] : c.slice(0, 2) + '0';
  if (digit) pre = pre.replace(/\d+$/, '') + digit;
  return pre;
}

export interface AwardItem {
  key: string;
  label: string;
  /** banda → 'W' trabalhado, 'C' confirmado */
  bands: Record<string, 'W' | 'C'>;
  /** por grupo de modo */
  modes: Record<'PHONE' | 'CW' | 'DIGI', 'W' | 'C' | undefined>;
  status: 'none' | 'W' | 'C';
  qsos: number;
}

export function confirmedBy(q: Qso, by: ConfirmBy): boolean {
  return (by.lotw && q.lotwRcvd === 'Y') || (by.qsl && q.qslRcvd === 'Y') || (by.eqsl && q.eqslRcvd === 'Y');
}

/** Chave e nome do item do diploma para um QSO (ou nada, se o QSO não conta). */
export function itemOf(id: AwardId, q: Qso): { key: string; label: string } | undefined {
  switch (id) {
    case 'dxcc':
      if (q.dxcc) return { key: String(q.dxcc), label: q.country ?? `DXCC ${q.dxcc}` };
      return q.country ? { key: q.country.toUpperCase(), label: q.country } : undefined;
    case 'waz':
      return q.cqz ? { key: String(q.cqz), label: t('Zona {0}', q.cqz) } : undefined;
    case 'was': {
      const st = (q.extra?.STATE ?? '').toUpperCase().trim();
      if (!st || (q.dxcc && !US_DXCC.has(q.dxcc))) return undefined;
      const s = US_STATES.find(([c]) => c === st);
      return s ? { key: s[0], label: s[1] } : undefined;
    }
    case 'wac': {
      const c = CONTINENTS.find(([k]) => k === q.cont);
      return c ? { key: c[0], label: c[1] } : undefined;
    }
    case 'wpx': {
      const p = wpxPrefix(q.call);
      return p ? { key: p, label: p } : undefined;
    }
    case 'iota': {
      const i = (q.extra?.IOTA ?? '').toUpperCase().trim();
      return /^[A-Z]{2}-\d{3}$/.test(i) ? { key: i, label: i } : undefined;
    }
  }
}

/** Todos os itens do diploma (os que faltam também, quando a lista é fechada). */
export function computeAward(id: AwardId, log: Qso[], by: ConfirmBy, entities: Entity[] = []): AwardItem[] {
  const items = new Map<string, AwardItem>();
  const blank = (key: string, label: string): AwardItem => ({
    key,
    label,
    bands: {},
    modes: { PHONE: undefined, CW: undefined, DIGI: undefined },
    status: 'none',
    qsos: 0,
  });
  if (id === 'dxcc') for (const e of entities) if (e.dxcc && !e.waeOnly) items.set(String(e.dxcc), blank(String(e.dxcc), e.name));
  if (id === 'waz') for (let z = 1; z <= 40; z++) items.set(String(z), blank(String(z), t('Zona {0}', z)));
  if (id === 'was') for (const [k, n] of US_STATES) items.set(k, blank(k, n));
  if (id === 'wac') for (const [k, n] of CONTINENTS) items.set(k, blank(k, n));

  for (const q of log) {
    const it = itemOf(id, q);
    if (!it) continue;
    let a = items.get(it.key);
    if (!a) items.set(it.key, (a = blank(it.key, it.label)));
    const st = confirmedBy(q, by) ? 'C' : 'W';
    a.qsos++;
    if (a.status !== 'C') a.status = st;
    if (MATRIX_BANDS.includes(q.band) && a.bands[q.band] !== 'C') a.bands[q.band] = st;
    const g = modeGroup(q.mode);
    if (a.modes[g] !== 'C') a.modes[g] = st;
  }
  return [...items.values()].sort((x, y) =>
    id === 'waz' ? Number(x.key) - Number(y.key) : x.label.localeCompare(y.label, LOCALE),
  );
}

export function awardTotals(items: AwardItem[]): { worked: number; confirmed: number; perBand: Record<string, { w: number; c: number }> } {
  const perBand: Record<string, { w: number; c: number }> = {};
  for (const b of MATRIX_BANDS) perBand[b] = { w: 0, c: 0 };
  let worked = 0;
  let confirmed = 0;
  for (const it of items) {
    if (it.status !== 'none') worked++;
    if (it.status === 'C') confirmed++;
    for (const [b, v] of Object.entries(it.bands)) {
      perBand[b].w++;
      if (v === 'C') perBand[b].c++;
    }
  }
  return { worked, confirmed, perBand };
}
