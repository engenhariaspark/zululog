/**
 * Manipulador de CW: WinKeyer, linha DTR/RTS de uma porta COM, ou o próprio rádio (CAT).
 * O trabalho de tempo fica no Rust (keyer.rs e rig.rs); aqui ficam a configuração,
 * as memórias F1–F8 e as macros.
 */
import { isTauri } from './store';
import { app } from './app.svelte';
import { rig } from './rig.svelte';
import { DEFAULT_MEMORIES, expandCw, type CwMemory } from './cwmacro';
import { t } from './i18n';

export type KeyerKind = 'off' | 'winkeyer' | 'serial' | 'cat' | 'catline';

export interface KeyerSettings {
  kind: KeyerKind;
  port: string;
  line: 'dtr' | 'rts';
  invert: boolean;
  wpm: number;
  /** 599 → 5NN no {RST} e no {NR}. */
  cut: boolean;
  memories: CwMemory[];
}

export const KEYER_KIND_LABEL: Record<KeyerKind, string> = {
  off: t('Desligado'),
  winkeyer: t('WinKeyer (K1EL) numa porta COM'),
  serial: t('Linha DTR/RTS de outra porta COM'),
  cat: t('Pelo rádio (CAT: Kenwood, Elecraft, Icom, Hamlib)'),
  catline: t('Linha DTR/RTS da porta do CAT'),
};

const KEY = 'zululog.cw';

function load(): KeyerSettings {
  const def: KeyerSettings = { kind: 'off', port: '', line: 'dtr', invert: false, wpm: 22, cut: true, memories: DEFAULT_MEMORIES };
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!v) return def;
    const mem = Array.isArray(v.memories) ? v.memories : [];
    // só os campos do manipulador: até a 0.31.5 o treino de CW gravava os dele na mesma chave
    const own = Object.fromEntries(Object.keys(def).filter((k) => v[k] !== undefined).map((k) => [k, v[k]]));
    return { ...def, ...own, memories: DEFAULT_MEMORIES.map((d, i) => ({ ...d, ...(mem[i] ?? {}) })) };
  } catch {
    return def;
  }
}

class KeyerStore {
  cfg = $state<KeyerSettings>(load());
  busy = $state(false);
  connected = $state(false);
  error = $state<string | null>(null);
  /** Texto que está saindo agora (para mostrar na barra). */
  sending = $state('');
  /** Indicativo do QSO que o {LOG} vai gravar quando a mensagem acabar ('' = nenhum). */
  private pendingLog = '';
  private started = false;

  get viaRig() {
    return this.cfg.kind === 'cat' || this.cfg.kind === 'catline';
  }

  get on() {
    return this.cfg.kind !== 'off';
  }

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  async init() {
    if (!isTauri() || this.started) return;
    this.started = true;
    const { listen } = await import('@tauri-apps/api/event');
    await listen<{ connected: boolean; busy: boolean; wpm: number; error: string | null }>('keyer-state', (e) => {
      const p = e.payload;
      this.connected = p.connected;
      this.error = p.error;
      const was = this.busy;
      this.busy = p.busy;
      if (was && !p.busy) {
        this.sending = '';
        this.finishLog(!p.error);
      }
    });
    await this.apply();
  }

  /** Fim da mensagem com {LOG}: grava, se na tela ainda estiver o QSO de quando ela começou. */
  private finishLog(ok: boolean) {
    const call = this.pendingLog;
    this.pendingLog = '';
    if (!call || !ok) return;
    if (app.draft.call === call) app.saveSignal++;
    else app.notify(t('Não gravei {0}: o indicativo mudou enquanto a mensagem de CW saía', call), 'erro');
  }

  /** Liga o manipulador conforme a configuração. */
  async apply() {
    if (!isTauri()) return;
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('keyer_disconnect');
    this.error = null;
    this.connected = this.viaRig;
    if (this.cfg.kind !== 'winkeyer' && this.cfg.kind !== 'serial') return;
    try {
      await invoke('keyer_connect', {
        config: { kind: this.cfg.kind, port: this.cfg.port, line: this.cfg.line, invert: this.cfg.invert, wpm: this.cfg.wpm },
      });
    } catch (e) {
      this.error = String(e);
    }
  }

  /** Manda um texto (com macros). */
  async send(raw: string) {
    if (!this.on) {
      app.notify(t('Ligue o manipulador de CW em Configurações → CW'), 'erro');
      return;
    }
    const d = app.draft;
    const st = app.station;
    const { text, log } = expandCw(
      raw,
      { myCall: st.call, myName: st.name, myQth: st.city || st.qth, myGrid: st.grid, call: d.call, name: d.name, rst: d.rstSent },
      this.cfg.cut,
    );
    if (!text && log) {
      app.saveSignal++;
      return;
    }
    if (!text) return;
    this.sending = text;
    // outra mensagem por cima não cancela o {LOG} da que ainda está saindo
    if (log) this.pendingLog = d.call;
    else if (!this.busy) this.pendingLog = '';
    if (!isTauri()) {
      // modo navegador: só mostra o que sairia
      this.busy = true;
      setTimeout(() => {
        this.busy = false;
        this.sending = '';
        this.finishLog(true);
      }, 800);
      return;
    }
    const { invoke } = await import('@tauri-apps/api/core');
    try {
      if (this.viaRig) {
        if (!rig.live.connected) throw new Error(t('o rádio não está conectado'));
        await invoke('rig_send_cw', { text, wpm: this.cfg.wpm, line: this.cfg.kind === 'catline' ? this.cfg.line : '' });
      } else {
        await invoke('keyer_send', { text });
      }
    } catch (e) {
      this.sending = '';
      this.pendingLog = '';
      this.error = String(e);
      app.notify(t('CW: {0}', String(e)), 'erro');
    }
  }

  sendMemory(i: number) {
    const m = this.cfg.memories[i];
    if (m) void this.send(m.text);
  }

  async stop() {
    this.pendingLog = '';
    this.sending = '';
    if (!isTauri()) {
      this.busy = false;
      return;
    }
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke(this.viaRig ? 'rig_stop_cw' : 'keyer_stop').catch(() => undefined);
  }

  async setWpm(w: number) {
    this.cfg.wpm = Math.max(5, Math.min(60, Math.round(w)));
    this.save();
    if (isTauri() && !this.viaRig && this.connected) {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('keyer_wpm', { wpm: this.cfg.wpm }).catch(() => undefined);
    }
  }
}

export const keyer = new KeyerStore();
