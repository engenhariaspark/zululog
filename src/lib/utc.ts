/** Data e hora do log, sempre em UTC. */

/**
 * A forma única de data e hora do log: "AAAA-MM-DDTHH:MM:SSZ". Aceita sem segundos, com fração e sem o Z: o log é
 * todo em UTC, então hora sem fuso é UTC (nunca a hora local do PC). Data que não existe: undefined (0.34.3).
 */
export function canonUtc(s: string): string | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?Z?$/i.exec(s.trim());
  if (!m) return undefined;
  const [y, mo, d, h, mi, se] = m.slice(1).map((x) => Number(x ?? 0));
  const dt = new Date(Date.UTC(y, mo - 1, d, h, mi, se));
  const ok = dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d && h < 24 && mi < 60 && se < 60;
  return ok ? `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] ?? '00'}Z` : undefined;
}
