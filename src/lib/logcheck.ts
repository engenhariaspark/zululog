/**
 * Conferir o log: QSOs repetidos e QSOs com cara de erro (frequência fora da banda, data no
 * futuro, indicativo ou grid inválido, fim antes do início, sem país).
 */
import { t } from './i18n';
import { BANDS, bandOf, fmtMhz, knownBand } from './bands';
import { isGrid } from './geo';
import { compare, ident, sameQso } from './contact';
import { isSat } from './entity';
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
  /** repetidos: número do grupo e se fica (o botão de apagar não leva) */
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

/** Serviços que confirmaram o QSO. */
const confirms = (q: Qso) => [q.lotwRcvd === 'Y' && 'L', q.qslRcvd === 'Y' && 'Q', q.eqslRcvd === 'Y' && 'E', q.extra?.QRZCOM_QSO_DOWNLOAD_STATUS === 'Y' && 'Z'].filter(Boolean);
const filled = (q: Qso) => Object.entries({ ...q, ...q.extra }).filter(([k, v]) => k !== 'id' && k !== 'extra' && v !== undefined && v !== '').length;

/** `doubt`: parece repetido, mas apagar perderia algo. Fica, e o operador decide. */
export interface Dup {
  group: number;
  keep: boolean;
  first: boolean;
  doubt?: 'confirm' | 'sat' | 'two' | 'country';
}

/**
 * Repetidos: mesmo indicativo, banda, modo, submodo, satélite e estação a menos de `ms` do PRIMEIRO do grupo.
 * Do primeiro, e não do anterior: 12:00, 12:09 e 12:18 são dois contatos e um repetido, não um só.
 * Estação vazia vale para qualquer uma, mas não junta duas diferentes: todos do grupo têm de combinar entre si, e quem
 * também combina com um contato de fora do grupo fica (não dá para saber de qual dos dois é cópia). Fica o mais confirmado do grupo; no empate, o mais completo, e depois o primeiro.
 */
export function dupGroups(log: Qso[], ms: number): Map<Qso, Dup> {
  const out = new Map<Qso, Dup>();
  let n = 0;
  for (const { g, all } of groupsOf(log, ms)) {
    n++;
    const best = g.reduce((a, b) => (confirms(b).length - confirms(a).length || filled(b) - filled(a)) > 0 ? b : a);
    const has = confirms(best);
    const two = (q: Qso) => all.some((x) => !g.includes(x) && Math.abs(Date.parse(x.start) - Date.parse(q.start)) < ms && sameQso(x, q) !== sameQso(x, best));
    for (const q of g) {
      const doubt =
        q === best ? undefined : confirms(q).some((c) => !has.includes(c)) ? 'confirm' : isSat(q) !== isSat(best) && q.start.slice(0, 16) !== best.start.slice(0, 16) ? 'sat' : compare(ident(q), ident(best)).dxcc === 'nao' ? 'country' : two(q) ? 'two' : undefined;
      out.set(q, { group: n, keep: q === best || !!doubt, first: q === g[0], ...(doubt ? { doubt } : {}) });
    }
  }
  return out;
}

/** Os grupos, cada um com todos os QSOs do mesmo indicativo, banda e modo (`all`). */
function groupsOf(log: Qso[], ms: number): { g: Qso[]; all: Qso[] }[] {
  const sorted = [...log].sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : (a.id ?? 0) - (b.id ?? 0)));
  const keys = new Map<string, { all: Qso[]; near: Qso[][] }>();
  const out: { g: Qso[]; all: Qso[] }[] = [];
  for (const q of sorted) {
    const k = `${q.call.toUpperCase()}|${q.band}|${q.mode}`;
    let e = keys.get(k);
    if (!e) keys.set(k, (e = { all: [], near: [] }));
    e.all.push(q);
    const ts = Date.parse(q.start);
    e.near = e.near.filter((g) => ts - Date.parse(g[0].start) < ms);
    const g = e.near.find((l) => l.every((p) => sameQso(p, q)));
    if (!g) e.near.push([q]);
    else if (g.push(q) === 2) out.push({ g, all: e.all });
  }
  return out;
}

/**
 * Dos QSOs que o operador mandou apagar como repetidos (`seen`, como estavam na lista), os que ainda são: no log de
 * agora continuam iguais e continuam repetidos. Confirmado ou alterado com a pergunta aberta não se apaga.
 */
export function stillDups(log: Qso[], seen: Qso[], ms: number): Set<number> {
  const was = new Map(seen.map((q) => [q.id, JSON.stringify(q)]));
  const out = new Set<number>();
  for (const [q, d] of dupGroups(log, ms)) if (!d.keep && q.id !== undefined && was.get(q.id) === JSON.stringify(q)) out.add(q.id);
  return out;
}

const dupWhy = (d: Dup) =>
  d.doubt === 'confirm'
    ? t('tem confirmação que o outro não tem: confira à mão')
    : d.doubt === 'sat'
      ? t('só um dos dois diz o satélite: confira à mão')
      : d.doubt === 'country'
        ? t('os dois dizem países diferentes: confira à mão')
      : d.doubt === 'two'
        ? t('pode ser cópia de dois contatos diferentes: confira à mão')
      : !d.keep
        ? t('repetido do grupo {0}', d.group)
        : d.first
          ? t('fica (o primeiro)')
          : t('fica (o mais confirmado ou completo)');

export function checkLog(log: Qso[], o: Partial<CheckOptions> = {}): Issue[] {
  const dupMs = (o.dupMinutes ?? 10) * 60_000;
  const now = (o.now ?? new Date()).getTime();
  const out: Issue[] = [];

  for (const [q, d] of dupGroups(log, dupMs)) out.push({ kind: 'dup', qso: q, group: d.group, keep: d.keep, why: dupWhy(d) });
  out.sort((a, b) => a.group! - b.group! || (a.qso.start < b.qso.start ? -1 : a.qso.start > b.qso.start ? 1 : (a.qso.id ?? 0) - (b.qso.id ?? 0)));

  for (const q of log) {
    const ts = Date.parse(q.start);
    if (!knownBand(q.band)) {
      const b = bandOf(q.freq);
      out.push({ kind: 'freq', qso: q, why: t('a banda "{0}" não existe{1}', q.band, b ? t(' (é {0})', b) : '') });
    } else if (q.freq !== undefined && isFinite(q.freq) && q.freq > 0) {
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
