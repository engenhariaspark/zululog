/** Indicativos escritos no bloco de notas. */

const CALL = /^(?:[A-Z0-9]{1,4}\/)?(?:[A-Z]{1,2}|\d[A-Z]{1,2}|[A-Z]\d)\d{1,4}[A-Z]{1,4}(?:\/[A-Z0-9]{1,4})?$/;
/** GI75SU é grid, não indicativo. */
const GRID = /^[A-R]{2}\d\d[A-X]{2}$/;

/** Os do texto, do último para o primeiro, sem repetir. */
export function callsIn(text: string, max = 8): string[] {
  const all = text
    .toUpperCase()
    .split(/[^A-Z0-9/]+/)
    .filter((w) => CALL.test(w) && !GRID.test(w));
  return [...new Set(all.reverse())].slice(0, max);
}

export const cleanFreq = (s: string): string => (/^\d+([.,]\d+)?$/.test(s.trim()) ? s.trim() : '');
