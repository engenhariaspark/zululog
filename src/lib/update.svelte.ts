/**
 * Atualização do programa.
 * - Procura pelo atualizador do Tauri (latest.json da última release, assinado com a chave
 *   do ZuluLog): achou versão nova → baixa, confere a assinatura, faz backup do log e instala.
 * - Se o atualizador não responder (release antiga sem latest.json, GitHub fora…), cai no
 *   aviso antigo pela API do GitHub, com botão que abre a página da versão.
 */
import { VERSION, app } from './app.svelte';
import { isTauri } from './store';
import { httpGo } from './nethttp';
import { compareVersions } from './version';
import { t } from './i18n';

export const REPO = 'engenhariaspark/zululog';
const KEY = 'zululog.update';

type Latest = { version: string; url: string; notes?: string; auto: boolean };
/** Só o que usamos do objeto Update do plugin. */
type PluginUpdate = {
  version: string;
  body?: string;
  download(cb?: (e: { event: string; data?: { contentLength?: number; chunkLength?: number } }) => void): Promise<void>;
  install(): Promise<void>;
};

/** A última resposta guardada; estragada ou incompleta = nenhuma. */
export function readLatest(raw: string | null): Latest | null {
  try {
    const v = JSON.parse(raw ?? 'null') as Partial<Latest> | null;
    return v && typeof v.version === 'string' && typeof v.url === 'string' ? { version: v.version, url: v.url, notes: v.notes, auto: false } : null;
  } catch {
    return null;
  }
}

class Updater {
  latest = $state<Latest | null>(null);
  checking = $state(false);
  error = $state('');
  /** Instalando: 0–100 durante o download; -1 = conferindo/instalando. */
  progress = $state<number | null>(null);
  /** Versão que o usuário mandou não avisar mais. */
  skipped = $state(localStorage.getItem(KEY + '.skip') ?? '');
  private pending: PluginUpdate | null = null;
  /** Número da última busca: a resposta de uma antiga não desfaz a de uma mais nova (0.48.3). */
  private turn = 0;

  get available(): boolean {
    return !!this.latest && compareVersions(this.latest.version, VERSION) > 0 && this.latest.version !== this.skipped;
  }

  /** Há versão nova, mas o operador pediu para não avisar dela. */
  get muted(): boolean {
    return !!this.latest && compareVersions(this.latest.version, VERSION) > 0 && this.latest.version === this.skipped;
  }

  /** Dá para instalar sem sair do programa. */
  get automatic(): boolean {
    return !!this.pending;
  }

  /** `force`: o botão "Procurar atualização" ignora o intervalo e a versão pulada. */
  async check(force = false) {
    // instalando: procurar de novo trocaria a versão no meio do backup (0.43.1)
    if (!isTauri() || this.progress !== null || (!force && this.checking)) return;
    const me = ++this.turn;
    const old = () => me !== this.turn;
    const last = Number(localStorage.getItem(KEY + '.last') ?? 0);
    const age = Date.now() - last;
    // negativa: foi gravada com o relógio do PC adiantado
    if (!force && age >= 0 && age < 20 * 3600_000) {
      const cached = readLatest(localStorage.getItem(KEY + '.latest'));
      if (cached) {
        this.latest = cached;
        // o instalador que estava à mão é de outra versão: não entra no lugar da que a tela anuncia (0.48.1)
        if (this.pending?.version !== cached.version) this.pending = null;
        // para instalar sozinho precisa do objeto do plugin: procura de novo, em silêncio
        if (compareVersions(this.latest.version, VERSION) > 0) {
          await this.checkPlugin(old).catch(() => old() || (this.pending = null));
          if (old()) return;
          // o plugin não achou o instalador assinado: a versão publicada continua valendo, para baixar pela página (0.36.2)
          if (!this.pending) this.latest = cached;
        }
        return;
      }
      // guardado estragado: procura de novo agora
    }
    if (force) {
      this.skipped = '';
      localStorage.removeItem(KEY + '.skip');
    }
    this.checking = true;
    this.error = '';
    try {
      const known = readLatest(localStorage.getItem(KEY + '.latest'));
      await this.checkPlugin(old).catch(() => old() || (this.pending = null));
      if (old()) return;
      // sem instalador assinado para baixar não quer dizer "em dia": a página de versões é quem diz (0.36.2)
      if (!this.pending)
        try {
          await this.checkGithub(old);
        } catch (e) {
          if (old()) return;
          // sem a página não dá para dizer "em dia": mostra o erro, não guarda, e a versão nova já vista não some (0.38.2)
          this.latest = known && compareVersions(known.version, VERSION) > 0 ? known : null;
          throw e;
        }
      if (old()) return;
      localStorage.setItem(KEY + '.latest', JSON.stringify(this.latest));
      localStorage.setItem(KEY + '.last', String(Date.now()));
    } catch (e) {
      this.error = e instanceof Error ? e.message : String(e);
    } finally {
      if (!old()) this.checking = false;
    }
  }

