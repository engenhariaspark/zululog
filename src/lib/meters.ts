/**
 * Medidores do FT-710: do número cru do rádio (0 a 255) para S, watts e SWR. As tabelas são as medidas pelo projeto
 * Hamlib (rigs/yaesu/ft710.h); entre dois pontos, linha reta. São aproximadas, como o medidor do próprio rádio.
 */
export interface MeterView {
  tx: boolean;
  s: number | null;
  po: number | null;
  swr: number | null;
  alc: number | null;
}

type Cal = [raw: number, value: number][];
const PO: Cal = [[0, 0], [27, 5], [94, 25], [147, 50], [176, 75], [205, 100]];
const SWR: Cal = [[0, 1], [26, 1.2], [52, 1.5], [89, 2], [126, 3], [173, 4], [236, 5], [255, 25]];
/** dB em relação ao S9 */
const S: Cal = [[0, -54], [12, -48], [27, -42], [40, -36], [55, -30], [65, -24], [80, -18], [95, -12], [112, -6], [130, 0], [150, 10], [172, 20], [190, 30], [220, 40], [240, 50], [255, 60]];

function scale(cal: Cal, raw: number): number {
  const i = cal.findIndex(([r]) => r >= raw);
  if (i <= 0) return cal[i < 0 ? cal.length - 1 : 0][1];
  const [[r0, v0], [r1, v1]] = [cal[i - 1], cal[i]];
  return v0 + ((v1 - v0) * (raw - r0)) / (r1 - r0);
}

export const watts = (raw: number): number => Math.round(scale(PO, raw));
export const swr = (raw: number): number => Math.round(scale(SWR, raw) * 10) / 10;
/** "S7", "S9", "S9+20". */
export function sUnit(raw: number): string {
  const db = scale(S, raw);
  if (db >= 5) return `S9+${Math.round(db / 10) * 10}`;
  return `S${Math.min(9, Math.max(0, Math.round(9 + db / 6)))}`;
}

/** Com pouca potência (pausa da fala, entre dois pontos do CW) o SWR lido não quer dizer nada. */
export const SWR_MIN_PO = 10;
export const SWR_LIMITS = [0, 1.5, 2, 2.5, 3];
export const swrLimitOf = (v: unknown): number => (SWR_LIMITS.includes(v as number) ? (v as number) : 3);

/**
 * Alarme de SWR: duas leituras seguidas no limite ou acima (meio segundo), para um pico solto não assustar. Depois
 * de avisar, só avisa de novo se o SWR melhorou no meio ou se passaram 20 s: no CW o rádio vai e volta do RX sem parar.
 */
export class SwrAlarm {
  private high = 0;
  private last = -Infinity;

  /** true = avisar agora */
  feed(v: MeterView, limit: number, now: number): boolean {
    if (!limit || !v.tx || v.swr === null || v.po === null || v.po < SWR_MIN_PO) return false;
    if (swr(v.swr) < limit) {
      this.high = 0;
      this.last = -Infinity;
      return false;
    }
    if (++this.high < 2 || now - this.last < 20_000) return false;
    this.last = now;
    return true;
  }
}
