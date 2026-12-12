/**
 * Lista de atividade do LoTW (data do último envio de cada indicativo), baixada da ARRL.
 * Fica no IndexedDB; depois de baixada uma vez, o programa atualiza sozinho a cada 7 dias.
 */
import { t } from './i18n';
import { isTauri } from './store';
import { listDelete, listGet, listPut } from './idblists';
import { LOTW_ACTIVITY_URL, lotwStatus, parseLotwActivity, type LotwStatus } from './lotwact';

const META = 'zululog.lotwatividade';
const KEY = 'lotw-atividade';
const REFRESH_DAYS = 7;

interface Meta {
  count: number;
  date: string;
}

function readMeta(): Meta | null {
  try {
    const v = JSON.parse(localStorage.getItem(META) ?? 'null');
    return v && typeof v.count === 'number' ? v : null;
  } catch {
    return null;
  }
}

class LotwActivity {
  meta = $state<Meta | null>(readMeta());
  busy = $state(false);
  msg = $state('');
  version = $state(0);
  private map: Map<string, string> | undefined;
  private loading = false;

  /** A lista na memória; lê do disco na 1ª vez e, se estiver velha, baixa de novo em segundo plano. */
  list(): Map<string, string> | undefined {
    void this.version;
    if (!this.map && this.meta && !this.loading) void this.load();
    return this.map;
  }

  /** Situação do indicativo no LoTW (ou nada, se a lista não foi baixada). */
  status(call: string): LotwStatus | undefined {
    const m = this.list();
    return m && call.trim().length >= 3 ? lotwStatus(m, call) : undefined;
  }

  private async load() {
    this.loading = true;
    try {
      const rows = await listGet<[string, string][]>(KEY);
      if (rows?.length) {
        this.map = new Map(rows);
        this.version++;
      }
    } catch {
      /* sem IndexedDB */
    }
    const age = this.meta ? (Date.now() - Date.parse(this.meta.date)) / 86_400_000 : 0;
    if (isTauri() && age >= REFRESH_DAYS) void this.download(true);
  }

  async download(quiet = false) {
    if (this.busy) return;
    this.busy = true;
    if (!quiet) this.msg = t('Baixando a lista de usuários do LoTW…');
    try {
      let text: string;
      if (isTauri()) {
        const { fetch } = await import('@tauri-apps/plugin-http');
        const r = await fetch(LOTW_ACTIVITY_URL, { headers: { 'User-Agent': 'ZuluLog' } });
        if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
        text = await r.text();
      } else {
        const r = await fetch(LOTW_ACTIVITY_URL);
        if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
        text = await r.text();
      }
      const rows = parseLotwActivity(text);
      if (rows.length < 1000) throw new Error(t('o arquivo baixado não parece a lista do LoTW'));
      await listPut(KEY, rows);
      const meta = { count: rows.length, date: new Date().toISOString().slice(0, 10) };
      localStorage.setItem(META, JSON.stringify(meta));
      this.meta = meta;
      this.map = new Map(rows);
      this.version++;
      this.msg = t('Lista do LoTW: {0} indicativos', rows.length.toLocaleString());
    } catch (e) {
      if (!quiet) this.msg = t('Não consegui baixar a lista: ') + (e instanceof Error ? e.message : String(e));
    } finally {
      this.busy = false;
    }
  }

  async remove() {
    try {
      await listDelete(KEY);
    } catch {
      /* nada */
    }
    localStorage.removeItem(META);
    this.meta = null;
    this.map = undefined;
    this.version++;
  }
}

export const lotwActivity = new LotwActivity();
