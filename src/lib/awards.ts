import { LOCALE, t } from './i18n';
/**
 * Diplomas, por banda, com trabalhado e confirmado:
 *  - fixos: DXCC, WAZ, WAS, WAC, WPX, IOTA;
 *  - por referência: POTA, SOTA, WWFF (lista oficial baixada opcional) e condados dos EUA (USA-CA);
 *  - VUCC: grids de 4 letras em 6 m para cima e satélite;
 *  - os que o usuário cria (customawards.ts) usam a mesma definição.
 */
import { MATRIX_BANDS, modeGroup } from './bands';
import { entityKeys, isSat } from './entity';
import type { Entity, Qso } from './types';
import type { RefListId } from './reflists';

export { isSat };

/** Id do diploma: os fixos abaixo ou 'u:xxxx' dos criados pelo usuário. */
export type AwardId = string;

export interface ConfirmBy {
  lotw: boolean;
  qsl: boolean;
  eqsl: boolean;
  /** Basta o QSO (POTA, SOTA, WWFF: vale o log do ativador, sem QSL). */
  worked?: boolean;
}

export interface AwardItemRef {
  key: string;
  label: string;
}

export interface AwardDef {
  id: AwardId;
  name: string;
  /** Quantos existem quando não há lista fechada (para mostrar "de N"); 0 = não se sabe. */
  total: number;
  /** Confirmações aceitas pelo diploma por padrão. */
  confirm: ConfirmBy;
  /** Meta do diploma básico. */
  goal: number;
  /** Meta de cada banda, quando o diploma é por banda (VUCC): não se somam bandas. */
  bandGoals?: Record<string, number>;
  hint: string;
  /** Título da 1ª coluna. */
  column: string;
  /** Texto quando não há nada. */
  empty: string;
  /** Colunas de banda (padrão: HF + 6 m + 2 m). */
  bands?: string[];
  /** Coluna de banda do QSO (padrão: a banda). */
  bandOf?: (q: Qso) => string;
  /** Itens que o QSO conta (um QSO pode contar mais de um: parque duplo, grid de canto). */
  items: (q: Qso) => AwardItemRef[];
  /** Lista fechada (aparecem também os que faltam). */
  all?: (entities: Entity[]) => [string, string][];
  /** Ordem das linhas. */
  sort?: 'label' | 'key' | 'number';
  /** Lista oficial baixável (reflists.ts). */
  refList?: RefListId;
  /** Diploma criado pelo usuário. */
  custom?: boolean;
}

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

/** DXCC dos EUA continental, Alasca e Havaí (contam para o WAS e o USA-CA). */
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

// ---------------------------------------------------------------- referências (POTA, SOTA, WWFF)

