/** DX Cluster, consulta QRZ/HamQTH e backup do banco: estado e configurações. */
import { httpGo } from './nethttp';
import { isTauri } from './store';
import { addSpot, CLUSTERS, toSpotItem, type SpotItem } from './spots';
import { backupSubdir, currentLogFile } from './logfile';
import { vault } from './vault';
import { CallLookup, type CallData, type LookupSettings } from './qrz';

function load<T>(key: string, def: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? { ...def, ...(JSON.parse(v) as Partial<T>) } : def;
  } catch {
    return def;
  }
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('./native');
  return invoke<T>(cmd, args);
}

// ---------------------------------------------------------------- DX Cluster

export interface ClusterSettings {
  enabled: boolean;
  /** id de CLUSTERS ou "custom" */
  nodeId: string;
  host: string;
  port: number;
  /** comandos mandados depois do login, um por linha */
  init: string;
  /** Super Cluster: outras fontes (ids de CLUSTERS) ligadas junto com a principal. */
  extra: string[];
  /** Das fontes extras, só guardar os spots que interessam (país/banda/modo novo ou alerta). */
  extraOnlyNeeded: boolean;
}

export interface SourceState {
  connected: boolean;
  error: string | null;
}

const CLUSTER_KEY = 'zululog.cluster';

export function clusterAddress(c: ClusterSettings): { host: string; port: number } {
  const n = CLUSTERS.find((x) => x.id === c.nodeId);
  return n ? { host: n.host, port: n.port } : { host: c.host.trim(), port: Number(c.port) || 23 };
}

class ClusterStore {
  cfg = $state<ClusterSettings>(load(CLUSTER_KEY, { enabled: false, nodeId: 've7cc', host: '', port: 23, init: '', extra: [], extraOnlyNeeded: true }));
  /** Estado de cada fonte extra do Super Cluster. */
  sources = $state<Record<string, SourceState>>({});
  /** Chamado com cada spot (alertas). `again` = o mesmo de há pouco, talvez com outro comentário ou modo. */
  onSpot: ((s: SpotItem, again: boolean) => void) | null = null;
  /** O spot interessa? (para filtrar as fontes extras) */
  wanted: ((s: SpotItem) => boolean) | null = null;
  spots = $state<SpotItem[]>([]);
  lines = $state<string[]>([]);
  state = $state<{ connected: boolean; host: string; error: string | null }>({ connected: false, host: '', error: null });
  private started = false;

  async init(myCall: () => string) {
    if (!isTauri() || this.started) return;
    this.started = true;
    this.myCall = myCall;
    const { listen } = await import('./native');
    await listen<{ source?: string; spotter: string; freqKhz: number; call: string; comment: string; time: string }>('cluster-spot', (e) => {
      const s = toSpotItem(e.payload);
      if (!s) return;
      s.source = e.payload.source || 'main';
      this.takeSpot(s);
    });
    await listen<string>('cluster-line', (e) => this.addLine(e.payload));
    await listen<{ source?: string; connected: boolean; host: string; error: string | null }>('cluster-state', (e) => {
      const src = e.payload.source || 'main';
      if (src !== 'main') {
        this.sources = { ...this.sources, [src]: { connected: e.payload.connected, error: e.payload.error } };
        return;
      }
      this.state = e.payload;
      if (e.payload.error) this.addLine('⚠ ' + e.payload.error);
    });
    if (this.cfg.enabled) await this.apply();
  }

  private myCall: () => string = () => '';

  /** Junta o spot na lista (o mesmo spot de duas fontes vira um só) e avisa os alertas. */
  takeSpot(s: SpotItem) {
    if (s.source && s.source !== 'main' && this.cfg.extraOnlyNeeded && this.wanted && !this.wanted(s)) return;
    const dup = this.spots.some((x) => x.call === s.call && x.band === s.band && Math.abs(x.freqKhz - s.freqKhz) <= 1 && s.at - x.at < 120_000);
    this.spots = addSpot(this.spots, s, 600);
    this.onSpot?.(s, dup);
  }

