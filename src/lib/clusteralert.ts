/** Regras de alerta do cluster (como o Cluster Alert do Log4OM). */
import { factoryName, t } from './i18n';
import type { Alert } from './worked';
import type { SpotItem } from './spots';
import { modeGroup } from './bands';
import type { RefNeed, RefProg } from './spotrefs';

export type Level = 'NEW_ONE' | 'NEW_BAND' | 'NEW_MODE' | 'NEW_SLOT' | 'ANY';
export type Group = 'PHONE' | 'CW' | 'DIGI';

export interface AlertRule {
  id: string;
  name: string;
  /** O nome ainda é o de fábrica (acompanha o idioma). */
  std?: boolean;
  enabled: boolean;
  /** Indicativos separados por vírgula/espaço, com * (ex.: "PY0F*, 3Y0J"). Vazio = qualquer. */
  calls: string;
  /** Palavras no comentário do spot, separadas por vírgula, com * (ex.: "IOTA, POTA, SA-*"). Vazio = qualquer. */
  words?: string;
  /** Só com referência destes programas no comentário, e que falte no log. Vazio = não olha. */
  refs?: RefProg[];
  /** Vale também a referência já trabalhada que ainda não foi confirmada. */
  refUnconf?: boolean;
  /** O que o spot vale para o log. Vazio = qualquer. */
  levels: Level[];
  /** Bandas ("20m"…). Vazio = todas. */
  bands: string[];
  /** Grupos de modo. Vazio = todos. */
  groups: Group[];
  sound: boolean;
  telegram: boolean;
}

export const LEVEL_LABEL: Record<Level, string> = {
  NEW_ONE: 'País novo',
  NEW_BAND: 'Banda nova',
  NEW_MODE: 'Modo novo',
  NEW_SLOT: 'Banda/modo novo',
  ANY: 'Qualquer (até já trabalhado)',
};

/** Regras de fábrica: id → nome original (a chave da tradução). */
const RULE_NAMES: Record<string, string> = { 'novo-pais': 'País novo', 'banda-modo': 'Banda ou modo novo', vigiados: 'Indicativos vigiados', referencia: 'Referência nova' };

/** Regras guardadas: a de fábrica que ninguém renomeou acompanha o idioma da tela. */
export const localRules = (rules: AlertRule[]): AlertRule[] =>
  rules.map((r) => (RULE_NAMES[r.id] ? { ...r, ...factoryName(r.name, RULE_NAMES[r.id], r.std) } : r));

export const DEFAULT_RULES: AlertRule[] = [
  { id: 'novo-pais', name: t('País novo'), std: true, enabled: true, calls: '', levels: ['NEW_ONE'], bands: [], groups: [], sound: true, telegram: true },
  { id: 'banda-modo', name: t('Banda ou modo novo'), std: true, enabled: true, calls: '', levels: ['NEW_BAND', 'NEW_MODE'], bands: [], groups: [], sound: true, telegram: false },
  { id: 'vigiados', name: t('Indicativos vigiados'), std: true, enabled: false, calls: 'PY0F*, 3Y0J', levels: ['ANY'], bands: [], groups: [], sound: true, telegram: true },
  { id: 'referencia', name: t('Referência nova'), std: true, enabled: false, calls: '', refs: ['IOTA'], levels: ['ANY'], bands: [], groups: [], sound: true, telegram: false },
];

/** Quem já tinha regras guardadas recebe a de referência uma vez, desligada; se apagar, ela não volta. */
export const withRefRule = (rules: AlertRule[]): AlertRule[] =>
  rules.some((r) => r.id === 'referencia') ? rules : [...rules, { ...DEFAULT_RULES.find((r) => r.id === 'referencia')! }];

/** Horário de silêncio (hora do PC): o alerta só entra na lista. */
export interface Quiet {
  on: boolean;
  from: string;
  to: string;
  /** País novo avisa mesmo assim. */
  dx: boolean;
}
export const NO_QUIET: Quiet = { on: false, from: '22:00', to: '07:00', dx: false };

/** `min`: minutos desde a meia-noite. O fim não entra, e passar da meia-noite vale (22:00 às 07:00). */
export function isQuiet(q: Quiet, min: number, alert?: Alert): boolean {
  const at = (s: string) => {
    const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(s);
    return m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  };
  const [a, b] = [at(q.from), at(q.to)];
  if (!q.on || Number.isNaN(a) || Number.isNaN(b) || a === b) return false;
  if (q.dx && alert === 'NEW_ONE') return false;
  return a < b ? min >= a && min < b : min >= a || min < b;
}