/** Valores de um campo que pode ter vários separados por vírgula (POTA_REF="US-0001,US-0002"). */
export function splitRefs(v: string | undefined): string[] {
  return (v ?? '')
    .split(/[,;\s]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

const REF_RE = {
  POTA: /^[A-Z0-9]{1,4}-\d{4,5}$/,
  SOTA: /^[A-Z0-9]{1,4}\/[A-Z]{2}-\d{3}$/,
  WWFF: /^[A-Z0-9]{1,4}FF-\d{4}$/,
};

/** Referências do QSO para POTA/SOTA/WWFF: campo próprio (POTA_REF…) ou SIG + SIG_INFO. */
export function qsoRefs(q: Qso, prog: 'POTA' | 'SOTA' | 'WWFF'): string[] {
  const out = new Set<string>();
  for (const r of splitRefs(q.extra?.[`${prog}_REF`])) {
    const ref = prog === 'POTA' ? r.replace(/@.*$/, '') : r; // POTA: "US-0001@US-ME"
    if (REF_RE[prog].test(ref)) out.add(ref);
  }
  if ((q.extra?.SIG ?? '').trim().toUpperCase() === prog)
    for (const r of splitRefs(q.extra?.SIG_INFO)) {
      const ref = r.replace(/@.*$/, '');
      if (REF_RE[prog].test(ref)) out.add(ref);
    }
  return [...out];
}

/** Condado do QSO no formato do ADIF (CNTY = "CA,Los Angeles"), só para os EUA. */
export function countyOf(q: Qso): AwardItemRef | undefined {
  const c = (q.extra?.CNTY ?? '').trim();
  if (!c || (q.dxcc && !US_DXCC.has(q.dxcc))) return undefined;
  const m = /^([A-Za-z]{2})\s*,\s*(.+)$/.exec(c);
  if (!m) return undefined;
  const st = m[1].toUpperCase();
  const name = m[2].trim().replace(/\s+/g, ' ');
  return { key: `${st},${name.toUpperCase()}`, label: `${name}, ${st}` };
}

// ---------------------------------------------------------------- VUCC (grids)

/** Bandas do VUCC (6 m para cima) e o satélite, que conta à parte. */
export const VUCC_BANDS = ['6m', '4m', '2m', '1.25m', '70cm', '33cm', '23cm', '13cm', '9cm', '6cm', '3cm', '1.25cm', '6mm', '4mm', '2.5mm', '2mm', '1mm', 'SAT'];

/** Grids que cada banda pede (regra 4 do VUCC da ARRL). Os 4 m não têm diploma. */
export const VUCC_GOALS: Record<string, number> = {
  '6m': 100, '2m': 100, SAT: 100, '1.25m': 50, '70cm': 50, '33cm': 25, '23cm': 25, '13cm': 10,
  '9cm': 5, '6cm': 5, '3cm': 5, '1.25cm': 5, '6mm': 5, '4mm': 5, '2.5mm': 5, '2mm': 5, '1mm': 5,
};

/** Grids de 4 letras do QSO: o do DX e os de VUCC_GRIDS (estação em linha ou canto de grid). */
export function qsoGrids(q: Qso): string[] {
  const out = new Set<string>();
  const add = (g: string) => {
    const s = g.trim().toUpperCase().slice(0, 4);
    if (/^[A-R]{2}\d{2}$/.test(s)) out.add(s);
  };
  if (q.grid) add(q.grid);
  for (const g of (q.extra?.VUCC_GRIDS ?? '').split(/[,;\s]+/)) if (g) add(g);
  return [...out];
}

const vuccBand = (q: Qso) => (isSat(q) ? 'SAT' : q.band);

export interface GridCell {
  grid: string;
  status: 'W' | 'C';
  qsos: number;
  calls: string[];
}

/** Grids trabalhados/confirmados para o mapa; `only` escolhe os QSOs (banda, satélite…). */
export function gridsWorked(log: Qso[], by: ConfirmBy, only?: (q: Qso) => boolean): Map<string, GridCell> {
  const m = new Map<string, GridCell>();
  for (const q of log) {
    if (only && !only(q)) continue;
    const st = confirmedBy(q, by) ? 'C' : 'W';
    for (const g of qsoGrids(q)) {
      let c = m.get(g);
      if (!c) m.set(g, (c = { grid: g, status: st, qsos: 0, calls: [] }));
      c.qsos++;
      if (st === 'C') c.status = 'C';
      if (c.calls.length < 6 && !c.calls.includes(q.call)) c.calls.push(q.call);
    }
  }
  return m;
}

// ---------------------------------------------------------------- os diplomas que já vêm no Papa Yankee Logger

/** A entidade do QSO; computeAward junta número e nome da mesma entidade. */
const entityItem = (q: Qso): AwardItemRef[] =>
  q.dxcc ? [{ key: String(q.dxcc), label: q.country ?? `DXCC ${q.dxcc}` }] : q.country ? [{ key: q.country.trim().toUpperCase(), label: q.country }] : [];

const one = (r: AwardItemRef | undefined): AwardItemRef[] => (r ? [r] : []);

export const AWARDS: AwardDef[] = [
  {
    id: 'dxcc', name: 'DXCC', total: 340, confirm: { lotw: true, qsl: true, eqsl: false }, goal: 100,
    hint: t('ARRL: 100 entidades confirmadas (LoTW ou QSL de papel); satélite conta à parte'), column: t('Entidade'), empty: t('Nada para mostrar.'),
    items: (q) => (isSat(q) ? [] : entityItem(q)),
    all: (ents) => ents.filter((e) => e.dxcc && !e.waeOnly).map((e) => [String(e.dxcc), e.name]),
  },
  {
    id: 'dxccsat', name: t('DXCC Satélite'), total: 0, confirm: { lotw: true, qsl: true, eqsl: false }, goal: 100,
    hint: t('ARRL: 100 entidades confirmadas só por satélite'), column: t('Entidade'), empty: t('Nenhum QSO por satélite (PROP_MODE = SAT).'),
    bands: ['SAT'], bandOf: () => 'SAT',
    items: (q) => (isSat(q) ? entityItem(q) : []),
  },
  {
    id: 'waz', name: 'WAZ', total: 40, confirm: { lotw: true, qsl: true, eqsl: true }, goal: 40,
    hint: t('CQ: as 40 zonas CQ'), column: t('Zona'), empty: t('Nada para mostrar.'), sort: 'number',
    items: (q) => (q.cqz ? [{ key: String(q.cqz), label: t('Zona {0}', q.cqz) }] : []),
    all: () => Array.from({ length: 40 }, (_, i) => [String(i + 1), t('Zona {0}', i + 1)]),
  },
  {
    id: 'was', name: 'WAS', total: 50, confirm: { lotw: true, qsl: true, eqsl: false }, goal: 50,
    hint: t('ARRL: os 50 estados dos EUA'), column: t('Estado'),
    empty: t('Nenhum QSO com estado dos EUA. O estado vem do ADIF (campo STATE) ou do QRZ.com ao gravar.'),
    items: (q) => {
      const st = (q.extra?.STATE ?? '').toUpperCase().trim();
      if (!st || (q.dxcc && !US_DXCC.has(q.dxcc))) return [];
      const s = US_STATES.find(([c]) => c === st);
      return s ? [{ key: s[0], label: s[1] }] : [];
    },
    all: () => US_STATES,
  },
  {
    id: 'wac', name: 'WAC', total: 6, confirm: { lotw: true, qsl: true, eqsl: true }, goal: 6,
    hint: t('IARU: os 6 continentes'), column: t('Continente'), empty: t('Nada para mostrar.'),
    items: (q) => one(CONTINENTS.filter(([k]) => k === q.cont).map(([key, label]) => ({ key, label }))[0]),
    all: () => CONTINENTS,
  },
  {
    id: 'wpx', name: 'WPX', total: 0, confirm: { lotw: true, qsl: true, eqsl: true }, goal: 300,
    hint: t('CQ: 300 prefixos confirmados'), column: t('Prefixo'), empty: t('Nada para mostrar.'), sort: 'key',
    items: (q) => {
      const p = wpxPrefix(q.call);
      return p ? [{ key: p, label: p }] : [];
    },
  },
  {
    id: 'iota', name: 'IOTA', total: 0, confirm: { lotw: true, qsl: true, eqsl: false }, goal: 100,
    hint: t('RSGB: 100 grupos de ilhas (campo IOTA do QSO)'), column: t('Grupo'), empty: t('Nenhum QSO com o campo IOTA.'), sort: 'key', refList: 'iota',
    items: (q) => {
      const i = (q.extra?.IOTA ?? '').toUpperCase().trim();
      return /^[A-Z]{2}-\d{3}$/.test(i) ? [{ key: i, label: i }] : [];
    },
  },
  {
    id: 'pota', name: 'POTA', total: 0, confirm: { lotw: false, qsl: false, eqsl: false, worked: true }, goal: 10,
    hint: t('Parks on the Air: parques trabalhados (vale o log do ativador; 10, 25, 50…)'), column: t('Parque'),
    empty: t('Nenhum QSO com parque POTA. A referência vem do campo POTA_REF (ou SIG = POTA e SIG_INFO).'), sort: 'key', refList: 'pota',
    items: (q) => qsoRefs(q, 'POTA').map((r) => ({ key: r, label: r })),
  },
  {
    id: 'sota', name: 'SOTA', total: 0, confirm: { lotw: false, qsl: false, eqsl: false, worked: true }, goal: 100,
    hint: t('Summits on the Air: cumes trabalhados (caçador; vale o log do ativador)'), column: t('Cume'),
    empty: t('Nenhum QSO com cume SOTA. A referência vem do campo SOTA_REF (ou SIG = SOTA e SIG_INFO).'), sort: 'key', refList: 'sota',
    items: (q) => qsoRefs(q, 'SOTA').map((r) => ({ key: r, label: r })),
  },
  {
    id: 'wwff', name: 'WWFF', total: 0, confirm: { lotw: false, qsl: false, eqsl: false, worked: true }, goal: 44,
    hint: t('World Wide Flora & Fauna: 44 referências para o 1º diploma de caçador'), column: t('Referência'),
    empty: t('Nenhum QSO com referência WWFF. Ela vem do campo WWFF_REF (ou SIG = WWFF e SIG_INFO).'), sort: 'key', refList: 'wwff',
    items: (q) => qsoRefs(q, 'WWFF').map((r) => ({ key: r, label: r })),
  },
  {
    id: 'usaca', name: 'USA-CA', total: 3077, confirm: { lotw: true, qsl: true, eqsl: false }, goal: 500,
    hint: t('CQ USA-CA: condados dos EUA (500 para o 1º diploma, 3.077 ao todo)'), column: t('Condado'),
    empty: t('Nenhum QSO com condado dos EUA. Ele vem do campo CNTY do ADIF ("CA,Los Angeles"), do LoTW ou do QRZ.com.'),
    items: (q) => one(countyOf(q)),
  },
  {
    id: 'vucc', name: 'VUCC', total: 0, confirm: { lotw: true, qsl: true, eqsl: false }, goal: 100,
    hint: t('ARRL VUCC: grids confirmados numa banda só. 100 em 6 m, 2 m ou satélite; 50 em 1,25 m e 70 cm; 25 em 33 e 23 cm; 10 em 13 cm; 5 daí para cima'), column: 'Grid',
    empty: t('Nenhum QSO com grid em 6 m para cima ou por satélite.'), sort: 'key', bands: VUCC_BANDS, bandOf: vuccBand, bandGoals: VUCC_GOALS,
    items: (q) => (VUCC_BANDS.includes(vuccBand(q)) ? qsoGrids(q).map((g) => ({ key: g, label: g })) : []),
  },
];

export const findAward = (id: AwardId, extra: AwardDef[] = []): AwardDef | undefined =>
  AWARDS.find((a) => a.id === id) ?? extra.find((a) => a.id === id);

const asDef = (d: AwardId | AwardDef): AwardDef => (typeof d === 'string' ? findAward(d)! : d);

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
  return !!by.worked || (by.lotw && q.lotwRcvd === 'Y') || (by.qsl && q.qslRcvd === 'Y') || (by.eqsl && q.eqslRcvd === 'Y');
}

/** Itens que o QSO conta no diploma. Com a lista oficial, POTA "K-0001" vira "US-0001" e o nome aparece. */
export function itemsOf(d: AwardId | AwardDef, q: Qso, refs?: Map<string, string>): AwardItemRef[] {
  const def = asDef(d);
  const its = def.items(q);
  if (!refs?.size) return its;
  return its.map((it) => {
    let key = it.key;
    if (!refs.has(key) && def.id === 'pota' && key.startsWith('K-') && refs.has('US-' + key.slice(2))) key = 'US-' + key.slice(2);
    const name = refs.get(key);
    return { key, label: name ? `${key} · ${name}` : it.label };
  });
}

/** O primeiro item do QSO (compatibilidade). */
export function itemOf(d: AwardId | AwardDef, q: Qso): AwardItemRef | undefined {
  return itemsOf(d, q)[0];
}

/**
 * O mesmo, com a entidade DXCC resolvida pelo log inteiro: "BRAZIL" sem número e o DXCC 108 são um item só.
 */
export function itemResolver(d: AwardId | AwardDef, log: Qso[], entities: Entity[] = [], refs?: Map<string, string>): (q: Qso) => AwardItemRef[] {
  const def = asDef(d);
  if (def.id !== 'dxcc' && def.id !== 'dxccsat') return (q) => itemsOf(def, q, refs);
  const key = entityKeys(log, entities);
  return (q) => def.items(q).map((it) => ({ key: key(q), label: it.label })).filter((it) => it.key);
}

export const awardBands = (d: AwardId | AwardDef) => asDef(d).bands ?? MATRIX_BANDS;

/**
 * Todos os itens do diploma (os que faltam também, quando a lista é fechada ou foi baixada).
 * `refs` = lista oficial (código → nome), quando houver.
 */
export function computeAward(d: AwardId | AwardDef, log: Qso[], by: ConfirmBy, entities: Entity[] = [], refs?: Map<string, string>): AwardItem[] {
  const def = asDef(d);
  const bands = awardBands(def);
  const items = new Map<string, AwardItem>();
  const blank = (key: string, label: string): AwardItem => ({
    key,
    label,
    bands: {},
    modes: { PHONE: undefined, CW: undefined, DIGI: undefined },
    status: 'none',
    qsos: 0,
  });
  if (def.all) for (const [k, n] of def.all(entities)) items.set(k, blank(k, n));
  if (refs) for (const [k, n] of refs) items.set(k, blank(k, n ? `${k} · ${n}` : k));

  const itemsFor = itemResolver(def, log, entities, refs);
  for (const q of log) {
    const its = itemsFor(q);
    if (!its.length) continue;
    const st = confirmedBy(q, by) ? 'C' : 'W';
    const band = def.bandOf ? def.bandOf(q) : q.band;
    const g = modeGroup(q.mode);
    for (const it of its) {
      let a = items.get(it.key);
      if (!a) items.set(it.key, (a = blank(it.key, it.label)));
      a.qsos++;
      if (a.status !== 'C') a.status = st;
      if (bands.includes(band) && a.bands[band] !== 'C') a.bands[band] = st;
      if (a.modes[g] !== 'C') a.modes[g] = st;
    }
  }
  const list = [...items.values()];
  if (def.sort === 'number') return list.sort((x, y) => Number(x.key) - Number(y.key));
  if (def.sort === 'key') return list.sort((x, y) => (x.key < y.key ? -1 : x.key > y.key ? 1 : 0));
  return list.sort((x, y) => x.label.localeCompare(y.label, LOCALE));
}

/** O diploma tem lista fechada (mostra "de N" e os que faltam)? */
export const isClosed = (def: AwardDef, refs?: Map<string, string>) => !!def.all || !!refs?.size;

/** Quanto falta: no total ou, no diploma por banda, na banda mais adiantada. */
export function awardProgress(def: AwardDef, tot: { confirmed: number; perBand: Record<string, { c: number }> }): { have: number; goal: number; band: string; pct: number } {
  const out = (have: number, goal: number, band: string) => ({ have, goal, band, pct: Math.min(100, (have / Math.max(1, goal)) * 100) });
  if (!def.bandGoals) return out(tot.confirmed, def.goal, '');
  let best = out(0, def.goal, '');
  for (const [b, goal] of Object.entries(def.bandGoals)) {
    const p = out(tot.perBand[b]?.c ?? 0, goal, b);
    if (p.have && (!best.band || p.have / p.goal > best.have / best.goal)) best = p;
  }
  return best;
}

export function awardTotals(
  items: AwardItem[],
  bands: string[] = MATRIX_BANDS,
): { worked: number; confirmed: number; perBand: Record<string, { w: number; c: number }> } {
  const perBand: Record<string, { w: number; c: number }> = {};
  for (const b of bands) perBand[b] = { w: 0, c: 0 };
  let worked = 0;
  let confirmed = 0;
  for (const it of items) {
    if (it.status !== 'none') worked++;
    if (it.status === 'C') confirmed++;
    for (const [b, v] of Object.entries(it.bands)) {
      if (!perBand[b]) continue;
      perBand[b].w++;
      if (v === 'C') perBand[b].c++;
    }
  }
  return { worked, confirmed, perBand };
}
