/** Estado do programa: log, base de países, estação e avisos. */
import type { CallInfo, Qso, Station } from './types';
import { CtyDb } from './dxcc';
import { openStore, type LogStore } from './store';
import { BUNDLED_CTY_DATE, loadCtyText, loadStation, saveCtyText, saveStation } from './settings';
import bundledCty from '../data/cty.csv?raw';
import { isTauri } from './store';

const CTY_URL = 'https://www.country-files.com/bigcty/cty.csv';
import { dupKey, parseAdif, recordToQso, writeAdif } from './adif';
import { pickTextFile, saveTextFile } from './fileio';

export const VERSION = '0.1.1';

/** O QSO sendo digitado. */
export interface Draft {
  call: string;
  band: string;
  mode: string;
  freq: string;
  rstSent: string;
  rstRcvd: string;
  name: string;
  qth: string;
  grid: string;
  comment: string;
  /** Data e hora UTC do início; vazio = segue o relógio. */
  date: string;
  time: string;
  txPwr: string;
}

export function emptyDraft(prev?: Pick<Draft, 'band' | 'mode' | 'freq' | 'txPwr' | 'rstSent' | 'rstRcvd'>): Draft {
  return {
    call: '',
    band: prev?.band ?? '20m',
    mode: prev?.mode ?? 'SSB',
    freq: prev?.freq ?? '',
    rstSent: prev?.rstSent ?? '59',
    rstRcvd: prev?.rstRcvd ?? '59',
    name: '',
    qth: '',
    grid: '',
    comment: '',
    date: '',
    time: '',
    txPwr: prev?.txPwr ?? '',
  };
}

class AppState {
  draft = $state<Draft>(emptyDraft());
  log = $state<Qso[]>([]);
  station = $state<Station>(loadStation());
  cty = $state<CtyDb>(new CtyDb());
  /** Data da base de países em uso (AAAA-MM-DD). */
  ctyDate = $state(BUNDLED_CTY_DATE);
  ctyUpdating = $state(false);
  ready = $state(false);
  storeKind = $state<'sqlite' | 'browser'>('browser');
  toast = $state<{ text: string; kind: 'ok' | 'erro' } | null>(null);
  /** QSO aberto para editar. */
  editing = $state<Qso | null>(null);
  settingsOpen = $state(false);

  private store!: LogStore;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  async init() {
    // a base atualizada pelo usuário vale se for mais nova que a do programa
    const saved = loadCtyText();
    const useSaved = saved && saved.date >= BUNDLED_CTY_DATE && CtyDb.parse(saved.text).size > 0;
    this.cty = CtyDb.parse(useSaved ? saved.text : bundledCty);
    this.ctyDate = useSaved ? saved.date : BUNDLED_CTY_DATE;
    try {
      this.store = await openStore();
      this.storeKind = this.store.kind;
      this.log = await this.store.all();
    } catch (e) {
      this.notify('Não consegui abrir o log: ' + String(e), 'erro');
    }
    this.ready = true;
    if (!this.station.call) this.settingsOpen = true;
  }

  notify(text: string, kind: 'ok' | 'erro' = 'ok') {
    this.toast = { text, kind };
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toast = null), kind === 'erro' ? 8000 : 4000);
  }

  lookup(call: string): CallInfo | undefined {
    return this.cty.lookup(call);
  }

  /** Completa país, continente e zonas pelo cty quando o QSO não traz. */
  private fillEntity(q: Qso): Qso {
    if (q.dxcc && q.country) return q;
    const info = this.cty.lookup(q.call);
    if (!info) return q;
    return {
      ...q,
      dxcc: q.dxcc ?? info.dxcc,
      country: q.country ?? info.name,
      cont: q.cont ?? info.cont,
      cqz: q.cqz ?? info.cqz,
      ituz: q.ituz ?? info.ituz,
    };
  }

  async addQso(q: Qso) {
    const saved = await this.store.add(this.fillEntity(q));
    this.log = [...this.log, saved].sort((a, b) => a.start.localeCompare(b.start));
    this.notify(`QSO com ${q.call} gravado`);
  }

  async updateQso(q: Qso) {
    await this.store.update(q);
    this.log = this.log.map((x) => (x.id === q.id ? q : x)).sort((a, b) => a.start.localeCompare(b.start));
    this.notify(`QSO com ${q.call} alterado`);
  }

  async deleteQso(q: Qso) {
    if (q.id === undefined) return;
    await this.store.remove(q.id);
    this.log = this.log.filter((x) => x.id !== q.id);
    this.notify(`QSO com ${q.call} excluído`);
  }

  saveStation(s: Station) {
    this.station = s;
    saveStation(s);
  }

  async importAdif() {
    const f = await pickTextFile('Importar ADIF', ['adi', 'adif']);
    if (!f) return;
    const { records } = parseAdif(f.text);
    const seen = new Set(this.log.map(dupKey));
    const fresh: Qso[] = [];
    let dups = 0;
    let bad = 0;
    for (const r of records) {
      const q = recordToQso(r);
      if (!q || !q.band || !q.mode) {
        bad++;
        continue;
      }
      const k = dupKey(q);
      if (seen.has(k)) {
        dups++;
        continue;
      }
      seen.add(k);
      fresh.push(this.fillEntity(q));
    }
    if (fresh.length) this.log = await this.store.addMany(fresh);
    const parts = [`${fresh.length} QSOs importados de ${f.name}`];
    if (dups) parts.push(`${dups} já estavam no log`);
    if (bad) parts.push(`${bad} sem indicativo, data, banda ou modo`);
    this.notify(parts.join(' · '), fresh.length || !bad ? 'ok' : 'erro');
  }

  async exportAdif() {
    const day = new Date().toISOString().slice(0, 10);
    const name = `${this.station.call || 'zululog'}-${day}.adi`.replace(/[\\/]/g, '-');
    const path = await saveTextFile('Exportar ADIF', name, 'adi', writeAdif(this.log, VERSION));
    if (path) this.notify(`${this.log.length} QSOs exportados para ${path}`);
  }

  async loadCty() {
    const f = await pickTextFile('Base de países (cty.csv ou cty.dat)', ['csv', 'dat']);
    if (!f) return;
    const db = CtyDb.parse(f.text);
    if (!db.size) {
      this.notify(`${f.name} não parece um cty.csv ou cty.dat`, 'erro');
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    saveCtyText(f.text, today);
    this.cty = db;
    this.ctyDate = today;
    this.notify(`Base de países carregada: ${db.size} entidades`);
  }

  /** Baixa a Big CTY mais nova do country-files.com (só no programa instalado). */
  async updateCty() {
    if (!isTauri()) {
      this.notify('Atualizar pela internet só funciona no programa instalado', 'erro');
      return;
    }
    this.ctyUpdating = true;
    try {
      const { fetch } = await import('@tauri-apps/plugin-http');
      const r = await fetch(CTY_URL, { headers: { 'User-Agent': 'ZuluLog' } });
      if (!r.ok) throw new Error(`o site respondeu ${r.status}`);
      const text = await r.text();
      const db = CtyDb.parse(text);
      if (db.size < 300) throw new Error('o arquivo baixado não parece a base de países');
      const today = new Date().toISOString().slice(0, 10);
      saveCtyText(text, today);
      this.cty = db;
      this.ctyDate = today;
      this.notify(`Base de países atualizada: ${db.size} entidades`);
    } catch (e) {
      this.notify('Não consegui atualizar a base: ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.ctyUpdating = false;
    }
  }
}

export const app = new AppState();
