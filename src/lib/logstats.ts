import { BANDS, modeGroup } from './bands';
import { entityKeys } from './entity';
import type { Entity, Qso } from './types';

/** Contas dos gráficos de estatística (Utilitários → Estatísticas). */

export interface Bar {
  key: string;
  label: string;
  value: number;
}

/** 'all' = tudo; '12m' = últimos 12 meses; '2025' = um ano. */
export type Period = string;

export function periodFilter(log: Qso[], period: Period, now = new Date()): Qso[] {
  if (period === 'all') return log;
  if (period === '12m') {
    // os mesmos meses do gráfico, senão o total não bate com a soma das barras
    const months = new Set(monthKeys(period, now));
    return log.filter((q) => months.has(q.start.slice(0, 7)));
  }
  return log.filter((q) => q.start.startsWith(period));
}

/** Anos que existem no log, do mais novo ao mais velho. */
export function yearsOf(log: Qso[]): string[] {
  const s = new Set<string>();
  for (const q of log) if (/^\d{4}/.test(q.start)) s.add(q.start.slice(0, 4));
  return [...s].sort().reverse();
}

function count(log: Qso[], key: (q: Qso) => string | undefined): Map<string, number> {
  const m = new Map<string, number>();
  for (const q of log) {
    const k = key(q);
    if (k) m.set(k, (m.get(k) ?? 0) + 1);
  }
  return m;
}

/** Ano a ano, sem buracos entre o primeiro e o último. */
export function byYear(log: Qso[]): Bar[] {
  const m = count(log, (q) => (/^\d{4}/.test(q.start) ? q.start.slice(0, 4) : undefined));
  if (!m.size) return [];
  const ys = [...m.keys()].map(Number);
  const out: Bar[] = [];
  for (let y = Math.min(...ys); y <= Math.max(...ys); y++) out.push({ key: String(y), label: String(y), value: m.get(String(y)) ?? 0 });
  return out;
}

/** Mês a mês de um ano (12 colunas) ou dos últimos 12 meses. */
export function byMonth(log: Qso[], months: string[], names: string[]): Bar[] {
  const m = count(log, (q) => q.start.slice(0, 7));
  return months.map((k) => ({ key: k, label: names[Number(k.slice(5, 7)) - 1], value: m.get(k) ?? 0 }));
}

/** As chaves "AAAA-MM" de um período: os 12 meses do ano, ou os últimos 12. */
export function monthKeys(period: Period, now = new Date()): string[] {
  if (/^\d{4}$/.test(period)) return Array.from({ length: 12 }, (_, i) => `${period}-${String(i + 1).padStart(2, '0')}`);
  const out: string[] = [];
  for (let i = 11; i >= 0; i--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
    out.push(d.toISOString().slice(0, 7));
  }
  return out;
}

/** Bandas na ordem do dial, só as que têm QSO. */
export function byBand(log: Qso[]): Bar[] {
  const m = count(log, (q) => q.band?.toLowerCase());
  const known = BANDS.map((b) => b.band.toLowerCase());
  const out = known.filter((b) => m.has(b)).map((b) => ({ key: b, label: b, value: m.get(b)! }));
  for (const [k, v] of m) if (!known.includes(k)) out.push({ key: k, label: k, value: v });
  return out;
}

/** Do maior para o menor; o que passar de `top` vira "Outros". */
export function ranked(m: Map<string, number>, top: number, other: string, label = (k: string) => k): Bar[] {
  const all = [...m].sort((a, b) => b[1] - a[1] || label(a[0]).localeCompare(label(b[0])));
  const out = all.slice(0, top).map(([k, v]) => ({ key: k, label: label(k), value: v }));
  const rest = all.slice(top).reduce((s, [, v]) => s + v, 0);
  if (rest) out.push({ key: '__outros', label: other, value: rest });
  return out;
}

export function byMode(log: Qso[], top: number, other: string): Bar[] {
  return ranked(count(log, (q) => q.mode?.toUpperCase()), top, other);
}

/** Fonia / CW / digital. */
export function byGroup(log: Qso[], names: Record<'PHONE' | 'CW' | 'DIGI', string>): Bar[] {
  const m = count(log, (q) => (q.mode ? modeGroup(q.mode) : undefined));
  return (['PHONE', 'CW', 'DIGI'] as const).map((g) => ({ key: g, label: names[g], value: m.get(g) ?? 0 }));
}

/** 24 colunas, hora UTC do início. */
export function byHour(log: Qso[]): Bar[] {
  const m = count(log, (q) => (/T\d{2}/.test(q.start) ? q.start.slice(11, 13) : undefined));
  return Array.from({ length: 24 }, (_, h) => {
    const k = String(h).padStart(2, '0');
    return { key: k, label: k, value: m.get(k) ?? 0 };
  });
}

export function byCountry(log: Qso[], top: number, other: string, entities: Entity[] = []): Bar[] {
  // o mesmo país com nomes diferentes (BRAZIL, Brazil) é uma barra só, com o nome mais usado
  const key = entityKeys(log, entities);
  const names = new Map<string, Map<string, number>>();
  const n = new Map<string, number>();
  for (const q of log) {
    // nome que é de dois países e sem número: uma barra à parte, sem contar para nenhum dos dois
    const k = key(q) || (q.country ?? '').trim().toUpperCase();
    if (!k) continue;
    n.set(k, (n.get(k) ?? 0) + 1);
    const c = q.country?.trim();
    if (!c) continue;
    const m = names.get(k) ?? new Map<string, number>();
    names.set(k, m.set(c, (m.get(c) ?? 0) + 1));
  }
  const label = (k: string) => [...(names.get(k) ?? [])].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]?.[0] ?? `DXCC ${k}`;
  // dois países com o mesmo nome (os dois Congos) continuam duas barras, cada uma com o seu número
  const used = new Map<string, number>();
  for (const k of n.keys()) used.set(label(k), (used.get(label(k)) ?? 0) + 1);
  const shown = new Map<string, string>();
  for (const k of n.keys()) shown.set(k, used.get(label(k))! > 1 ? `${label(k)} (${/^\d+$/.test(k) ? 'DXCC ' + k : '?'})` : label(k));
  // a conta é por entidade até o fim; o nome é só o que aparece
  return ranked(n, top, other, (k) => shown.get(k)!);
}

export function byContinent(log: Qso[], names: Record<string, string>): Bar[] {
  const m = count(log, (q) => q.cont?.toUpperCase());
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ key: k, label: names[k] ?? k, value: v }));
}

export interface Summary {
  qsos: number;
  calls: number;
  countries: number;
  days: number;
  busiestDay?: { day: string; n: number };
}

export function summary(log: Qso[], entities: Entity[] = []): Summary {
  const calls = new Set<string>();
  const ents = new Set<string>();
  const key = entityKeys(log, entities);
  const days = count(log, (q) => (/^\d{4}-\d{2}-\d{2}/.test(q.start) ? q.start.slice(0, 10) : undefined));
  for (const q of log) {
    calls.add(q.call.toUpperCase());
    const e = key(q);
    if (e) ents.add(e);
  }
  let best: Summary['busiestDay'];
  for (const [day, n] of days) if (!best || n > best.n || (n === best.n && day > best.day)) best = { day, n };
  return { qsos: log.length, calls: calls.size, countries: ents.size, days: days.size, busiestDay: best };
}
