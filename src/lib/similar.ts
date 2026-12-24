/** Indicativos parecidos com o que está sendo digitado, para quando a cópia está ruim. */

/** Uma letra trocada, sobrando ou faltando. */
export function oneOff(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  const rest = (x: string, y: string) => x.slice(i + 1) === y;
  return a.length === b.length ? a.slice(i + 1) === b.slice(i + 1) : a.length > b.length ? rest(a, b.slice(i)) : rest(b, a.slice(i));
}

/**
 * `known`: indicativo → peso (QSOs no log, ou no ar agora). Primeiro os que começam igual, depois os que têm o pedaço
 * no meio, depois os que diferem em uma letra; em cada grupo, o de maior peso.
 */
export function similarCalls(typed: string, known: Map<string, number>, max = 6): string[] {
  if (typed.length < 3) return [];
  const out: [number, number, string][] = [];
  for (const [c, n] of known) {
    if (c === typed) continue;
    const rank = c.startsWith(typed) ? 0 : c.includes(typed) ? 1 : typed.length >= 4 && oneOff(typed, c) ? 2 : -1;
    if (rank >= 0) out.push([rank, -n, c]);
  }
  return out
    .sort((a, b) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]))
    .slice(0, max)
    .map((x) => x[2]);
}
