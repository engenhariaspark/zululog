import { t } from './i18n';
/**
 * Preferências (bandas/modos preferidos, limpar ao girar o VFO) e PTT pelo teclado.
 */
import { isTauri } from './store';
import { parsePrefs, keyName, PTT_MAX_MS, type Prefs } from './prefs';
import { rig } from './rig.svelte';
import { voice } from './voice.svelte';
import { app } from './app.svelte';
import { sendPtt } from './pttline';

const KEY = 'zululog.prefs';

class PrefsStore {
  cfg = $state<Prefs>(parsePrefs(localStorage.getItem(KEY)));
  /** Transmitindo pela tecla agora. */
  tx = $state(false);
  /** Linha apertada pela tecla. */
  private held = '';
  /** Tecla que apertou o PTT: é ela que solta, mesmo que a configuração mude com ela presa. */
  private heldKey = '';
  private cut: ReturnType<typeof setTimeout> | undefined;

  save(p: Prefs) {
    // tecla ou modo trocados transmitindo: a tecla nova não conhece a transmissão da antiga (0.36.2)
    if (p.pttKey !== this.cfg.pttKey || p.pttToggle !== this.cfg.pttToggle) this.release();
    this.cfg = { ...p };
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  /** Linha do PTT: a mesma da voz (CAT, DTR ou RTS); com VOX, pelo CAT. */
  private line(): string {
    const l = voice.cfg.ptt;
    return l === 'vox' ? 'cat' : l;
  }

  async ptt(on: boolean) {
    if (on === this.tx) return;
    clearTimeout(this.cut);
    if (on && (!isTauri() || !rig.live.connected || rig.followsWsjtx)) {
      app.notify(t('PTT pela tecla: o rádio precisa estar ligado no Papa Yankee Logger pelo CAT'), 'erro');
      return;
    }
    this.tx = on;
    // solta a linha que apertou, mesmo que a configuração tenha mudado com a tecla presa
    if (on) this.held = this.line();
    const line = this.held;
    if (on) this.cut = setTimeout(() => void this.ptt(false), PTT_MAX_MS);
    try {
      await sendPtt(on, line, 'tecla');
    } catch (e) {
      this.tx = false;
      app.notify(t('O rádio não aceitou o PTT: {0}', String(e)), 'erro');
      if (on) await sendPtt(false, line, 'tecla').catch(() => {});
    }
  }

  /** true = a tecla era o PTT (e não deve digitar nada). */
  keydown(e: KeyboardEvent): boolean {
    const k = this.cfg.pttKey;
    if (!k || keyName(e) !== k || e.ctrlKey || e.altKey || e.metaKey) return false;
    e.preventDefault();
    if (e.repeat) return true;
    const on = this.cfg.pttToggle ? !this.tx : true;
    this.heldKey = on && !this.cfg.pttToggle ? k : '';
    void this.ptt(on);
    return true;
  }

  keyup(e: KeyboardEvent): boolean {
    const k = this.cfg.pttKey;
    if (this.heldKey && keyName(e) === this.heldKey) {
      e.preventDefault();
      this.heldKey = '';
      void this.ptt(false);
      return true;
    }
    if (!k || keyName(e) !== k) return false;
    e.preventDefault();
    if (!this.cfg.pttToggle) void this.ptt(false);
    return true;
  }

  /** Janela perdeu o foco ou Esc: nunca fica transmitindo sem ninguém segurar a tecla. */
  release() {
    if (this.tx) void this.ptt(false);
  }
}

export const prefs = new PrefsStore();
