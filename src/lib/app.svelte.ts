/** Estado do programa: log, base de paÃ­ses, estaÃ§Ã£o e avisos. */
import type { CallInfo, Qso, Station } from './types';
import { CtyDb } from './dxcc';
import { openStore, type LogStore } from './store';
import { BUNDLED_CTY_DATE, loadCtyText, loadStation, saveCtyText, saveStation } from './settings';
import bundledCty from '../data/cty.csv?raw';
import { isTauri } from './store';

const CTY_URL = 'https://www.country-files.com/bigcty/cty.csv';
import { dupKey, parseAdif, recordToQso, writeAdif } from './adif';
import { pickTextFile, saveTextFile } from './fileio';
import { rig } from './rig.svelte';
import { bandOf, defaultRst } from './bands';
import { cluster, db } from './net.svelte';
import type { SpotItem } from './spots';

export const VERSION = '0.4.0';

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
  /** Data e hora UTC do inÃ­cio; vazio = segue o relÃ³gio. */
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

export type View = 'log' | 'mapa' | 'lado' | 'diplomas' | 'qsl';
export type SettingsTab = 'estacao' | 'radio' | 'wsjtx' | 'cluster' | 'qrz' | 'banco' | 'sobre';

class AppState {
  draft = $state<Draft>(emptyDraft());
  log = $state<Qso[]>([]);
  station = $state<Station>(loadStation());
  cty = $state<CtyDb>(new CtyDb());
  /** Data da base de paÃ­ses em uso (AAAA-MM-DD). */
  ctyDate = $state(BUNDLED_CTY_DATE);
  ctyUpdating = $state(false);
  ready = $state(false);
  storeKind = $state<'sqlite' | 'browser'>('browser');
  toast = $state<{ text: string; kind: 'ok' | 'erro' } | null>(null);
  /** QSO aberto para editar. */
  editing = $state<Qso | null>(null);
  settingsOpen = $state(false);
  settingsTab = $state<SettingsTab>('estacao');

  /** O que aparece embaixo: log, mapa, os dois, diplomas ou confirmaÃ§Ãµes. */
  view = $state<View>((localStorage.getItem('zululog.view') as View) || 'lado');
  setView(v: View) {
    this.view = v;
    localStorage.setItem('zululog.view', v);
  }

  wizardOpen = $state(false);
  wizardStep = $state(0);

  openWizard(step = 0) {
    this.wizardStep = step;
    this.wizardOpen = true;
  }

  openSettings(tab: SettingsTab = 'estacao') {
    this.settingsTab = tab;
    this.settingsOpen = true;
  }

  private store!: LogStore;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  async init() {
    // a base atualizada pelo usuÃ¡rio vale se for mais nova que a do programa
    const saved = loadCtyText();
    const useSaved = saved && saved.date >= BUNDLED_CTY_DATE && CtyDb.parse(saved.text).size > 0;
    this.cty = CtyDb.parse(useSaved ? saved.text : bundledCty);
    this.ctyDate = useSaved ? saved.date : BUNDLED_CTY_DATE;
    try {
      this.store = await openStore();
      this.storeKind = this.store.kind;
      this.log = await this.store.all();
    } catch (e) {
      this.notify('NÃ£o consegui abrir o log: ' + String(e), 'erro');
    }
    this.ready = true;
    if (!this.station.call) this.openWizard(0);
    rig.onLogged = (adif, qso) => this.queueWsjtx(adif, qso);
    await rig.init();
    await cluster.init(() => this.station.call);
    try {
      const p = await db.autoBackup(this.store?.backupTo?.bind(this.store));
      if (p) console.info('backup automÃ¡tico:', p);
    } catch (e) {
      this.notify('Backup automÃ¡tico falhou: ' + String(e), 'erro');
    }
  }

  /** CÃ³pia do banco agora (aba Banco de dados). */
  async backupNow() {
    try {
      const p = await db.backupNow(this.store?.backupTo?.bind(this.store));
      this.notify('Backup gravado em ' + p);
    } catch (e) {
      this.notify('NÃ£o consegui fazer o backup: ' + String(e), 'erro');
    }
  }

