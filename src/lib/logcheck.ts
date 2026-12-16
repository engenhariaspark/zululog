/**
 * Conferir o log: QSOs repetidos e QSOs com cara de erro (frequência fora da banda, data no
 * futuro, indicativo ou grid inválido, fim antes do início, sem país).
 */
import { t } from './i18n';
import { BANDS, bandOf, fmtMhz } from './bands';
import { isGrid } from './geo';
import { hasStatus, sameContact } from './qsodiff';
import type { Qso } from './types';

export type IssueKind = 'dup' | 'freq' | 'future' | 'old' | 'call' | 'grid' | 'end' | 'country';

export const ISSUE_LABEL: Record<IssueKind, string> = {
  dup: t('Repetidos'),
  freq: t('Frequência fora da banda'),
  future: t('Data no futuro'),
  old: t('Data impossível (antes de 1920)'),
  call: t('Indicativo estranho'),
  grid: t('Grid inválido'),
  end: t('Fim antes do início'),
  country: t('Sem país'),
};

export interface Issue {
  kind: IssueKind;
  qso: Qso;
  /** explicação curta */
  why: string;
  /** repetidos: número do grupo e se é o primeiro (o que fica) */
  group?: number;
  keep?: boolean;
}

/** Indicativo com cara de indicativo (aceita PY/W1AW, PR8EP/P, 4U1ITU…). */
const CALL_RE = /^(?:[A-Z0-9]{1,4}\/)?[A-Z0-9]{1,3}[0-9][A-Z0-9]{0,4}[A-Z](?:\/[A-Z0-9]{1,4})?$/;
export const looksLikeCall = (c: string) => CALL_RE.test(c.trim().toUpperCase());

/** Relógio do PC um pouco adiantado não é erro. */
const FUTURE_SLACK = 10 * 60_000;

export interface CheckOptions {
  /** minutos para considerar repetido (mesmo indicativo, banda e modo) */
  dupMinutes: number;
  now: Date;
}

/**
 * Repetidos: mesmo indicativo, banda, modo e estação a menos de `ms` do PRIMEIRO do grupo (o que fica).
 * Do primeiro, e não do anterior: 12:00, 12:09 e 12:18 são dois contatos e um repetido, não um só.
 * Estação vazia vale para qualquer uma.
 */
export function dupGroups(log: Qso[], ms: number): Map<Qso, { group: number; keep: boolean }> {
  const sorted = [...log].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : (a.id ?? 0) - (b.id ?? 0)));
  const firsts = new Map<string, Qso[]>();
  const out = new Map<Qso, { group: number; keep: boolean }>();
  let groups = 0;
  for (const q of sorted) {
    const k = `${q.call.toUpperCase()}|${q.band}|${q.mode}`;
    const ts = Date.parse(q.start);
    const st = (q.stationCall ?? '').toUpperCase();
    const near = (firsts.get(k) ?? []).filter((p) => ts - Date.parse(p.start) < ms);
    const first = near.find((p) => !st || !p.stationCall || p.stationCall.toUpperCase() === st);
    if (!first) {
      firsts.set(k, [...near, q]);
      continue;
    }
    let g = out.get(first);
    if (!g) out.set(first, (g = { group: ++groups, keep: true }));
    out.set(q, { group: g.group, keep: false });
    firsts.set(k, near);
  }
  return out;
}

export function checkLog(log: Qso[], o: Partial<CheckOptions> = {}): Issue[] {
  const dupMs = (o.dupMinutes ?? 10) * 60_000;
  const now = (o.now ?? new Date()).getTime();
  const out: Issue[] = [];

  for (const [q, d] of dupGroups(log, dupMs)) out.push({ kind: 'dup', qso: q, group: d.group, keep: d.keep, why: d.keep ? t('fica (o primeiro)') : t('repetido do grupo {0}', d.group) });
  out.sort((a, b) => a.group! - b.group! || (a.qso.start < b.qso.start ? -1 : a.qso.start > b.qso.start ? 1 : (a.qso.id ?? 0) - (b.qso.id ?? 0)));

  for (const q of log) {
    const ts = Date.parse(q.start);
    if (q.freq !== undefined && isFinite(q.freq) && q.freq > 0) {
      const b = bandOf(q.freq);
      if (b !== q.band && BANDS.some((x) => x.band === q.band))
        out.push({ kind: 'freq', qso: q, why: t('{0} MHz não é {1}{2}', fmtMhz(q.freq), q.band, b ? t(' (é {0})', b) : '') });
    }
    if (q.freq !== undefined && q.freq < 0) out.push({ kind: 'freq', qso: q, why: t('frequência negativa') });
    if (isFinite(ts) && ts > now + FUTURE_SLACK) out.push({ kind: 'future', qso: q, why: q.start.slice(0, 10) });
    if (!isFinite(ts) || q.start < '1920') out.push({ kind: 'old', qso: q, why: q.start || t('sem data') });
    if (!looksLikeCall(q.call)) out.push({ kind: 'call', qso: q, why: q.call });
    if (q.grid?.trim() && !isGrid(q.grid)) out.push({ kind: 'grid', qso: q, why: q.grid });
    if (q.end && isFinite(ts) && Date.parse(q.end) < ts) out.push({ kind: 'end', qso: q, why: `${q.start.slice(11, 16)} → ${q.end.slice(11, 16)}` });
    if (!q.country && !q.dxcc) out.push({ kind: 'country', qso: q, why: q.call });
  }
  return out;
}

export function countByKind(issues: Issue[]): Record<IssueKind, number> {
  const c = { dup: 0, freq: 0, future: 0, old: 0, call: 0, grid: 0, end: 0, country: 0 } as Record<IssueKind, number>;
  for (const i of issues) c[i.kind]++;
  return c;
}

/**
 * A troca de banda do QSO de agora (`cur`), pedida quando ele estava como `seen`. Se mudou de indicativo, data,
 * banda, modo ou frequência de lá para cá, undefined: o motivo da correção pode ter sumido.
 */
export function bandFix(cur: Qso, seen: Qso): Qso | undefined {
  return sameContact(seen, cur) && seen.freq === cur.freq ? fixBand(cur) : undefined;
}

/** Quantos dos vistos ainda têm a banda a corrigir, e quantos desses já foram enviados ou confirmados. */
export function bandFixCount(seen: Qso[], log: Qso[]): { total: number; marked: number } {
  const now = new Map(log.map((q) => [q.id, q]));
  const ok = seen.flatMap((s) => {
    const cur = now.get(s.id);
    return cur && bandFix(cur, s) ? [cur] : [];
  });
  return { total: ok.length, marked: ok.filter(hasStatus).length };
}

/** A banda certa pela frequência (para o botão "corrigir banda"). */
export function fixBand(q: Qso): Qso | undefined {
  const b = bandOf(q.freq);
  return b && b !== q.band ? { ...q, band: b } : undefined;
}
