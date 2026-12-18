import { t } from './i18n';
/**
 * Preferências (bandas/modos preferidos, limpar ao girar o VFO) e PTT pelo teclado.
 */
import { isTauri } from './store';
import { parsePrefs, keyName, PTT_MAX_MS, type Prefs } from './prefs';
import { rig } from './rig.svelte';
import { voice } from './voice.svelte';
import { app } from './app.svelte';

const KEY = 'zululog.prefs';

class PrefsStore {
  cfg = $state<Prefs>(parsePrefs(localStorage.getItem(KEY)));
  /** Transmitindo pela tecla agora. */
  tx = $state(false);
  private cut: ReturnType<typeof setTimeout> | undefined;

  save(p: Prefs) {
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
    if (on && (!isTauri() || !rig.live.connected || rig.active?.kind === 'wsjtx')) {
      app.notify(t('PTT pela tecla: o rádio precisa estar ligado no ZuluLog pelo CAT'), 'erro');
      return;
    }
    this.tx = on;
    if (on) this.cut = setTimeout(() => void this.ptt(false), PTT_MAX_MS);
    try {
      const { invoke } = await import('@tauri-apps/api/core');
      await invoke('rig_ptt', { on, line: this.line() });
    } catch (e) {
      this.tx = false;
      app.notify(t('O rádio não aceitou o PTT: {0}', String(e)), 'erro');
      if (on) await import('@tauri-apps/api/core').then(({ invoke }) => invoke('rig_ptt', { on: false, line: this.line() })).catch(() => {});
    }
  }

  /** true = a tecla era o PTT (e não deve digitar nada). */
  keydown(e: KeyboardEvent): boolean {
    const k = this.cfg.pttKey;
    if (!k || keyName(e) !== k || e.ctrlKey || e.altKey || e.metaKey) return false;
    e.preventDefault();
    if (e.repeat) return true;
    void this.ptt(this.cfg.pttToggle ? !this.tx : true);
    return true;
  }

  keyup(e: KeyboardEvent): boolean {
    const k = this.cfg.pttKey;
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
