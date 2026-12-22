/** Clubes (SKCC, CWops, FISTS, 10-10, LABRE…): listas de sócios para marcar o indicativo. */
import { t } from './i18n';

/** Campos ADIF que guardam o número de sócio. */
export const CLUB_ADIF = ['', 'SKCC', 'FISTS', 'TEN_TEN', 'UKSMG'] as const;
export type ClubAdif = (typeof CLUB_ADIF)[number];

export interface Club {
  id: string;
  name: string;
  /** Campo ADIF onde vai o número de sócio no QSO ('' = nenhum). */
  adif: ClubAdif;
  enabled: boolean;
  /** Quantos sócios na lista carregada. */
  count: number;
  /** Data em que a lista foi carregada (AAAA-MM-DD). */
  loaded: string;
}

export interface ClubPreset {
  name: string;
  adif: ClubAdif;
  /** Onde baixar a lista. */
  where: string;
}

export const CLUB_PRESETS: ClubPreset[] = [
  { name: 'SKCC', adif: 'SKCC', where: 'skccgroup.com → Membership → Member list (skcclist.txt)' },
  { name: 'CWops', adif: '', where: 'cwops.org → Roster (CSV)' },
  { name: 'FOC', adif: '', where: 'g4foc.org → Members' },
  { name: 'FISTS', adif: 'FISTS', where: 'fists.org → Members list' },
  { name: '10-10', adif: 'TEN_TEN', where: 'ten-ten.org → Roster' },
  { name: 'LABRE', adif: '', where: t('lista do clube (indicativo e número por linha)') },
];

const CALL_RE = /^(?:[A-Z0-9]{1,4}\/)?[A-Z0-9]{0,3}\d{1,2}[A-Z]{1,5}(?:\/[A-Z0-9]{1,4})?$/;

/** Indicativo-base: "PY2XX/P" → "PY2XX", "CT/PY2XX" → "PY2XX". */
export function baseCall(call: string): string {
  const parts = call.toUpperCase().trim().split('/').filter(Boolean);
  if (parts.length <= 1) return parts[0] ?? '';
  // a parte com letra e número que for mais comprida
  const good = parts.filter((p) => /\d/.test(p) && /[A-Z]/.test(p));
  return (good.length ? good : parts).reduce((a, b) => (b.length > a.length ? b : a));
}

/**
 * Lê uma lista de sócios em texto ou CSV: em cada linha, o primeiro indicativo e o
 * primeiro número (com a letra do SKCC, "1234T") viram uma entrada.
 */
export function parseRoster(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const tk = line
      .toUpperCase()
      .split(/[\s,;\t|"]+/)
      .filter(Boolean);
    let call = '';
    let nr = '';
    for (const x of tk) {
      if (!nr && /^\d{1,6}[A-Z]?$/.test(x) && !(CALL_RE.test(x) && /[A-Z]\d|\d[A-Z]{2}/.test(x))) nr = x;
      else if (!call && CALL_RE.test(x) && /[A-Z]/.test(x) && /\d/.test(x)) call = baseCall(x);
      if (call && nr) break;
    }
    if (call && !out.has(call)) out.set(call, nr);
  }
  return out;
}

/** Lista guardada em texto compacto ("CALL NR" por linha). */
export function rosterToText(m: Map<string, string>): string {
  return [...m].map(([c, n]) => (n ? `${c} ${n}` : c)).join('\n');
}

export interface Membership {
  club: Club;
  nr: string;
}

export function memberships(call: string, clubs: Club[], rosters: Map<string, Map<string, string>>): Membership[] {
  const b = baseCall(call);
  if (b.length < 3) return [];
  const out: Membership[] = [];
  for (const c of clubs) {
    if (!c.enabled) continue;
    const r = rosters.get(c.id);
    if (r?.has(b)) out.push({ club: c, nr: r.get(b) ?? '' });
  }
  return out;
}

/** Campos ADIF (SKCC, FISTS…) com o número de sócio do indicativo. */
export function clubExtra(list: Membership[]): Record<string, string> {
  const e: Record<string, string> = {};
  for (const m of list) if (m.club.adif && m.nr) e[m.club.adif] = m.nr;
  return e;
}
