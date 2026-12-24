/**
 * Agenda de expedições: o feed público "Announced DX Operations" (ADXO), mantido por Bill Feidt, NG3K. Aqui só a leitura
 * do texto; quem baixa e guarda é o agenda.svelte.ts. Cada item traz
 * "Dec 14, 2026-Jan 1, 2027 -- St Helena -- ZD7LC -- QSL: LoTW -- Source: TDDX (Oct 26, 2026) -- By ZR6LC fm IOTA AF022; …".
 */
import type { CallInfo, Entity } from './types';
import { entityKey } from './needed';

export const ADXO_URL = 'https://www.ng3k.com/adxo.xml';
export const ADXO_PAGE = 'https://www.ng3k.com/Misc/adxo.html';

export interface Expedition {
  /** AAAA-MM-DD, os dois dias entram */
  from: string;
  to: string;
  country: string;
  /** o da lista: pode ser só o prefixo ("VK9") */
  call: string;
  qsl: string;
  info: string;
  link: string;
  /** incluída pelo operador, fora da lista baixada */
  mine?: boolean;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function iso(mon: string, day: string, year: number): string | undefined {
  const m = MONTHS.indexOf(mon.slice(0, 3).toLowerCase());
  const d = Number(day);
  if (m < 0) return undefined;
  const t = new Date(Date.UTC(year, m, d));
  return t.getUTCMonth() === m && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : undefined;
}

/** "Dec 17-26, 2026", "Nov 8-Dec 29, 2026", "Nov 26, 2026-Jan 6, 2027" ou um dia só. */
export function parseDates(s: string): { from: string; to: string } | undefined {
  const m = /^([A-Za-z]{3,9})\s+(\d{1,2})(?:,\s*(\d{4}))?(?:\s*[-–]\s*(?:([A-Za-z]{3,9})\s+)?(\d{1,2})(?:,\s*(\d{4}))?)?$/.exec(s.trim());
  if (!m) return undefined;
  const [, m1, d1, y1, m2, d2, y2] = m;
  const last = Number(y2 ?? y1);
  if (!last) return undefined;
  const to = d2 ? iso(m2 ?? m1, d2, last) : iso(m1, d1, last);
  let from = iso(m1, d1, Number(y1 ?? last));
  // "Dec 30-Jan 3, 2027" sem o ano no começo: começou no ano anterior
  if (from && to && from > to && !y1 && m2) from = iso(m1, d1, last - 1);
  return from && to && from <= to ? { from, to } : undefined;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const plain = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(#x?[0-9a-f]+|\w+);/gi, (all, e: string) => {
      if (e[0] !== '#') return ENT[e.toLowerCase()] ?? all;
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : all;
    })
    .replace(/\s+/g, ' ')
    .trim();

/** Itens do feed, do que começa antes para o que começa depois. O que não dá para entender fica de fora. */
export function parseAdxo(xml: string): Expedition[] {
  const out: Expedition[] = [];
  for (const [, item] of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi)) {
    const tag = (n: string) => plain(new RegExp(`<${n}\\b[^>]*>([\\s\\S]*?)</${n}>`, 'i').exec(item)?.[1] ?? '');
    const p = tag('description').split(/\s+--\s+/);
    const when = parseDates(p[0] ?? '');
    const call = (p[2] ?? '').toUpperCase();
    if (!when || !p[1] || !/^[A-Z0-9/]{1,15}$/.test(call)) continue;
    const link = tag('link');
    out.push({
      ...when,
      country: p[1],
      call,
      qsl: (p.find((x) => /^QSL:/i.test(x)) ?? '').replace(/^QSL:\s*/i, ''),
      // depois da fonte vem o resto, que pode ter "--" no meio
      info: p.slice(p.findIndex((x) => /^Source:/i.test(x)) + 1 || 4).join(' -- '),
      link: /^https?:\/\//i.test(link) ? link : ADXO_PAGE,
    });
  }
  return out.sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to) || a.country.localeCompare(b.country));
}

