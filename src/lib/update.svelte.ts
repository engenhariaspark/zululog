/** Aviso de versão nova: olha a última release no GitHub (uma vez por dia). */
import { VERSION } from './app.svelte';
import { isTauri } from './store';
import { compareVersions } from './version';
import { t } from './i18n';

export const REPO = 'engenhariaspark/zululog';
const KEY = 'zululog.update';

class Updater {
  latest = $state<{ version: string; url: string } | null>(null);
  checking = $state(false);
  error = $state('');
  /** Versão que o usuário mandou não avisar mais. */
  skipped = $state(localStorage.getItem(KEY + '.skip') ?? '');

  get available(): boolean {
    return !!this.latest && compareVersions(this.latest.version, VERSION) > 0 && this.latest.version !== this.skipped;
  }

  /** `force`: o botão "Procurar agora" ignora o intervalo de um dia. */
  async check(force = false) {
    if (!isTauri()) return;
    const last = Number(localStorage.getItem(KEY + '.last') ?? 0);
    if (!force && Date.now() - last < 20 * 3600_000) {
      const cached = localStorage.getItem(KEY + '.latest');
      if (cached) this.latest = JSON.parse(cached);
      return;
    }
    this.checking = true;
    this.error = '';
    try {
      const { fetch } = await import('@tauri-apps/plugin-http');
      const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { Accept: 'application/vnd.github+json', 'User-Agent': `ZuluLog/${VERSION}` },
      });
      if (!r.ok) throw new Error(t('o GitHub respondeu {0}', r.status));
      const j = (await r.json()) as { tag_name: string; html_url: string };
      this.latest = { version: j.tag_name.replace(/^v/i, ''), url: j.html_url };
      localStorage.setItem(KEY + '.latest', JSON.stringify(this.latest));
      localStorage.setItem(KEY + '.last', String(Date.now()));
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    } finally {
      this.checking = false;
    }
  }

  async download() {
    if (!this.latest) return;
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('open_url', { url: this.latest.url }).catch(() => undefined);
  }

  skip() {
    if (!this.latest) return;
    this.skipped = this.latest.version;
    localStorage.setItem(KEY + '.skip', this.skipped);
  }
}

export const updater = new Updater();
