/** Estado do registro opcional de uso (ver registro.ts). */
import { app, VERSION } from './app.svelte';
import { lang } from './i18n';
import { normCall, parseRegistro, REGISTRO_URL, registroPayload, shouldSend, type RegistroCfg } from './registro';

const KEY = 'zululog.registro';

class Registro {
  cfg = $state<RegistroCfg>(parseRegistro(typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null));
  /** pergunta aberta na tela */
  asking = $state(false);
  busy = $state(false);

  private save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  /** Na abertura: pergunta uma vez (depois do assistente) ou manda se a versão mudou. */
  init() {
    setTimeout(() => {
      // desligou sem internet: o pedido de apagar ainda não chegou ao servidor
      if (this.cfg.choice === 'no' && this.cfg.sentCall) void this.forget();
      else if (this.cfg.choice === '' && normCall(app.station.call) && !app.wizardOpen) this.asking = true;
      else void this.send();
    }, 15_000);
  }

  async answer(yes: boolean, email = '') {
    this.asking = false;
    this.cfg = { ...this.cfg, choice: yes ? 'yes' : 'no', email: yes ? email.trim() : '' };
    this.save();
    if (yes) await this.send();
    else if (this.cfg.sentCall) await this.forget();
  }

  /** Liga ou desliga pelas Configurações. Ao desligar, pede ao servidor para apagar. */
  async set(yes: boolean, email: string) {
    this.cfg = { ...this.cfg, choice: yes ? 'yes' : 'no', email: email.trim() };
    this.save();
    if (yes) await this.send();
    else if (this.cfg.sentCall) await this.forget();
  }

  async send() {
    const call = app.station.call;
    if (this.busy || !shouldSend(this.cfg, VERSION, call)) return;
    this.busy = true;
    try {
      const body = registroPayload(call, VERSION, lang, app.station.grid, this.cfg.email);
      const r = await this.post(body);
      if (r) {
        this.cfg = { ...this.cfg, sentVersion: VERSION, sentCall: body.call, sentEmail: body.email };
        this.save();
      }
    } finally {
      this.busy = false;
    }
  }

  private async forget() {
    const ok = await this.post({ call: this.cfg.sentCall, remove: true });
    if (ok) {
      this.cfg = { ...this.cfg, sentVersion: '', sentCall: '', sentEmail: '' };
      this.save();
    }
  }

  private async post(body: unknown): Promise<boolean> {
    try {
      const { fetch } = await import('@tauri-apps/plugin-http');
      const r = await fetch(REGISTRO_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': `ZuluLog/${VERSION}` },
        body: JSON.stringify(body),
      });
      return r.ok;
    } catch {
      return false; // sem internet ou servidor fora: tenta de novo na próxima abertura
    }
  }
}

export const registro = new Registro();
