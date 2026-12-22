/**
 * Alertas do cluster (Cluster Alert): cada spot novo passa pelas regras; quem bate
 * toca som, pisca a barra de tarefas, entra na lista de alertas e (se quiser) vai ao Telegram.
 */
import { httpGo } from './nethttp';
import { app } from './app.svelte';
import { cluster } from './net.svelte';
import { isTauri } from './store';
import { AlertDedupe, DEFAULT_RULES, alertText, combineRules, isQuiet, localRules, NO_QUIET, ruleMatches, type AlertRule, type Quiet } from './clusteralert';
import { alertFor, matrixIndex, type Alert } from './worked';
import { beep, flash } from './decodes.svelte';
import type { SpotItem } from './spots';
import { t } from './i18n';

export interface AlertSettings {
  enabled: boolean;
  rules: AlertRule[];
  telegramToken: string;
  telegramChat: string;
  quiet: Quiet;
}

export interface AlertHit {
  at: number;
  rule: string;
  spot: SpotItem;
  country: string;
  alert?: Alert;
}

const KEY = 'zululog.alertas';

function load(): AlertSettings {
  const def: AlertSettings = { enabled: true, rules: DEFAULT_RULES, telegramToken: '', telegramChat: '', quiet: NO_QUIET };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v ? { ...def, ...v, rules: Array.isArray(v.rules) ? localRules(v.rules) : def.rules, quiet: { ...NO_QUIET, ...v.quiet } } : def;
  } catch {
    return def;
  }
}

class AlertStore {
  cfg = $state<AlertSettings>(load());
  hits = $state<AlertHit[]>([]);
  /** Alertas que ainda não foram vistos (para o número no botão). */
  unseen = $state(0);
  private dedupe = new AlertDedupe();
  /** Refeito sempre que o log muda: QSO novo, editado, confirmado ou outro arquivo de log. */
  private index = $derived(matrixIndex(app.log));

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  private worth(s: SpotItem): { alert?: Alert; country: string } {
    const info = app.lookup(s.call);
    if (!info) return { country: '' };
    return { alert: alertFor(this.index(info), s.band, s.mode), country: info.name };
  }

  /** Liga os ganchos no cluster. */
  init() {
    cluster.wanted = (s) => {
      const { alert } = this.worth(s);
      if (alert && alert !== 'WORKED' && alert !== 'CONFIRMED') return true;
      return this.cfg.rules.some((r) => r.enabled && (r.calls.trim() || r.words?.trim()) && ruleMatches(r, s, alert));
    };
    cluster.onSpot = (s, again) => this.check(s, again);
  }

  /** `again`: o mesmo spot de há pouco. Vale para a regra que ainda não tinha batido (o comentário agora diz IOTA). */
  check(s: SpotItem, again = false) {
    if (!this.cfg.enabled) return;
    if (s.call === app.station.call) return;
    const { alert, country } = this.worth(s);
    const now0 = Date.now();
    const rule = combineRules(this.cfg.rules.filter((r) => ruleMatches(r, s, alert) && this.dedupe.fresh(s, now0, r.id, again)), s, alert);
    if (!rule) return;
    this.hits = [{ at: Date.now(), rule: rule.name, spot: s, country, alert }, ...this.hits].slice(0, 100);
    this.unseen++;
    const now = new Date();
    if (isQuiet(this.cfg.quiet, now.getHours() * 60 + now.getMinutes(), alert)) return;
    const text = alertText(rule.name, s, country);
    app.notify('🔔 ' + text);
    if (rule.sound) beep(alert === 'NEW_ONE' ? 'NEW_ONE' : 'NEW_BAND');
    void flash();
    if (rule.telegram) void this.telegram(text).catch(() => undefined);
  }

  /** Manda pelo bot do Telegram (token do @BotFather e o id do chat). */
  async telegram(text: string, to: Pick<AlertSettings, 'telegramToken' | 'telegramChat'> = this.cfg): Promise<void> {
    const token = to.telegramToken.trim();
    const chat = to.telegramChat.trim();
    if (!token || !chat || !isTauri()) return;
    const r = await httpGo(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: `ZuluLog ${app.station.call}: ${text}`, disable_web_page_preview: true }),
    }, 30_000);
    if (!r.ok) throw new Error(t('o Telegram respondeu {0}', r.status));
  }

  seen() {
    this.unseen = 0;
  }
}

export const alerts = new AlertStore();