  /** Clique num spot: indicativo, banda, modo e o rÃ¡dio vai para a frequÃªncia. */
  takeSpot(s: SpotItem) {
    const oldMode = this.draft.mode;
    this.draft.call = s.call;
    this.draft.band = s.band;
    this.draft.freq = (s.freqKhz / 1000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    if (s.mode !== oldMode) {
      if (this.draft.rstSent === defaultRst(oldMode)) this.draft.rstSent = defaultRst(s.mode);
      if (this.draft.rstRcvd === defaultRst(oldMode)) this.draft.rstRcvd = defaultRst(s.mode);
      this.draft.mode = s.mode;
    }
    void rig.setFreq(s.freqKhz * 1000);
  }

  private wsjtxChain: Promise<void> = Promise.resolve();

  /** Grava em fila: o WSJT-X manda o mesmo QSO duas vezes (campos e ADIF). */
  private queueWsjtx(adif: string | null, qso: Record<string, unknown> | null) {
    this.wsjtxChain = this.wsjtxChain
      .then(() => this.logFromWsjtx(adif, qso))
      .catch((e) => this.notify('NÃ£o consegui gravar o QSO do WSJT-X: ' + String(e), 'erro'));
  }

  private async logFromWsjtx(adif: string | null, raw: Record<string, unknown> | null) {
    const list: Qso[] = [];
    if (adif) {
      for (const r of parseAdif(adif).records) {
        const q = recordToQso(r);
        if (q) list.push(q);
      }
    } else if (raw) {
      const str = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string).trim() : '');
      const start = str('timeOn') || str('timeOff');
      const hz = Number(raw.txFreqHz) || 0;
      const freq = hz ? hz / 1e6 : undefined;
      if (str('dxCall') && start) {
        list.push({
          call: str('dxCall').toUpperCase(),
          start,
          end: str('timeOff') || undefined,
          band: bandOf(freq) ?? '',
          mode: str('mode').toUpperCase() || 'FT8',
          freq,
          rstSent: str('reportSent') || undefined,
          rstRcvd: str('reportRcvd') || undefined,
          grid: str('dxGrid') || undefined,
          name: str('name') || undefined,
          comment: str('comments') || undefined,
          txPwr: Number(str('txPower')) || undefined,
          stationCall: str('myCall') || undefined,
          myGrid: str('myGrid') || undefined,
          extra: {},
        });
      }
    }
    const seen = new Set(this.log.map(dupKey));
    for (const q of list) {
      if (!q.band || seen.has(dupKey(q))) continue;
      q.stationCall ||= this.station.call || undefined;
      q.myGrid ||= this.station.grid || undefined;
      q.txPwr ??= this.station.txPwr || undefined;
      seen.add(dupKey(q));
      const saved = await this.store.add(this.fillEntity(q));
      this.log = [...this.log, saved].sort((a, b) => a.start.localeCompare(b.start));
      this.notify(`${q.mode}: QSO com ${q.call} gravado pelo WSJT-X`);
    }
  }

  notify(text: string, kind: 'ok' | 'erro' = 'ok') {
    this.toast = { text, kind };
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toast = null), kind === 'erro' ? 8000 : 4000);
  }

  lookup(call: string): CallInfo | undefined {
    return this.cty.lookup(call);
  }

  /** Completa paÃ­s, continente e zonas pelo cty quando o QSO nÃ£o traz. */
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

  /** Grava vÃ¡rios QSOs alterados de uma vez (confirmaÃ§Ãµes do LoTW/eQSL). */
  async updateMany(qs: Qso[]) {
    for (const q of qs) await this.store.update(q);
    const m = new Map(qs.map((q) => [q.id, q]));
    this.log = this.log.map((x) => m.get(x.id) ?? x);
  }

  async deleteQso(q: Qso) {
    if (q.id === undefined) return;
    await this.store.remove(q.id);
    this.log = this.log.filter((x) => x.id !== q.id);
    this.notify(`QSO com ${q.call} excluÃ­do`);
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
    if (dups) parts.push(`${dups} jÃ¡ estavam no log`);
    if (bad) parts.push(`${bad} sem indicativo, data, banda ou modo`);
    this.notify(parts.join(' Â· '), fresh.length || !bad ? 'ok' : 'erro');
  }

  async exportAdif() {
    const day = new Date().toISOString().slice(0, 10);
    const name = `${this.station.call || 'zululog'}-${day}.adi`.replace(/[\\/]/g, '-');
    const path = await saveTextFile('Exportar ADIF', name, 'adi', writeAdif(this.log, VERSION));
    if (path) this.notify(`${this.log.length} QSOs exportados para ${path}`);
  }

  async loadCty() {
    const f = await pickTextFile('Base de paÃ­ses (cty.csv ou cty.dat)', ['csv', 'dat']);
    if (!f) return;
    const db = CtyDb.parse(f.text);
    if (!db.size) {
      this.notify(`${f.name} nÃ£o parece um cty.csv ou cty.dat`, 'erro');
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    saveCtyText(f.text, today);
    this.cty = db;
    this.ctyDate = today;
    this.notify(`Base de paÃ­ses carregada: ${db.size} entidades`);
  }

  /** Baixa a Big CTY mais nova do country-files.com (sÃ³ no programa instalado). */
  async updateCty() {
    if (!isTauri()) {
      this.notify('Atualizar pela internet sÃ³ funciona no programa instalado', 'erro');
      return;
    }
    this.ctyUpdating = true;
    try {
      const { fetch } = await import('@tauri-apps/plugin-http');
      const r = await fetch(CTY_URL, { headers: { 'User-Agent': 'ZuluLog' } });
      if (!r.ok) throw new Error(`o site respondeu ${r.status}`);
      const text = await r.text();
      const db = CtyDb.parse(text);
      if (db.size < 300) throw new Error('o arquivo baixado nÃ£o parece a base de paÃ­ses');
      const today = new Date().toISOString().slice(0, 10);
      saveCtyText(text, today);
      this.cty = db;
      this.ctyDate = today;
      this.notify(`Base de paÃ­ses atualizada: ${db.size} entidades`);
    } catch (e) {
      this.notify('NÃ£o consegui atualizar a base: ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.ctyUpdating = false;
    }
  }
}

export const app = new AppState();