  private addLine(l: string) {
    this.lines = [...this.lines.slice(-199), l];
  }

  save() {
    localStorage.setItem(CLUSTER_KEY, JSON.stringify(this.cfg));
  }

  async apply() {
    if (!isTauri()) return;
    await invoke('cluster_disconnect', {});
    this.state = { connected: false, host: '', error: null };
    this.sources = {};
    if (!this.cfg.enabled) return;
    const a = clusterAddress(this.cfg);
    if (!a.host) return;
    this.addLine(t('Conectando em {0}:{1}…', a.host, a.port));
    try {
      await invoke('cluster_connect', { config: { id: 'main', host: a.host, port: a.port, call: this.myCall(), init: this.cfg.init } });
    } catch (e) {
      this.state = { connected: false, host: '', error: String(e) };
      this.addLine('⚠ ' + String(e));
    }
    // Super Cluster: as outras fontes só mandam spots
    for (const id of this.cfg.extra ?? []) {
      const n = CLUSTERS.find((c) => c.id === id);
      if (!n || (n.host === a.host && n.port === a.port)) continue;
      this.sources = { ...this.sources, [id]: { connected: false, error: null } };
      await invoke('cluster_connect', { config: { id, host: n.host, port: n.port, call: this.myCall(), init: '' } }).catch((e) => {
        this.sources = { ...this.sources, [id]: { connected: false, error: String(e) } };
      });
    }
  }

  async connect() {
    this.cfg.enabled = true;
    this.save();
    await this.apply();
  }

  async disconnect() {
    this.cfg.enabled = false;
    this.save();
    await this.apply();
    this.addLine('Desconectado.');
  }

  /** Manda uma linha ao cluster principal; devolve '' ou o motivo de não ter ido. */
  async send(text: string): Promise<string> {
    if (!text.trim()) return '';
    let err = this.state.connected ? '' : t('o cluster não está conectado');
    if (!err) {
      this.addLine('> ' + text);
      err = await invoke('cluster_send', { text }).then(() => '', (e) => String(e));
    }
    if (err) this.addLine('⚠ ' + err);
    return err;
  }
}

export const cluster = new ClusterStore();

// ---------------------------------------------------------------- QRZ / HamQTH

const LOOKUP_KEY = 'zululog.lookup';

async function httpGet(url: string): Promise<string> {
  const r = await httpGo(url, { headers: { 'User-Agent': 'PapaYankeeLogger' } }, 30_000, true);
  if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
  return r.text;
}

class LookupStore {
  cfg = $state<LookupSettings>(vault.fill(LOOKUP_KEY, load(LOOKUP_KEY, { service: 'off', user: '', password: '', fill: true })));
  data = $state<CallData | undefined>(undefined);
  loading = $state(false);
  error = $state('');
  private client = new CallLookup(this.cfg, httpGet);
  private seq = 0;

  get active() {
    return this.cfg.service !== 'off' && !!this.cfg.user && isTauri();
  }

  save(cfg: LookupSettings) {
    this.cfg = { ...cfg, user: cfg.user.trim() };
    vault.save(LOOKUP_KEY, this.cfg);
    this.client = new CallLookup($state.snapshot(this.cfg) as LookupSettings, httpGet);
    // consulta em andamento com a conta antiga não vale mais
    this.seq++;
    this.loading = false;
    this.data = undefined;
    this.error = '';
  }