/** "PY0F*, 3Y0J" contra o indicativo (sem diferença de maiúscula). */
export function callMatches(list: string, call: string): boolean {
  const pats = list.toUpperCase().split(/[\s,;]+/).filter(Boolean);
  if (!pats.length) return true;
  const c = call.toUpperCase();
  return pats.some((p) => {
    // só letras, números, / e os curingas * e ? valem; o resto é tirado
    const re = p.replace(/[^A-Z0-9/*?]/g, '').replace(/\*/g, '.*').replace(/\?/g, '.');
    return new RegExp('^' + re + '$').test(c);
  });
}

/**
 * "IOTA, POTA, SA-*" contra o comentário do spot. Vale a palavra inteira (SOTA não bate em "MINNESOTA"),
 * sem diferença de maiúscula nem de acento; a vírgula separa, então "5 W" é uma expressão só.
 */
export function commentMatches(list: string | undefined, comment: string | undefined): boolean {
  const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const pats = norm(list ?? '').split(/[,;]/).map((p) => p.trim()).filter((p) => /[^*?\s]/.test(p));
  if (!pats.length) return true;
  const text = norm(comment ?? '');
  return pats.some((p) => {
    const re = p.replace(/[.+^${}()|[\]\\/-]/g, '\\$&').replace(/\*/g, '[A-Z0-9/-]*').replace(/\?/g, '[A-Z0-9]');
    return new RegExp(`(?<![A-Z0-9])${re}(?![A-Z0-9])`).test(text);
  });
}

type RuleSpot = Pick<SpotItem, 'call' | 'band' | 'mode'> & { comment?: string; needs?: RefNeed[] };

/** As referências do spot que interessam à regra. */
export const ruleRefs = (r: AlertRule, s: RuleSpot): RefNeed[] =>
  r.refs?.length ? (s.needs ?? []).filter((n) => r.refs!.includes(n.prog) && (n.need === 'new' || !!r.refUnconf)) : [];

/** O spot dispara a regra? `alert` = o que ele vale (undefined = país desconhecido). */
export function ruleMatches(r: AlertRule, s: RuleSpot, alert: Alert | undefined): boolean {
  if (!r.enabled) return false;
  if (!callMatches(r.calls, s.call)) return false;
  if (!commentMatches(r.words, s.comment)) return false;
  if (r.refs?.length && !ruleRefs(r, s).length) return false;
  if (r.bands.length && !r.bands.includes(s.band)) return false;
  if (r.groups.length && !r.groups.includes(modeGroup(s.mode))) return false;
  if (!r.levels.length || r.levels.includes('ANY')) return true;
  if (!alert) return false;
  // "banda/modo novo" também vale para banda nova e modo novo (são mais fortes)
  if (r.levels.includes(alert as Level)) return true;
  return r.levels.includes('NEW_SLOT') && (alert === 'NEW_BAND' || alert === 'NEW_MODE');
}

/**
 * O alerta de um spot: junta todas as regras que bateram (toca se uma toca, vai ao Telegram se uma
 * manda). Um vigiado que também é banda nova não pode perder o Telegram por causa da ordem das regras.
 */
export function combineRules(rules: AlertRule[], s: RuleSpot, alert: Alert | undefined): Pick<AlertRule, 'name' | 'sound' | 'telegram'> | undefined {
  const hit = rules.filter((r) => ruleMatches(r, s, alert));
  if (!hit.length) return undefined;
  return { name: hit.map((r) => r.name).join(' + '), sound: hit.some((r) => r.sound), telegram: hit.some((r) => r.telegram) };
}

/** Não repetir o mesmo alerta (indicativo + banda + modo, em cada regra) dentro de `ms`. */
export class AlertDedupe {
  private seen = new Map<string, number>();
  constructor(private ms = 30 * 60_000) {}
  fresh(s: Pick<SpotItem, 'call' | 'band' | 'mode'>, now = Date.now(), rule = '', again = false): boolean {
    const k = `${s.call}|${s.band}|${modeGroup(s.mode)}|${rule}`;
    const last = this.seen.get(k);
    if (last !== undefined && now - last < this.ms) {
      // `again`: a estação não saiu do ar. Enquanto ela ficar, o mesmo alerta não volta de meia em meia hora
      if (again) this.seen.set(k, now);
      return false;
    }
    this.seen.set(k, now);
    if (this.seen.size > 2000) for (const [key, at] of this.seen) if (now - at > this.ms) this.seen.delete(key);
    return true;
  }
}

/** Texto da mensagem (Telegram e aviso). */
export function alertText(rule: string, s: Pick<SpotItem, 'call' | 'band' | 'mode' | 'freqKhz' | 'spotter' | 'comment'>, country: string): string {
  return `${rule}: ${s.call} ${s.freqKhz.toFixed(1)} kHz ${s.band} ${s.mode}${country ? ' — ' + country : ''} (${t('de {0}', s.spotter)}${s.comment ? ': ' + s.comment : ''})`;
}
