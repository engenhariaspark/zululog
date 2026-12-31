/**
 * Lista de atividade do LoTW (data do último envio de cada indicativo), baixada da ARRL.
 * Fica no IndexedDB; depois de baixada uma vez, o programa atualiza sozinho a cada 7 dias.
 */
import { httpGo } from './nethttp';
import { LOCALE, t } from './i18n';
import { isTauri } from './store';
import { listDelete, listGet, listPut } from './idblists';
import { LOTW_ACTIVITY_URL, lotwStatus, parseLotwActivity, type LotwStatus } from './lotwact';

const META = 'zululog.lotwatividade';
const KEY = 'lotw-atividade';
const REFRESH_DAYS = 7;
const RECHECK_MS = 6 * 3600_000;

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
  /** Última vez que a lista foi conferida (lida do disco ou vista se está velha). */
  private checkedAt = 0;

  /** A lista na memória; lê do disco na 1ª vez e, se estiver velha, baixa de novo em segundo plano. */
  list(): Map<string, string> | undefined {
    void this.version;
    // de tempo em tempo de novo: o programa fica aberto por dias, e a lista do disco pode ter sumido (0.36.2)
    if (this.meta && !this.loading && Math.abs(Date.now() - this.checkedAt) >= RECHECK_MS) {
      this.checkedAt = Date.now();
      void this.load();
    }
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
      // fora do cálculo da tela que chamou: ele não pode mudar estado
      await Promise.resolve();
      const rows = this.map ? undefined : await listGet<[string, string][]>(KEY);
      if (rows?.length && !this.map) {
        this.map = new Map(rows);
        this.version++;
      }
    } catch {
      /* sem IndexedDB */
    } finally {
      this.loading = false;
    }
    const age = this.meta ? (Date.now() - Date.parse(this.meta.date)) / 86_400_000 : 0;
    // data no futuro: foi baixada com o relógio do PC adiantado
    if (isTauri() && this.meta && (!this.map || age >= REFRESH_DAYS || age < -1)) void this.download(true);
  }

  async download(quiet = false) {
    if (this.busy) return;
    this.busy = true;
    if (!quiet) this.msg = t('Baixando a lista de usuários do LoTW…');
    try {
      const r = await httpGo(LOTW_ACTIVITY_URL, isTauri() ? { headers: { 'User-Agent': 'PapaYankeeLogger' } } : {}, 300_000);
      if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
      const text = r.text;
      const rows = parseLotwActivity(text);
      if (rows.length < 1000) throw new Error(t('o arquivo baixado não parece a lista do LoTW'));
      await listPut(KEY, rows);
      const meta = { count: rows.length, date: new Date().toISOString().slice(0, 10) };
      localStorage.setItem(META, JSON.stringify(meta));
      this.meta = meta;
      this.map = new Map(rows);
      this.version++;
      this.msg = t('Lista do LoTW: {0} indicativos', rows.length.toLocaleString(LOCALE));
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