/** Indicativo inteiro (termina em letra depois do número: C5H), e não só um prefixo (VK9, 3A) nem "100W". */
export const isCall = (s: string) => s.split('/').some((p) => /^(?!\d+[A-Z]+$)[A-Z0-9]*\d[A-Z]{1,5}$/.test(p));
const CALL = '(?:[A-Z0-9]{1,8}/)?[A-Z0-9]{3,8}(?:/[A-Z0-9]{1,8})?(?![A-Za-z0-9/])';
const LIST = new RegExp(`\\b(?:as|using)\\s+(${CALL}(?:(?:,\\s*|\\s+and\\s+|\\s+)${CALL})*)(?=(\\s+as\\b)?)`, 'g');

/**
 * Os indicativos que vão ao ar: o da lista e os do texto ("By OE3GEA as VK9/OE3GEA", "also using 5X1Q", "(T88SM)").
 * Os dos operadores em casa ("By OE3GEA") ficam de fora.
 */
export function callsOf(e: Pick<Expedition, 'call' | 'info'>): string[] {
  const found = [e.call];
  for (const m of e.info.matchAll(LIST)) {
    const l = m[1].split(/[,\s]+/);
    // "K0YA as V47YA and W5RCX as V47RCX": seguido de outro "as", o que vem depois do primeiro é operador
    found.push(...(m[2] ? l.slice(0, 1) : l));
  }
  for (const m of e.info.matchAll(new RegExp(`\\((${CALL})\\)`, 'g'))) found.push(m[1]);
  return [...new Set(found)].filter(isCall);
}

const words = (s: string) =>
  s
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(' ')
    .filter((w) => w && !['is', 'i', 'island', 'islands', 'the', 'of', 'and', 'rep', 'republic'].includes(w))
    .map((w) => (w === 'saint' ? 'st' : w === 'dem' ? 'democratic' : w.length > 4 ? w.replace(/s$/, '') : w))
    .join(' ');

/** País DXCC pelo nome da lista ("Falkland Is", "St Kitts and Nevis"); só quando não há dúvida. */
export function entityByName(name: string, entities: Entity[]): Entity | undefined {
  const n = words(name);
  if (!n) return undefined;
  const dx = entities.filter((e) => e.dxcc && !e.waeOnly);
  const same = dx.filter((e) => words(e.name) === n);
  if (same.length) return same.length === 1 ? same[0] : undefined;
  const near = dx.filter((e) => words(e.name).startsWith(n + ' '));
  return near.length === 1 ? near[0] : undefined;
}

/**
 * O país da expedição. O nome resolve o que o prefixo não diz (VK9 é Cocos, Christmas, Norfolk…); mas a lista às vezes erra
 * o nome ("Palau -- JD1"): se o prefixo é claramente de outro país, vale o indicativo.
 */
export function entityOf(e: Expedition, entities: Entity[], lookup: (call: string) => CallInfo | undefined): Pick<Entity, 'dxcc' | 'name'> | undefined {
  const byName = entityByName(e.country, entities);
  const byCall = lookup(callsOf(e)[0] ?? e.call);
  if (!byName || !byCall || entityKey(byName) === entityKey(byCall)) return byName ?? byCall;
  // TO e TX servem a vários países franceses: aí só o nome sabe
  return /^T[OX]\d/.test(e.call) || byName.prefix.slice(0, 2) === e.call.slice(0, 2) ? byName : byCall;
}

export type When = 'now' | 'soon' | 'later' | 'past';

/** `today`: AAAA-MM-DD em UTC. "soon" = começa nos próximos 14 dias. */
export function whenOf(e: Pick<Expedition, 'from' | 'to'>, today: string): When {
  if (e.to < today) return 'past';
  if (e.from <= today) return 'now';
  return daysTo(e.from, today) <= 14 ? 'soon' : 'later';
}
export const daysTo = (day: string, today: string): number => Math.round((Date.parse(day) - Date.parse(today)) / 86_400_000);
