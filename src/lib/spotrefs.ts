/**
 * Referências de diploma (IOTA, POTA, SOTA, WWFF) no comentário do spot e no campo da entrada do QSO, e o que cada uma
 * vale para o log: nova, trabalhada sem confirmação ou já garantida.
 */
import { AWARDS, confirmedBy, splitRefs } from './awards';
import type { Qso } from './types';

export type RefProg = 'IOTA' | 'POTA' | 'SOTA' | 'WWFF';
export const REF_PROGS: RefProg[] = ['IOTA', 'POTA', 'SOTA', 'WWFF'];

export interface Ref {
  prog: RefProg;
  key: string;
}
/** `new`: nunca trabalhada; `unconf`: trabalhada, falta confirmar (só o IOTA pede QSL). */
export interface RefNeed extends Ref {
  need: 'new' | 'unconf';
}

const IOTA = /^(AF|AN|AS|EU|NA|OC|SA)-\d{3}$/;
const SOTA = /^[A-Z0-9]{1,4}\/[A-Z]{2}-\d{3}$/;
const WWFF = /^[A-Z0-9]{1,4}FF-\d{4}$/;
const POTA = /^[A-Z0-9]{1,4}-\d{4,5}$/;

/** De qual programa é a referência, pela forma (os americanos do POTA eram "K-", hoje são "US-"). */
export function refOf(text: string): Ref | undefined {
  const key = text.trim().toUpperCase().replace(/@.*$/, '');
  if (IOTA.test(key)) return { prog: 'IOTA', key };
  if (SOTA.test(key)) return { prog: 'SOTA', key };
  if (WWFF.test(key)) return { prog: 'WWFF', key };
  if (POTA.test(key)) return { prog: 'POTA', key: key.replace(/^K-/, 'US-') };
  return undefined;
}

/**
 * As referências no comentário do spot. `known`: a referência existe na lista oficial? (undefined = lista não baixada)
 * O comentário é escrito por gente: "QSL-2026" tem a forma de um parque, então o POTA sem a palavra ao lado só vale
 * se estiver na lista ou, sem ela, se começar por um país de duas letras.
 */
export function spotRefs(comment: string | undefined, known: (r: Ref) => boolean | undefined = () => undefined): Ref[] {
  const text = (comment ?? '').toUpperCase();
  if (!/\d{3}/.test(text)) return [];
  const says = (p: RefProg) => new RegExp(`(?<![A-Z0-9])${p}(?![A-Z0-9])`).test(text);
  const out = new Map<string, Ref>();
  const add = (r: Ref | undefined, sure: boolean) => {
    if (!r) return;
    const k = known(r);
    if (!sure && (k === false || (k === undefined && r.prog === 'POTA' && !/^[A-Z]{2}-/.test(r.key)))) return;
    out.set(r.prog + r.key, r);
  };
  for (const w of text.split(/[^A-Z0-9/@-]+/)) {
    const r = refOf(w.replace(/^(IOTA|POTA|SOTA|WWFF)[/-]/, '').replace(/^[/-]+|[/-]+$/g, ''));
    if (r) add(r, says(r.prog));
  }
  // "IOTA SA 045", "IOTA SA045"
  if (says('IOTA') && ![...out.values()].some((r) => r.prog === 'IOTA'))
    for (const m of text.matchAll(/(?<![A-Z0-9])(AF|AN|AS|EU|NA|OC|SA) ?(\d{3})(?!\d)/g)) add({ prog: 'IOTA', key: `${m[1]}-${m[2]}` }, true);
  return [...out.values()];
}

/** O campo da entrada: "SA-045, US-0001". `bad` = o que não tem a forma de nenhuma referência. */
export function typedRefs(text: string): { refs: Ref[]; bad: string[] } {
  const refs: Ref[] = [];
  const bad: string[] = [];
  for (const w of splitRefs(text)) {
    const r = refOf(w);
    if (!r) bad.push(w);
    else if (!refs.some((x) => x.prog === r.prog && x.key === r.key)) refs.push(r);
  }
  return { refs, bad };
}

/** Os campos do ADIF. O IOTA só aceita um grupo por QSO: vale o primeiro. */
export function refsExtra(text: string): Record<string, string> {
  const { refs } = typedRefs(text);
  const of = (p: RefProg) => refs.filter((r) => r.prog === p).map((r) => r.key);
  const x: Record<string, string> = {};
  if (of('IOTA').length) x.IOTA = of('IOTA')[0];
  for (const p of ['POTA', 'SOTA', 'WWFF'] as const) if (of(p).length) x[`${p}_REF`] = of(p).join(',');
  return x;
}

export type RefIndex = Record<RefProg, Map<string, 'W' | 'C'>>;

/** O que o log já tem de cada programa, com as confirmações que o diploma aceita. */
export function refIndex(log: Qso[]): RefIndex {
  const out = { IOTA: new Map(), POTA: new Map(), SOTA: new Map(), WWFF: new Map() } as RefIndex;
  const defs = REF_PROGS.map((p) => [out[p], AWARDS.find((a) => a.name === p)!] as const);
  for (const q of log) {
    const x = q.extra;
    if (!x || !(x.IOTA || x.POTA_REF || x.SOTA_REF || x.WWFF_REF || x.SIG)) continue;
    for (const [m, def] of defs)
      for (const it of def.items(q)) {
        const key = refOf(it.key)?.key ?? it.key;
        if (m.get(key) !== 'C') m.set(key, confirmedBy(q, def.confirm) ? 'C' : 'W');
      }
  }
  return out;
}

/** Só as que ainda valem alguma coisa. */
export function refsNeeded(refs: Ref[], idx: RefIndex): RefNeed[] {
  const out: RefNeed[] = [];
  for (const r of refs) {
    const st = idx[r.prog].get(r.key);
    if (st !== 'C') out.push({ ...r, need: st ? 'unconf' : 'new' });
  }
  return out;
}
