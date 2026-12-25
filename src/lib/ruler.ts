/** Régua da banda na tela clássica: spots em pé na frequência (0.45.0). Só regras puras; o desenho está em BandRuler.svelte. */
import { isNeeded } from './bandmaps';
import { CW_TOP, DIGI, type SpotItem } from './spots';
import type { Alert } from './worked';

export const RULER_KEY = 'zululog.regua';
export interface RulerCfg {
  on: boolean;
  /** Só país, banda ou modo que falta. */
  needed: boolean;
  /** Sem FT8/FT4: ficam todos na mesma frequência. */
  noFt: boolean;
}
export function parseRuler(raw: string | null): RulerCfg {
  try {
    const v = raw ? JSON.parse(raw) : {};
    return { on: v?.on !== false, needed: v?.needed === true, noFt: v?.noFt !== false };
  } catch {
    return { on: true, needed: false, noFt: true };
  }
}

/** Andares da régua, de cima para baixo: o spot mais novo fica mais alto. */
export const LANES = 3;
const laneOf = (min: number) => (min < 5 ? 0 : min < 15 ? 1 : 2);

export interface Placed {
  s: SpotItem;
  alert: Alert | undefined;
  /** Onde está a frequência, em px. */
  x: number;
  /** Esquerda da etiqueta, em px (nas pontas ela não sai da régua). */
  left: number;
  w: number;
  /** Andar; -1 = sem espaço para o indicativo, só o traço. */
  lane: number;
  min: number;
}

/** Largura da etiqueta: letra de largura fixa. */
export const tagWidth = (call: string) => Math.ceil(call.length * 7.3) + 12;

/**
 * Põe os spots sem uma etiqueta cobrir a outra. Quem escolhe o lugar primeiro é o que falta no log, e depois o mais novo:
 * se não couber todo mundo, quem fica só com o traço é o já trabalhado mais velho.
 */
export function placeSpots(spots: SpotItem[], loK: number, hiK: number, width: number, now: number, alertOf: (s: SpotItem) => Alert | undefined): Placed[] {
  if (width <= 0) return [];
  const list = spots
    .filter((s) => s.freqKhz >= loK && s.freqKhz <= hiK)
    .map((s) => ({ s, alert: alertOf(s) }))
    .sort((a, b) => Number(isNeeded(b.alert)) - Number(isNeeded(a.alert)) || b.s.at - a.s.at);
  const used: [number, number][][] = Array.from({ length: LANES }, () => []);
  return list.map(({ s, alert }) => {
    const x = ((s.freqKhz - loK) / (hiK - loK)) * width;
    const w = tagWidth(s.call);
    const min = Math.max(0, Math.floor((now - s.at) / 60_000));
    const want = laneOf(min);
    const order = [...Array(LANES).keys()].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || b - a);
    // no meio do traço; apertado, encosta para um lado, mas sempre em cima da frequência
    const spots = [x - w / 2, x - w + 5, x - 5].map((l) => Math.max(0, Math.min(width - w, l)));
    const free = (l: number, left: number) => used[l].every(([a, b]) => left + w + 3 <= a || left >= b + 3);
    let lane = -1;
    let left = spots[0];
    for (const at of spots) {
      const l = order.find((l) => free(l, at));
      if (l === undefined) continue;
      [lane, left] = [l, at];
      used[l].push([at, at + w]);
      break;
    }
    return { s, alert, x, left, w, lane, min };
  });
}

/** Marcas da escala: umas 8 a 14, em número redondo. */
export function rulerTicks(loK: number, hiK: number): number[] {
  const span = hiK - loK;
  const step = [1, 2, 5, 10, 25, 50, 100, 200, 500, 1000, 2000, 5000, 10_000].find((s) => span / s <= 14) ?? Math.ceil(span / 10);
  const out: number[] = [];
  for (let f = Math.ceil(loK / step) * step; f <= hiK; f += step) out.push(f);
  return out;
}

/** Trechos de CW e de FT8/FT4 da banda, em fração da régua. */
export function rulerParts(band: string, loK: number, hiK: number): { kind: 'CW' | 'DIGI'; from: number; to: number }[] {
  const at = (k: number) => Math.min(1, Math.max(0, (k - loK) / (hiK - loK)));
  const out: { kind: 'CW' | 'DIGI'; from: number; to: number }[] = [];
  if (CW_TOP[band]) out.push({ kind: 'CW', from: 0, to: at(CW_TOP[band]) });
  for (const [a, b] of DIGI) if (a >= loK && b <= hiK) out.push({ kind: 'DIGI', from: at(a), to: at(b) });
  return out;
}