  async test(cfg: LookupSettings): Promise<{ ok: boolean; text: string }> {
    if (!isTauri()) return { ok: false, text: t('Só funciona no programa instalado') };
    try {
      return { ok: true, text: await new CallLookup(cfg, httpGet).test() };
    } catch (e) {
      return { ok: false, text: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Limpa as fichas guardadas desta sessão (a próxima consulta vai de novo ao QRZ/HamQTH). */
  clearCache(): number {
    this.seq++;
    this.loading = false;
    this.data = undefined;
    this.error = '';
    return this.client.clearCache();
  }

  /** Consulta sem mexer na ficha da tela (para completar QSOs antigos em massa). Erro de login sobe. */
  async quiet(call: string): Promise<CallData | undefined> {
    if (!this.active) return undefined;
    return this.client.lookup(call);
  }

  /** Consulta o indicativo; devolve os dados se ainda for o indicativo pedido por último. */
  async lookup(call: string): Promise<CallData | undefined> {
    const my = ++this.seq;
    if (!this.active || call.length < 3) {
      this.loading = false; // a consulta anterior, se houver, não vale mais
      this.data = undefined;
      this.error = '';
      return undefined;
    }
    this.loading = true;
    try {
      const d = await this.client.lookup(call);
      if (my !== this.seq) return undefined;
      this.data = d;
      this.error = d ? '' : t('não encontrado');
      return d;
    } catch (e) {
      if (my === this.seq) {
        this.data = undefined;
        this.error = e instanceof Error ? e.message : String(e);
      }
      return undefined;
    } finally {
      if (my === this.seq) this.loading = false;
    }
  }
}

export const lookup = new LookupStore();

// ---------------------------------------------------------------- Banco de dados / backup

export interface BackupSettings {
  /** backup automático uma vez por dia, ao abrir o programa */
  auto: boolean;
  /** pasta; vazio = Documentos\Papa Yankee Logger\backup */
  dir: string;
  keep: number;
  /** data (AAAA-MM-DD) do último backup automático */
  last: string;
  /** segunda pasta (Google Drive, OneDrive, pendrive…): cada backup também vai para lá; vazio = não */
  mirror?: string;
}

export interface BackupFile {
  name: string;
  path: string;
  size: number;
  modified: number;
}

const BACKUP_KEY = 'zululog.backup';

class DbStore {
  cfg = $state<BackupSettings>(load(BACKUP_KEY, { auto: true, dir: '', keep: 10, last: '' }));
  info = $state<{ path: string; dir: string; size: number } | null>(null);
  files = $state<BackupFile[]>([]);
  defaultDir = $state('');
  busy = $state(false);
  /** erro da última cópia extra (vazio = deu certo ou não há cópia extra) */
  mirrorError = $state('');
  mirrorFiles = $state<BackupFile[]>([]);
  /** a cópia saiu, mas a pasta não pôde ser lida ou os antigos não puderam ser apagados (vazio = tudo certo) */
  pruneError = $state('');
  /** nomes já usados: duas cópias no mesmo segundo não disputam o mesmo arquivo */
  private made = new Set<string>();

  save() {
    localStorage.setItem(BACKUP_KEY, JSON.stringify(this.cfg));
  }

  async refresh() {
    if (!isTauri()) return;
    this.info = await invoke('db_info', { path: currentLogFile() || null });
    this.defaultDir = await invoke<string>('backup_default_dir');
    if (currentLogFile()) await invoke('ensure_dir', { path: this.dir() });
    await this.prune(this.dir(), 10_000);
  }

  /** Apaga os antigos e atualiza a lista. Falha aqui não desfaz a cópia que acabou de sair. */
  private async prune(dir: string, keep: number) {
    try {
      this.files = await invoke<BackupFile[]>('backup_prune', { dir, keep });
      const before = this.files.filter((f) => f.name.startsWith('zululog-antes-')).length;
      const extra = Math.max(0, before - keep) + Math.max(0, this.files.length - before - keep);
      this.pruneError = extra ? t('{0} backups antigos não puderam ser apagados', extra) : '';
    } catch (e) {
      this.pruneError = String(e);
    }
  }

  /** Pasta do backup; um log que não é o principal vai numa subpasta com o nome dele. */
  dir() {
    const base = (this.cfg.dir.trim() || this.defaultDir).replace(/[\\/]+$/, '');
    const f = currentLogFile();
    return f && base ? `${base}\\${backupSubdir(f)}` : base;
  }

  /**
   * Faz a cópia e apaga as mais antigas. Devolve o caminho do arquivo.
   * `antes`: cópia antes de algo arriscado (apagar em lote, importar, atualizar); tem nome e
   * contagem próprios, para não empurrar para fora os backups diários.
   */
  async backupNow(backupTo: ((p: string) => Promise<void>) | undefined, antes = false): Promise<string> {
    if (!backupTo) throw new Error(t('backup só no programa instalado'));
    if (!this.defaultDir) this.defaultDir = await invoke<string>('backup_default_dir');
    this.busy = true;
    try {
      const pad = (n: number) => String(n).padStart(2, '0');
      const stampOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      const dir = this.dir().replace(/[\\/]+$/, '');
      if (currentLogFile()) await invoke('ensure_dir', { path: dir });
      const at = new Date();
      let path = '';
      // o SQLite não copia por cima de um arquivo que existe: no mesmo segundo, o nome é o do segundo seguinte (0.36.2)
      do {
        path = `${dir}\\zululog-${antes ? 'antes-' : ''}${stampOf(at)}.db`;
        at.setSeconds(at.getSeconds() + 1);
      } while (this.made.has(path));
      this.made.add(path);
      await backupTo(path);
      const keep = Math.max(1, Number(this.cfg.keep) || 10);
      await this.prune(dir, keep);
      this.info = await invoke('db_info', { path: currentLogFile() || null });
      await this.copyMirror(path, keep);
      return path;
    } finally {
      this.busy = false;
    }
  }

  /** Copia o backup para a segunda pasta. Falha aqui não desfaz o backup principal. */
  private async copyMirror(path: string, keep: number) {
    this.mirrorError = '';
    const m = this.cfg.mirror?.trim();
    if (!m) return;
    try {
      this.mirrorFiles = await invoke<BackupFile[]>('backup_copy', { src: path, dir: m, sub: this.mirrorSub(), keep });
    } catch (e) {
      this.mirrorError = String(e);
    }
  }

  /** Na cópia extra também: cada log que não é o principal tem a sua subpasta. */
  private mirrorSub(): string {
    const f = currentLogFile();
    return f ? backupSubdir(f) : '';
  }

  async refreshMirror() {
    const m = this.cfg.mirror?.trim().replace(/[\\/]+$/, '');
    const sub = this.mirrorSub();
    this.mirrorFiles = m && isTauri() ? await invoke<BackupFile[]>('backup_prune', { dir: sub ? `${m}\\${sub}` : m, keep: 10_000 }).catch(() => []) : [];
  }

  /** Backup do dia, se ainda não foi feito. */
  async autoBackup(backupTo: ((p: string) => Promise<void>) | undefined): Promise<string | undefined> {
    if (!isTauri() || !this.cfg.auto || !backupTo) return undefined;
    const today = new Date().toISOString().slice(0, 10);
    // outro arquivo de log tem a sua própria data de backup
    const f = currentLogFile();
    const key = f ? `zululog.backup.ultimo.${backupSubdir(f)}` : '';
    if ((key ? localStorage.getItem(key) : this.cfg.last) === today) return undefined;
    const p = await this.backupNow(backupTo);
    if (key) localStorage.setItem(key, today);
    else {
      this.cfg.last = today;
      this.save();
    }
    return p;
  }

  /** Põe um backup no lugar do log aberto (que já tem de estar fechado). Devolve o nome com que o de antes ficou guardado. */
  async restore(path: string): Promise<string> {
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    return invoke<string>('backup_restore', { src: path, path: currentLogFile() || null, stamp });
  }

  async openFolder(path: string) {
    await invoke('open_folder', { path });
  }
}

export const db = new DbStore();

// ---------------------------------------------------------------- utilidades

export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}


// só no modo de desenvolvimento: acesso pelo console para testar telas
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__zulu = { cluster, lookup };
import { t } from './i18n';
