/** Identidade da entidade DXCC de um QSO: a mesma para "108" e para "BRAZIL" sem número. */
import type { Entity, Qso } from './types';

const name = (s: string | undefined) => (s ?? '').trim().toUpperCase();

/**
 * QSO por satélite: conta no DXCC Satélite, não no DXCC comum (regra da ARRL). Vale o PROP_MODE; sem ele,
 * o nome do satélite já diz.
 */
export const isSat = (q: Qso) => {
  const prop = (q.extra?.PROP_MODE ?? '').trim().toUpperCase();
  return prop ? prop === 'SAT' : !!q.extra?.SAT_NAME?.trim();
};

/**
 * Chave da entidade: o número DXCC; sem número, o número que o mesmo nome tem na base de países
 * ou em outro QSO do log; sem isso, o nome. Vazio = QSO sem país.
 */
export function entityKeys(log: Qso[], entities: Entity[] = []): (q: Pick<Qso, 'dxcc' | 'country'>) => string {
  const byName = new Map<string, string>();
  for (const e of entities) if (e.dxcc && !e.waeOnly) byName.set(name(e.name), String(e.dxcc));
  for (const q of log) if (q.dxcc && q.country && !byName.has(name(q.country))) byName.set(name(q.country), String(q.dxcc));
  return (q) => (q.dxcc ? String(q.dxcc) : (byName.get(name(q.country)) ?? name(q.country)));
}

/** Indicativos próprios que aparecem no log (base, portátil, outro titular), em ordem. */
export function ownCalls(log: Qso[]): string[] {
  const s = new Set<string>();
  for (const q of log) if (q.stationCall?.trim()) s.add(q.stationCall.trim().toUpperCase());
  return [...s].sort();
}

/** QSOs feitos com esse indicativo próprio; '' = todos. QSO sem indicativo próprio gravado vale para qualquer um. */
export function fromStation(log: Qso[], call: string): Qso[] {
  const c = call.trim().toUpperCase();
  return c ? log.filter((q) => !q.stationCall?.trim() || q.stationCall.trim().toUpperCase() === c) : log;
}
