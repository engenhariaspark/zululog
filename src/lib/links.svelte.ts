/** Ligação com outros programas: N1MM, FLDigi, JS8Call, repasse a outro programa e abrir programas junto. */
import { app } from './app.svelte';
import { rig } from './rig.svelte';
import { isTauri } from './store';
import { bandOf, MODES } from './bands';
import { adifLine } from './online';
import { t } from './i18n';
import { emptyLinks, fldigiMode, type LinkSettings } from './linkcfg';

export type { LinkSettings } from './linkcfg';

const KEY = 'zululog.programas';

function load(): LinkSettings {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<LinkSettings>;
    return { ...emptyLinks, ...v, programs: Array.isArray(v.programs) ? v.programs : [] };
  } catch {
    return { ...emptyLinks, programs: [] };
  }
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('./native');
  return invoke<T>(cmd, args);
}

class Links {
  cfg = $state<LinkSettings>(load());
  /** erros de porta das escutas */
  errors = $state<string[]>([]);
  fldigi = $state<{ ok: boolean; call: string; freqHz: number; modem: string; error: string }>({ ok: false, call: '', freqHz: 0, modem: '', error: '' });
  private timer: ReturnType<typeof setInterval> | undefined;
  private lastCall = '';
  private started = false;
  private polling = false;
  /** muda a cada apply(): a resposta de uma consulta feita antes não vale mais (0.38.2) */
  private gen = 0;

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  async init() {
    if (this.started || !isTauri()) return;
    this.started = true;
    const { listen } = await import('./native');
    await listen<{ source: string; adif: string }>('link-qso', (e) => app.queueExternal(e.payload.source, e.payload.adif));
    // mensagem de outro micro recusada (padrão: só deste PC); vale também para o WSJT-X
    await listen<{ ip: string; porta: number; programa: string }>('udp-recusado', (e) =>
      app.notify(t('Recusei dados do {0} vindos de outro micro ({1}). Se é seu, marque "Aceitar também de outro micro da rede" nas Configurações.', e.payload.programa, e.payload.ip), 'erro'),
    );
    app.qsoAddedHooks.push((q) => void this.forward(adifLine(q, app.station.call)));
    await this.apply();
    await this.launchAll(false);
  }

  /** Liga/desliga as escutas e a consulta ao FLDigi conforme a configuração. */
  async apply() {
    if (!isTauri()) return;
    this.gen++;
    clearInterval(this.timer);
    if (!this.cfg.fldigi) this.lastCall = '';
    this.errors = await invoke<string[]>('links_start', {
      config: { n1mm: this.cfg.n1mm, n1mmPort: Number(this.cfg.n1mmPort) || 12060, js8: this.cfg.js8, js8Port: Number(this.cfg.js8Port) || 2242, lan: !!this.cfg.lan },
    }).catch((e) => [String(e)]);
    clearInterval(this.timer);
    this.fldigi = { ok: false, call: '', freqHz: 0, modem: '', error: '' };
    if (this.cfg.fldigi) this.timer = setInterval(() => void this.pollFldigi(), 2000);
  }

  private async pollFldigi() {
    if (this.polling) return;
    this.polling = true;
    const gen = this.gen;
    try {
      const s = await invoke<{ call: string; freq_hz: number; modem: string; name: string }>('fldigi_poll', {
        host: this.cfg.fldigiHost || '127.0.0.1',
        port: Number(this.cfg.fldigiPort) || 7362,
      });
      // desligado, ou outro endereço, enquanto a resposta vinha
      if (gen !== this.gen) return;
      this.fldigi = { ok: true, call: s.call, freqHz: s.freq_hz, modem: s.modem, error: '' };
      const call = s.call.trim().toUpperCase();
      // indicativo novo na tela do FLDigi: vai para o QSO (sem atropelar o que o operador digitou)
      if (call && call !== this.lastCall && (!app.draft.call || app.draft.call === this.lastCall)) {
        // troca também a ficha: o nome e o QTH preenchidos para o anterior não ficam neste
        app.setCall(call);
        if (s.name.trim()) app.fillAuto(call, { name: s.name.trim() });
      }
      this.lastCall = call;
      // sem CAT no Papa Yankee Logger, a frequência e o modo vêm do FLDigi
      if (!rig.live.connected && s.freq_hz > 0) {
        const mhz = s.freq_hz / 1e6;
        if (!app.locks.freq) app.draft.freq = mhz.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
        const b = bandOf(mhz);
        if (b && !app.locks.band) app.draft.band = b;
        const m = fldigiMode(s.modem);
        if (m && MODES.some((x) => x.mode === m) && !app.locks.mode && m !== app.draft.mode) app.setMode(m);
      }
    } catch (e) {
      if (gen === this.gen) this.fldigi = { ...this.fldigi, ok: false, error: String(e) };
    } finally {
      this.polling = false;
    }
  }

  /** Repassa o QSO gravado a outro programa (GridTracker…). */
  async forward(adif: string) {
    if (!this.cfg.forward || !isTauri() || !this.cfg.fwdHost.trim()) return;
    await invoke('link_forward', { host: this.cfg.fwdHost, port: Number(this.cfg.fwdPort) || 2238, adif }).catch((e) =>
      app.notify(t('Repasse do QSO falhou: {0}', String(e)), 'erro'),
    );
  }

  /** Abre os programas marcados (`all` = também os desmarcados, pelo botão "Abrir todos agora"). */
  async launchAll(all: boolean) {
    if (!isTauri()) return;
    const opened: string[] = [];
    for (const p of this.cfg.programs) {
      if (!p.path.trim() || (!all && !p.auto)) continue;
      try {
        if (await invoke<boolean>('launch_program', { path: p.path, args: p.args ?? '' })) opened.push(p.name || p.path.split(/[\\/]/).pop() || p.path);
      } catch (e) {
        app.notify(String(e), 'erro');
      }
    }
    if (opened.length) app.notify(t('Abri: {0}', opened.join(', ')));
  }
}

export const links = new Links();