  private async checkPlugin(old: () => boolean) {
    const { check } = await import('@tauri-apps/plugin-updater');
    const u = (await check({ timeout: 20_000 })) as PluginUpdate | null;
    if (old()) return;
    this.pending = u;
    this.latest = u
      ? { version: u.version, url: `https://github.com/${REPO}/releases/tag/v${u.version}`, notes: u.body, auto: true }
      : { version: VERSION, url: `https://github.com/${REPO}/releases/latest`, auto: true };
  }

  private async checkGithub(old: () => boolean) {
    const r = await httpGo(`https://api.github.com/repos/${REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': `ZuluLog/${VERSION}` },
    }, 30_000);
    if (!r.ok) throw new Error(t('o GitHub respondeu {0}', r.status));
    const j = JSON.parse(r.text) as { tag_name: string; html_url: string; body?: string };
    if (old()) return;
    this.latest = { version: j.tag_name.replace(/^v/i, ''), url: j.html_url, notes: j.body, auto: false };
  }

  /** Atualiza sozinho quando dá; senão abre a página da versão. */
  async install() {
    if (!this.latest) return;
    // só instala a versão que a tela anuncia (0.48.3)
    if (this.pending && this.pending.version !== this.latest.version) this.pending = null;
    if (!this.pending) {
      await this.openPage();
      return;
    }
    if (this.progress !== null) return;
    // a que o operador viu na tela é a que entra, mesmo que uma busca termine no meio (0.43.1)
    const up = this.pending;
    // trava já aqui: dois cliques não fazem dois backups nem dois downloads
    this.progress = 0;
    this.error = '';
    // uma busca ainda no ar não mexe em nada daqui para a frente
    this.turn++;
    this.checking = false;
    if (!app.dbOpen) {
      // não há log aberto para copiar; e pode ser justamente a versão nova que conserta
      this.progress = null;
      this.error = t('O log não abriu, então não dá para fazer o backup antes de atualizar. Abri a página da versão: baixe e instale por ela.');
      app.notify(this.error, 'erro');
      await this.openPage();
      return;
    }
    // o instalador fecha o programa sem perguntar: QSO pela metade se perderia (0.43.1)
    if (!(await app.mayLeave())) {
      this.progress = null;
      return;
    }
    // o que ele já aceitou perder não é perguntado outra vez
    const agreed = new Set(app.unsavedIds);
    // o log vem primeiro: sem backup, não instala
    try {
      await app.backupBefore();
    } catch (e) {
      this.progress = null;
      this.error = t('Não atualizei: o backup antes de atualizar falhou ({0})', String(e));
      app.notify(this.error, 'erro');
      return;
    }
    let total = 0;
    let got = 0;
    try {
      await up.download((ev) => {
        if (ev.event === 'Started') total = ev.data?.contentLength ?? 0;
        else if (ev.event === 'Progress') {
          got += ev.data?.chunkLength ?? 0;
          this.progress = total ? Math.min(100, Math.round((got / total) * 100)) : 0;
        }
      });
      // QSO digitado ou recebido durante o backup e o download: o instalador fecha o programa, então pergunta de novo (0.47.1)
      await app.settled();
      if (app.unsaved.length && app.unsavedIds.some((x) => !agreed.has(x)) && !(await app.mayLeave())) {
        this.progress = null;
        return;
      }
      this.progress = -1;
      await up.install();
      // no Windows o instalador fecha o programa e abre a versão nova; nos outros, reabre aqui
      const { relaunch } = await import('@tauri-apps/plugin-process');
      await relaunch();
    } catch (e) {
      this.progress = null;
      this.error = t('A atualização falhou: {0}', e instanceof Error ? e.message : String(e));
      app.notify(this.error, 'erro');
    }
  }

  async openPage() {
    if (!this.latest) return;
    const { invoke } = await import('./native');
    await invoke('open_url', { url: this.latest.url }).catch(() => undefined);
  }

  skip() {
    if (!this.latest) return;
    this.skipped = this.latest.version;
    localStorage.setItem(KEY + '.skip', this.skipped);
  }
}

export const updater = new Updater();
