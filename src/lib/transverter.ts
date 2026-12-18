/** Transverter: o log grava a frequência do rádio somada a um deslocamento fixo. */

interface Freqs {
  freqHz: number;
  txHz?: number;
  vfoAHz?: number;
  vfoBHz?: number;
}

/** Frequências do rádio com o deslocamento do transverter (0 = rádio sem frequência). */
export function shiftLive<L extends Freqs>(l: L, hz: number): L {
  if (!hz) return l;
  const f = (v: number | undefined) => (v ? v + hz : v);
  return { ...l, freqHz: f(l.freqHz)!, txHz: f(l.txHz), vfoAHz: f(l.vfoAHz), vfoBHz: f(l.vfoBHz) };
}

/** Frequência que o rádio precisa receber para o log ficar em `hz`; undefined = fora do alcance. */
export function rigHzFor(hz: number, offsetHz: number): number | undefined {
  const r = Math.round(hz - offsetHz);
  return r > 0 ? r : undefined;
}

