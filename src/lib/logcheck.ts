/**
 * Conferir o log: QSOs repetidos e QSOs com cara de erro (frequência fora da banda, data no
 * futuro, indicativo ou grid inválido, fim antes do início, sem país).
 */
import { t } from './i18n';
import { BANDS, bandOf } from './bands';
import { isGrid } from './geo';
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

export interface CheckOptions {
  /** minutos para considerar repetido (mesmo indicativo, banda e modo) */
  dupMinutes: number;
  now: Date;
}

export function checkLog(log: Qso[], o: Partial<CheckOptions> = {}): Issue[] {
  const dupMs = (o.dupMinutes ?? 10) * 60_000;
  const now = (o.now ?? new Date()).getTime();
  const out: Issue[] = [];

  // repetidos: em ordem de hora, o mesmo indicativo/banda/modo a menos de N minutos do anterior do grupo
  const sorted = [...log].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : (a.id ?? 0) - (b.id ?? 0)));
  const last = new Map<string, { q: Qso; group: number }>();
  let groups = 0;
  const inGroup = new Map<Qso, number>();
  for (const q of sorted) {
    const k = `${q.call.toUpperCase()}|${q.band}|${q.mode}`;
    const p = last.get(k);
    const ts = Date.parse(q.start);
    if (p && ts - Date.parse(p.q.start) < dupMs) {
      let g = inGroup.get(p.q);
      if (g === undefined) {
        g = ++groups;
        inGroup.set(p.q, g);
      }
      inGroup.set(q, g);
      last.set(k, { q, group: g });
    } else last.set(k, { q, group: 0 });
  }
  const seen = new Set<number>();
  for (const q of sorted) {
    const g = inGroup.get(q);
    if (g === undefined) continue;
    const keep = !seen.has(g);
    seen.add(g);
    out.push({ kind: 'dup', qso: q, group: g, keep, why: keep ? t('fica (o primeiro)') : t('repetido do grupo {0}', g) });
  }

  for (const q of log) {
    const ts = Date.parse(q.start);
    if (q.freq !== undefined && isFinite(q.freq) && q.freq > 0) {
      const b = bandOf(q.freq);
      if (b !== q.band && BANDS.some((x) => x.band === q.band))
        out.push({ kind: 'freq', qso: q, why: t('{0} MHz não é {1}{2}', q.freq.toFixed(3), q.band, b ? t(' (é {0})', b) : '') });
    }
    if (isFinite(ts) && ts > now + 86_400_000) out.push({ kind: 'future', qso: q, why: q.start.slice(0, 10) });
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

/** A banda certa pela frequência (para o botão "corrigir banda"). */
export function fixBand(q: Qso): Qso | undefined {
  const b = bandOf(q.freq);
  return b && b !== q.band ? { ...q, band: b } : undefined;
}
