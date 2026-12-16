import { PRED_BANDS, bestHours, type HourPred } from './hfpred';
import { bearing, distanceKm } from './geo';
import { isConfirmed } from './worked';
import { entityKeys, isSat } from './entity';
import type { Entity, Qso } from './types';

/** "O que falta": entidades DXCC que faltam trabalhar ou confirmar, no todo ou numa banda. */

export type NeedKind = 'unworked' | 'unconfirmed';

export interface NeedRow {
  entity: Entity;
  key: string;
  /** Bandas já trabalhadas com a entidade (qualquer modo). */
  bands: string[];
  km?: number;
  az?: number;
}

/** Chave de entidade igual à do diploma DXCC: o número, ou o nome quando não há número. */
export function entityKey(e: Pick<Entity, 'dxcc' | 'name'>): string {
  return e.dxcc ? String(e.dxcc) : e.name.toUpperCase();
}

/** Só as entidades que contam no DXCC (com número e fora da lista só-WAE). */
export function dxccEntities(entities: Entity[]): Entity[] {
  const seen = new Set<string>();
  return entities.filter((e) => {
    if (!e.dxcc || e.waeOnly) return false;
    const k = entityKey(e);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export function neededEntities(
  log: Qso[],
  entities: Entity[],
  kind: NeedKind,
  band = '',
  me?: { lat: number; lon: number },
): NeedRow[] {
  const qsoKey = entityKeys(log, entities);
  const worked = new Map<string, Set<string>>();
  const conf = new Set<string>();
  for (const q of log) {
    const k = qsoKey(q);
    if (!k || isSat(q)) continue;
    const b = q.band?.toLowerCase() ?? '';
    if (!worked.has(k)) worked.set(k, new Set());
    worked.get(k)!.add(b);
    if ((!band || b === band) && isConfirmed(q)) conf.add(k);
  }
  const out: NeedRow[] = [];
  for (const e of dxccEntities(entities)) {
    const k = entityKey(e);
    const w = worked.get(k);
    const wHere = !!w && (!band || w.has(band));
    const need = kind === 'unworked' ? !wHere : wHere && !conf.has(k);
    if (!need) continue;
    const row: NeedRow = { entity: e, key: k, bands: w ? [...w].filter(Boolean) : [] };
    if (me) {
      row.km = distanceKm(me, e);
      row.az = bearing(me, e);
    }
    out.push(row);
  }
  return out;
}

/** Quantas entidades do DXCC: trabalhadas e confirmadas (LoTW ou papel). */
export function dxccCount(log: Qso[], entities: Entity[]): { total: number; worked: number; confirmed: number } {
  const valid = new Set(dxccEntities(entities).map(entityKey));
  const qsoKey = entityKeys(log, entities);
  const w = new Set<string>();
  const c = new Set<string>();
  for (const q of log) {
    const k = qsoKey(q);
    if (!valid.has(k) || isSat(q)) continue;
    w.add(k);
    if (isConfirmed(q)) c.add(k);
  }
  return { total: valid.size, worked: w.size, confirmed: c.size };
}

export interface BestOpening {
  band: string;
  hours: string;
  /** chance (0–1) na hora de agora, na melhor banda de agora */
  nowBand?: string;
  now: number;
}

/**
 * Resumo da previsão para uma entidade: a banda mais alta que abre pelo menos 2 horas (a mais útil para DX;
 * se nenhuma abre tanto, a que fica mais tempo aberta) com as horas UTC, e a melhor banda na hora de agora.
 * `only` limita às bandas pedidas.
 */
export function bestOpening(p: HourPred[], hour: number, only?: string): BestOpening {
  const bands = PRED_BANDS.map((b) => b[0]).filter((b) => !only || b === only);
  const open = (b: string) => p.filter((x) => x.bands[b] >= 0.5).length;
  const high = [...bands].reverse().find((b) => open(b) >= 2);
  let best = high ?? bands[0];
  if (!high) for (const b of bands) if (open(b) > open(best)) best = b;
  const bestScore = open(best);
  const h = p.find((x) => x.hour === hour);
  let nowBand: string | undefined;
  let now = 0;
  if (h) for (const b of bands) if (h.bands[b] > 0 && h.bands[b] >= now) {
    now = h.bands[b];
    nowBand = b;
  }
  return { band: best, hours: bestScore > 0 ? bestHours(p, best) : '', nowBand, now };
}
