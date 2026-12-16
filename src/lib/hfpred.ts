/**
 * Previsão simplificada de propagação em HF (no espírito do VOACAP, mas bem mais simples):
 * pela distância, pelo fluxo solar e pelo Sol em cada ponto de reflexão, estima a MUF e a LUF
 * de cada hora UTC e a chance de cada banda abrir. Serve para saber "qual banda e a que hora",
 * não para números exatos.
 */
import { distanceKm } from './geo';
import { greatCircle, subsolar, sunAltitude } from './sun';

type Pos = { lat: number; lon: number };

export const PRED_BANDS: [string, number][] = [
  ['160m', 1.83],
  ['80m', 3.6],
  ['60m', 5.36],
  ['40m', 7.1],
  ['30m', 10.12],
  ['20m', 14.1],
  ['17m', 18.1],
  ['15m', 21.2],
  ['12m', 24.94],
  ['10m', 28.4],
  ['6m', 50.2],
];

export interface HourPred {
  hour: number;
  muf: number;
  luf: number;
  /** chance de 0 a 1 por banda */
  bands: Record<string, number>;
}

/** Número de manchas suavizado a partir do fluxo solar (SFI = 63,7 + 0,728 R + 0,00089 R²). */
export function ssnFromSfi(sfi: number): number {
  return Math.max(0, Math.sqrt(93918.4 + 1117.3 * sfi) - 406.37);
}

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const RAD = Math.PI / 180;

/** Fator de iluminação da camada F2 (com crepúsculo: a 300 km o Sol ainda bate um pouco depois do pôr). */
function light(cp: Pos, sun: Pos): number {
  const c = Math.sin(sunAltitude(cp.lat, cp.lon, sun) * RAD);
  return clamp((c + 0.15) / 1.15);
}

/** foF2 aproximada (MHz) num ponto, pela iluminação e pelas manchas. */
export function foF2(lightF: number, r: number): number {
  const day = 6 + 0.07 * r;
  const night = 3 + 0.03 * r;
  return night + (day - night) * Math.pow(lightF, 0.6);
}

/** Chance (0–1) de uma frequência passar, dadas MUF e LUF. */
export function chance(f: number, muf: number, luf: number): number {
  const high = clamp((muf * 1.1 - f) / (muf * 0.35));
  const low = clamp((f - luf) / (0.3 * luf));
  return high * low;
}

/**
 * Previsão das 24 horas UTC do dia `date` entre `a` e `b`.
 * `sfi` = fluxo solar; `k` = índice K (tempestade derruba a MUF).
 */
export function predict(a: Pos, b: Pos, sfi: number, k = 2, date = new Date()): HourPred[] {
  const d = Math.max(50, distanceKm(a, b));
  const hops = Math.max(1, Math.ceil(d / 4000));
  const hopKm = d / hops;
  const path = greatCircle(a, b, 96);
  // pontos de reflexão: o meio do caminho; em caminho longo, a 2000 km de cada ponta (como o VOACAP)
  const at = (frac: number) => path[Math.min(path.length - 1, Math.max(0, Math.round(frac * (path.length - 1))))];
  const cps = d <= 4000 ? [at(0.5)] : [at(2000 / d), at(1 - 2000 / d)];
  const r = ssnFromSfi(sfi);
  const m = Math.min(3.3, 1 + (2 * Math.min(hopKm, 4000)) / 3000);
  let storm = k >= 7 ? 0.7 : k >= 5 ? 0.85 : 1;
  const polar = cps.some((p) => Math.abs(p.lat) > 60);
  if (polar && k >= 4) storm *= 0.8;
  const absorbScale = 0.5 + (0.5 * Math.min(hopKm, 3000)) / 3000;
  const longPath = d > 15000 ? 0.8 : 1;
  const day0 = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
  const out: HourPred[] = [];
  for (let h = 0; h < 24; h++) {
    const sun = subsolar(new Date(day0 + (h + 0.5) * 3_600_000));
    const lights = cps.map((p) => light(p, sun));
    const muf = Math.min(...lights.map((l) => foF2(l, r) * m)) * storm;
    // absorção na camada D: só de dia, mais com Sol alto e mais saltos
    const maxCos = Math.max(...cps.map((p) => clamp(Math.sin(sunAltitude(p.lat, p.lon, sun) * RAD))));
    const luf = 1.5 + (2 + 0.04 * r) * Math.pow(maxCos, 0.7) * Math.sqrt(hops) * absorbScale;
    const bands: Record<string, number> = {};
    for (const [band, f] of PRED_BANDS) bands[band] = Math.round(chance(f, muf, luf) * longPath * 100) / 100;
    out.push({ hour: h, muf: Math.round(muf * 10) / 10, luf: Math.round(luf * 10) / 10, bands });
  }
  return out;
}

/** Melhores horas (UTC) de uma banda, como "14–19". */
export function bestHours(p: HourPred[], band: string, min = 0.5): string {
  const ok = p.filter((x) => (x.bands[band] ?? 0) >= min).map((x) => x.hour);
  if (!ok.length) return '';
  if (new Set(ok).size === 24) return '24 h';
  // junta horas seguidas (com a volta da meia-noite)
  const runs: [number, number][] = [];
  for (const h of ok) {
    const last = runs[runs.length - 1];
    if (last && h === last[1] + 1) last[1] = h;
    else runs.push([h, h]);
  }
  if (runs.length > 1 && runs[0][0] === 0 && runs[runs.length - 1][1] === 23) {
    const end = runs.shift()!;
    runs[runs.length - 1][1] = end[1] + 24;
  }
  const f = (n: number) => String(n % 24).padStart(2, '0');
  return runs.map(([s, e]) => (s === e ? f(s) : `${f(s)}–${f(e + 1)}`)).join(', ');
}
