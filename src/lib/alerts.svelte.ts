/**
 * Alertas do cluster (Cluster Alert): cada spot novo passa pelas regras; quem bate
 * toca som, pisca a barra de tarefas, entra na lista de alertas e (se quiser) vai ao Telegram.
 */
import { app } from './app.svelte';
import { cluster } from './net.svelte';
import { isTauri } from './store';
import { AlertDedupe, DEFAULT_RULES, alertText, ruleMatches, type AlertRule } from './clusteralert';
import { alertFor, matrixIndex, type Alert, type Matrix } from './worked';
import { beep, flash } from './decodes.svelte';
import type { SpotItem } from './spots';
import type { CallInfo } from './types';
import { t } from './i18n';

export interface AlertSettings {
  enabled: boolean;
  rules: AlertRule[];
  telegramToken: string;
  telegramChat: string;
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
  const def: AlertSettings = { enabled: true, rules: DEFAULT_RULES, telegramToken: '', telegramChat: '' };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    return v ? { ...def, ...v, rules: Array.isArray(v.rules) ? v.rules : def.rules } : def;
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
  private index: ((info: Pick<CallInfo, 'dxcc' | 'name'>) => Matrix) | null = null;
  private indexLen = -1;

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  private worth(s: SpotItem): { alert?: Alert; country: string } {
    const info = app.lookup(s.call);
    if (!info) return { country: '' };
    // o índice do log só é refeito quando o log muda de tamanho
    if (!this.index || this.indexLen !== app.log.length) {
      this.index = matrixIndex(app.log);
      this.indexLen = app.log.length;
    }
    return { alert: alertFor(this.index(info), s.band, s.mode), country: info.name };
  }

  /** Liga os ganchos no cluster. */
  init() {
    cluster.wanted = (s) => {
      const { alert } = this.worth(s);
      if (alert && alert !== 'WORKED' && alert !== 'CONFIRMED') return true;
      return this.cfg.rules.some((r) => r.enabled && r.calls.trim() && ruleMatches(r, s, alert));
    };
    cluster.onSpot = (s) => this.check(s);
  }

  check(s: SpotItem) {
    if (!this.cfg.enabled) return;
    if (s.call === app.station.call) return;
    const { alert, country } = this.worth(s);
    const rule = this.cfg.rules.find((r) => ruleMatches(r, s, alert));
    if (!rule || !this.dedupe.fresh(s)) return;
    this.hits = [{ at: Date.now(), rule: rule.name, spot: s, country, alert }, ...this.hits].slice(0, 100);
    this.unseen++;
    const text = alertText(rule.name, s, country);
    app.notify('🔔 ' + text);
    if (rule.sound) beep(alert === 'NEW_ONE' ? 'NEW_ONE' : 'NEW_BAND');
    void flash();
    if (rule.telegram) void this.telegram(text).catch(() => undefined);
  }

  /** Manda pelo bot do Telegram (token do @BotFather e o id do chat). */
  async telegram(text: string): Promise<void> {
    const token = this.cfg.telegramToken.trim();
    const chat = this.cfg.telegramChat.trim();
    if (!token || !chat || !isTauri()) return;
    const { fetch } = await import('@tauri-apps/plugin-http');
    const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text: `ZuluLog ${app.station.call}: ${text}`, disable_web_page_preview: true }),
    });
    if (!r.ok) throw new Error(t('o Telegram respondeu {0}', r.status));
  }

  seen() {
    this.unseen = 0;
  }
}

export const alerts = new AlertStore();
