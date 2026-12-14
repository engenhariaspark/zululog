/** Estado do programa: log, base de países, estação e avisos. */
import type { CallInfo, Qso, Station } from './types';
import { CtyDb } from './dxcc';
import { openStore, type HistItem, type LogStore, type TrashItem } from './store';
import { BUNDLED_CTY_DATE, loadCtyText, loadStation, saveCtyText, saveStation } from './settings';
import bundledCty from '../data/cty.csv?raw';
import { isTauri } from './store';

const CTY_URL = 'https://www.country-files.com/bigcty/cty.csv';
import { dupKey, parseAdif, recordToQso, writeAdif, type AdifRecord } from './adif';
import { detectFormat, parseCabrillo, parseCsv } from './importers';
import { clubs } from './clubs.svelte';
import { pickTextFile, saveTextFile } from './fileio';
import { rig } from './rig.svelte';
import { rotor } from './rotor.svelte';
import { bandOf, defaultRst, rigModeFor } from './bands';
import { cluster, db, lookup } from './net.svelte';
import { fillQsoFromLookup } from './qrz';
import type { SpotItem } from './spots';
import { t } from './i18n';
import { stationExtra } from './station';
import { clearAuto, fillEmpty, type AutoValues } from './autofill';

/** Versão do package.json (o vite põe no lugar na hora de montar). */
export const VERSION: string = __APP_VERSION__;

export { emptyDraft, nextDraft, type Draft, type LockField } from './qsoentry';
import { emptyDraft, nextDraft, type Draft, type LockField } from './qsoentry';
import { PROFILES_KEY, activeProfile, addProfile, loadProfiles, removeProfile, updateProfile, type ProfileSet } from './profiles';
import { LOGFILE_KEY, currentLogFile, logName, pushRecent } from './logfile';

const RECENT_KEY = 'zululog.arquivos.recentes';

const LOCKS_KEY = 'zululog.cadeados';
const COMPACT_KEY = 'zululog.compacto';

function loadLocks(): Partial<Record<LockField, boolean>> {
  try {
    return JSON.parse(localStorage.getItem(LOCKS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export type View = 'log' | 'mapa' | 'lado' | 'diplomas' | 'qsl' | 'papel' | 'ft8';
export type Layout = 'classica' | 'moderna';
/** Abas de cima da tela clássica (F1–F5) e de baixo (F6–F11 e as do programa). */
export type TopTab = 'stats' | 'info' | 'awards' | 'my' | 'ext';
export type BottomTab = 'main' | 'recent' | 'cluster' | 'prop' | 'before' | 'tempo' | 'ft8' | 'falta' | 'diplomas' | 'qsl' | 'papel';

export type SettingsTab = 'estacao' | 'radio' | 'rotor' | 'cw' | 'voz' | 'wsjtx' | 'cluster' | 'alertas' | 'programas' | 'clubes' | 'qrz' | 'banco' | 'sobre';

class AppState {
  draft = $state<Draft>(emptyDraft());
  /** Cadeados dos campos do QSO (guardados entre aberturas). */
  locks = $state<Partial<Record<LockField, boolean>>>(loadLocks());
  /** Pedido de gravar o QSO digitado (macro {LOG} do CW): a entrada do QSO observa. */
  saveSignal = $state(0);
  /** Entrada compacta: só indicativo, RST, nome, comentário e frequência. */
  compact = $state(typeof localStorage !== 'undefined' && localStorage.getItem(COMPACT_KEY) === '1');

  toggleLock(f: LockField) {
    this.locks[f] = !this.locks[f];
    localStorage.setItem(LOCKS_KEY, JSON.stringify(this.locks));
  }

  toggleCompact() {
    this.compact = !this.compact;
    localStorage.setItem(COMPACT_KEY, this.compact ? '1' : '0');
  }

  /** Limpa o QSO digitado, mantendo os campos travados. */
  clearDraft() {
    Object.assign(this.draft, nextDraft(this.draft, this.locks));
  }
  /** O que foi preenchido sozinho no QSO sendo digitado (sai ao trocar o indicativo). */
  private autoVals: AutoValues = {};

  /** Troca o indicativo do QSO; nome/QTH/grid do indicativo anterior que vieram sozinhos saem. */
  setCall(call: string) {
    if (call === this.draft.call) return;
    clearAuto(this.draft, this.autoVals);
    this.autoVals = {};
    this.draft.call = call;
  }

  /** Preenche nome/QTH/grid vazios para o indicativo dado (se ainda for o do QSO). */
  fillAuto(call: string, vals: AutoValues) {
    if (this.draft.call !== call) return;
    this.autoVals = fillEmpty(this.draft, vals, this.autoVals);
  }
  log = $state<Qso[]>([]);
  station = $state<Station>(loadStation());
  /** Perfis de estação; `station` é sempre a do perfil ativo. */
  profiles = $state<ProfileSet>(loadProfiles(localStorage.getItem(PROFILES_KEY), loadStation()));
  /** Station Location do TQSL: quem guarda é o QSL Manager (ligado por ele). */
  lotwLocation: { get: () => string; set: (v: string) => void } = { get: () => '', set: () => undefined };
  /** Arquivo de log aberto ('' = o principal). */
  logFile = currentLogFile();
  recentLogs = $state<string[]>((() => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); } catch { return []; } })());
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
  settingsTab = $state<SettingsTab>('estacao');

  /** O que aparece embaixo: log, mapa, os dois, diplomas ou confirmações. */
  view = $state<View>(((localStorage.getItem('zululog.view') as View) || 'lado').replace('papel', 'qsl') as View);
  setView(v: View) {
    this.view = v;
    localStorage.setItem('zululog.view', v);
  }

  /** Tela clássica (painéis em abas, F1–F12) ou a moderna das versões anteriores. */
  layout = $state<Layout>((localStorage.getItem('zululog.layout') as Layout) || 'classica');
  setLayout(l: Layout) {
    this.layout = l;
    localStorage.setItem('zululog.layout', l);
  }
  topTab = $state<TopTab>((localStorage.getItem('zululog.toptab') as TopTab) || 'stats');
  // 'papel' era a aba "QSL de papel", que virou parte do QSL Manager ('qsl')
  bottomTab = $state<BottomTab>(((localStorage.getItem('zululog.bottomtab') as BottomTab) || 'main').replace('papel', 'qsl') as BottomTab);
  setTop(t: TopTab) {
    this.topTab = t;
    localStorage.setItem('zululog.toptab', t);
  }
  setBottom(t: BottomTab) {
    this.bottomTab = t;
    localStorage.setItem('zululog.bottomtab', t);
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
      if (this.logFile) {
        // o outro arquivo não abriu: volta ao log principal
        localStorage.removeItem(LOGFILE_KEY);
        this.logFile = '';
        try {
          this.store = await openStore();
          this.storeKind = this.store.kind;
          this.log = await this.store.all();
        } catch {
          /* o aviso abaixo basta */
        }
        this.notify(t('Não consegui abrir aquele log ({0}). Voltei ao log principal.', String(e)), 'erro');
      } else this.notify(t('Não consegui abrir o log: ') + String(e), 'erro');
    }
    this.ready = true;
    const bad = this.store?.skipped ?? [];
    if (bad.length) this.notify(t('{0} QSOs do banco não puderam ser lidos e ficaram de fora (números {1}). O arquivo não foi mexido; os backups guardam esses QSOs.', bad.length, bad.slice(0, 10).join(', ') + (bad.length > 10 ? '…' : '')), 'erro');
    if (!this.station.call) this.openWizard(0);
    rig.onLogged = (adif, qso) => this.queueWsjtx(adif, qso);
    rig.onDxCall = (call, grid) => this.wsjtxDx(call, grid);
    await rig.init();
    await rotor.init();
    await cluster.init(() => this.station.call);
    try {
      const p = await db.autoBackup(this.store?.backupTo?.bind(this.store));
      if (p) console.info('backup automático:', p);
      if (p && db.mirrorError) this.notify(t('Backup do dia feito, mas a cópia extra falhou: {0}', db.mirrorError), 'erro');
    } catch (e) {
      this.notify(t('Backup automático falhou: ') + String(e), 'erro');
    }
  }

  /** Backup antes de algo arriscado (atualizar, apagar em lote). Dá erro se a cópia falhar. */
  async backupBefore(): Promise<void> {
    if (this.store?.backupTo) await db.backupNow(this.store.backupTo.bind(this.store), true);
  }

  /** Cópia do banco agora (aba Banco de dados). */
  async backupNow() {
    try {
      const p = await db.backupNow(this.store?.backupTo?.bind(this.store));
      if (db.mirrorError) this.notify(t('Backup gravado, mas a cópia extra falhou: {0}', db.mirrorError), 'erro');
      else this.notify(t('Backup gravado em ') + p + (db.cfg.mirror ? t(' (e na cópia extra)') : ''));
    } catch (e) {
      this.notify(t('Não consegui fazer o backup: ') + String(e), 'erro');
    }
  }

  /** Clique num spot: indicativo, banda, modo e o rádio vai para a frequência. */
  takeSpot(s: SpotItem) {
    const oldMode = this.draft.mode;
    this.setCall(s.call);
    this.draft.band = s.band;
    this.draft.freq = (s.freqKhz / 1000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    if (s.mode !== oldMode) {
      if (this.draft.rstSent === defaultRst(oldMode)) this.draft.rstSent = defaultRst(s.mode);
      if (this.draft.rstRcvd === defaultRst(oldMode)) this.draft.rstRcvd = defaultRst(s.mode);
      this.draft.mode = s.mode;
    }
    void rig.setFreq(s.freqKhz * 1000).then(() => (rig.spotMode ? rig.setMode(rigModeFor(s.mode, s.freqKhz / 1000)) : undefined));
  }

  /** Indicativo que o WSJT-X pôs no campo (para não atropelar o que o operador digitou). */
  private wsjtxDraft = '';

  /** O WSJT-X está chamando/respondendo outra estação: mostra a ficha e busca no QRZ. */
  private wsjtxDx(call: string, grid: string) {
    const d = this.draft;
    const mine = !d.call || d.call === this.wsjtxDraft;
    if (!mine || !call || call === d.call) return;
    Object.assign(d, { call, name: '', qth: '', grid: grid.length >= 4 ? grid : '', comment: '' });
    this.autoVals = { grid: d.grid };
    this.wsjtxDraft = call;
  }

  private wsjtxChain: Promise<void> = Promise.resolve();

  /** Grava em fila: o WSJT-X manda o mesmo QSO duas vezes (campos e ADIF). */
  private queueWsjtx(adif: string | null, qso: Record<string, unknown> | null, source = 'WSJT-X') {
    this.wsjtxChain = this.wsjtxChain
      .then(() => this.logFromWsjtx(adif, qso, source))
      .catch((e) => this.notify(t('Não consegui gravar o QSO do {0}: ', source) + String(e), 'erro'));
  }

  /** QSO que chegou de outro programa (N1MM, FLDigi, JS8Call), em ADIF. */
  queueExternal(source: string, adif: string) {
    this.queueWsjtx(adif, null, source);
  }

  private async logFromWsjtx(adif: string | null, raw: Record<string, unknown> | null, source = 'WSJT-X') {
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
    for (let q of list) {
      if (!q.band || seen.has(dupKey(q))) continue;
      // o que o operador escreveu no campo vale; o resto vem do QRZ/HamQTH
      if (this.draft.call === q.call) {
        q.name ||= this.draft.name || undefined;
        q.qth ||= this.draft.qth || undefined;
        q.grid ||= this.draft.grid || undefined;
      }
      if ((!q.name || !q.qth || !q.grid) && lookup.active && lookup.cfg.fill) {
        const d = lookup.data?.call.toUpperCase() === q.call ? lookup.data : await lookup.lookup(q.call).catch(() => undefined);
        q = fillQsoFromLookup(q, d);
      }
      q.extra = { ...stationExtra(this.station), ...clubs.extraFor(q.call), ...q.extra };
      q.stationCall ||= this.station.call || undefined;
      q.myGrid ||= this.station.grid || undefined;
      q.txPwr ??= this.station.txPwr || undefined;
      seen.add(dupKey(q));
      const saved = await this.store.add(this.fillEntity(q));
      this.log = [...this.log, saved].sort((a, b) => a.start.localeCompare(b.start));
      this.notify(t('{0}: QSO com {1} gravado pelo {2}', q.mode, q.call, source));
      for (const h of this.qsoAddedHooks) h(saved);
      if (this.draft.call === q.call && this.wsjtxDraft === q.call) {
        this.clearDraft();
        this.wsjtxDraft = '';
      }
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

  /** Chamados depois de gravar um QSO novo (envio automático, repasse a outro programa). */
  qsoAddedHooks: ((q: Qso) => void)[] = [];

  async addQso(q: Qso) {
    const saved = await this.store.add(this.fillEntity(q));
    this.log = [...this.log, saved].sort((a, b) => a.start.localeCompare(b.start));
    this.notify(t('QSO com {0} gravado', q.call));
    for (const h of this.qsoAddedHooks) h(saved);
  }

  async updateQso(q: Qso) {
    await this.store.update(q);
    this.log = this.log.map((x) => (x.id === q.id ? q : x)).sort((a, b) => a.start.localeCompare(b.start));
    this.notify(t('QSO com {0} alterado', q.call));
  }

  /**
   * Grava vários QSOs alterados de uma vez. `history: false` nas confirmações automáticas
   * (LoTW/eQSL/ClubLog/QRZ), que mexem em milhares de QSOs e não precisam de "desfazer".
   */
  async updateMany(qs: Qso[], history = true) {
    for (const q of qs) await this.store.update(q, history);
    const m = new Map(qs.map((q) => [q.id, q]));
    this.log = this.log.map((x) => m.get(x.id) ?? x);
  }

  /**
   * Apaga vários QSOs (Gerenciador de QSOs). Faz uma cópia do banco antes, porque
   * não tem volta; se a cópia falhar, não apaga nada.
   */
  async deleteMany(qs: Qso[]): Promise<boolean> {
    if (!qs.length) return false;
    if (this.store.backupTo) {
      try {
        await db.backupNow(this.store.backupTo.bind(this.store), true);
      } catch (e) {
        this.notify(t('Não apaguei nada: o backup antes de apagar falhou ({0})', String(e)), 'erro');
        return false;
      }
    }
    const ids = new Set<number>();
    for (const q of qs) {
      if (q.id === undefined) continue;
      await this.store.remove(q.id);
      ids.add(q.id);
    }
    this.log = this.log.filter((x) => x.id === undefined || !ids.has(x.id));
    this.notify(t('{0} QSOs excluídos (estão na lixeira e no backup)', ids.size));
    return true;
  }

  /** País, continente e zonas de novo pela base de países (corrige QSOs antigos). */
  refreshEntity(q: Qso): Qso {
    const info = this.cty.lookup(q.call);
    if (!info) return q;
    return { ...q, dxcc: info.dxcc ?? q.dxcc, country: info.name, cont: info.cont, cqz: info.cqz, ituz: info.ituz };
  }

  async deleteQso(q: Qso) {
    if (q.id === undefined) return;
    await this.store.remove(q.id);
    this.log = this.log.filter((x) => x.id !== q.id);
    this.notify(t('QSO com {0} excluído (está na lixeira)', q.call));
  }

  /** Lixeira (aba Banco de dados). */
  trash(): Promise<TrashItem[]> {
    return this.store ? this.store.trash() : Promise.resolve([]);
  }

  async restoreQso(id: number): Promise<boolean> {
    const q = await this.store.restore(id);
    if (!q) {
      this.notify(t('Esse QSO não está mais na lixeira.'), 'erro');
      return false;
    }
    if (!this.log.some((x) => x.id === q.id)) this.log = [...this.log, q].sort((a, b) => a.start.localeCompare(b.start));
    this.notify(t('QSO com {0} voltou para o log', q.call));
    return true;
  }

  async emptyTrash() {
    await this.store.emptyTrash();
    this.notify(t('Lixeira esvaziada'));
  }

  /** Versões anteriores de um QSO (janela Editar QSO). */
  qsoHistory(id: number): Promise<HistItem[]> {
    return this.store ? this.store.history(id) : Promise.resolve([]);
  }

  saveStation(s: Station) {
    this.station = s;
    saveStation(s);
    this.profiles = updateProfile(this.profiles, this.profiles.active, { station: { ...s } });
    this.saveProfiles();
  }

  private saveProfiles() {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(this.profiles));
  }

  get profile() {
    return activeProfile(this.profiles);
  }

  /** Troca o perfil ativo: estação e Station Location do LoTW. */
  switchProfile(id: string) {
    if (id === this.profiles.active || !this.profiles.list.some((p) => p.id === id)) return;
    // o Station Location em uso fica guardado no perfil que sai
    this.profiles = updateProfile(this.profiles, this.profiles.active, { lotwLocation: this.lotwLocation.get() });
    this.profiles = { ...this.profiles, active: id };
    const p = activeProfile(this.profiles);
    this.station = { ...p.station };
    saveStation(this.station);
    if (p.lotwLocation) this.lotwLocation.set(p.lotwLocation);
    this.saveProfiles();
    this.notify(t('Perfil: {0} ({1})', p.name, p.station.call || '—'));
  }

  /** Novo perfil copiando a estação dada; fica ativo. */
  newProfile(name: string, from: Station) {
    this.profiles = updateProfile(this.profiles, this.profiles.active, { lotwLocation: this.lotwLocation.get() });
    this.profiles = addProfile(this.profiles, name, from, this.lotwLocation.get());
    this.station = { ...from };
    saveStation(this.station);
    this.saveProfiles();
  }

  renameProfile(name: string) {
    this.profiles = updateProfile(this.profiles, this.profiles.active, { name });
    this.saveProfiles();
  }

  deleteProfile(id: string) {
    const wasActive = id === this.profiles.active;
    this.profiles = removeProfile(this.profiles, id);
    if (wasActive) {
      const p = activeProfile(this.profiles);
      this.station = { ...p.station };
      saveStation(this.station);
      if (p.lotwLocation) this.lotwLocation.set(p.lotwLocation);
    }
    this.saveProfiles();
  }

  /** Nome do log aberto para o rodapé. */
  get logLabel(): string {
    return this.logFile ? logName(this.logFile) : 'zululog.db';
  }

  /** Abre outro arquivo de log (recarrega o programa com ele). */
  switchLog(path: string) {
    const p = path.trim();
    if (p === this.logFile) return;
    if (this.logFile) this.recentLogs = pushRecent(this.recentLogs, this.logFile);
    if (p) this.recentLogs = pushRecent(this.recentLogs, p);
    localStorage.setItem(RECENT_KEY, JSON.stringify(this.recentLogs));
    if (p) localStorage.setItem(LOGFILE_KEY, p);
    else localStorage.removeItem(LOGFILE_KEY);
    location.reload();
  }

  async openLogFile() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const f = await open({ title: t('Abrir outro arquivo de log'), multiple: false, filters: [{ name: 'ZuluLog (SQLite)', extensions: ['db', 'sqlite'] }] });
    if (typeof f === 'string') this.switchLog(f);
  }

  async newLogFile() {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const f = await save({ title: t('Novo arquivo de log'), defaultPath: 'novo-log.db', filters: [{ name: 'ZuluLog (SQLite)', extensions: ['db'] }] });
    if (f) this.switchLog(/\.db$/i.test(f) ? f : f + '.db');
  }

  /** Importa ADIF, CSV (planilha) ou Cabrillo (concurso); o formato sai do conteúdo. */
  async importAdif() {
    const f = await pickTextFile(t('Importar log (ADIF, CSV ou Cabrillo)'), ['adi', 'adif', 'csv', 'txt', 'cbr', 'log']);
    if (!f) return;
    const fmt = detectFormat(f.name, f.text);
    let records: AdifRecord[];
    let ignored: string[] = [];
    if (fmt === 'csv') ({ records, ignored } = parseCsv(f.text));
    else if (fmt === 'cabrillo') records = parseCabrillo(f.text).records;
    else records = parseAdif(f.text).records;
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
    if (fresh.length) {
      // cópia antes: um arquivo errado (log de outra pessoa) entra com milhares de QSOs
      if (this.store.backupTo) {
        try {
          await db.backupNow(this.store.backupTo.bind(this.store), true);
        } catch (e) {
          this.notify(t('Não importei nada: o backup antes de importar falhou ({0})', String(e)), 'erro');
          return;
        }
      }
      try {
        this.log = await this.store.addMany(fresh);
      } catch (e) {
        // parte pode ter entrado: recarrega, senão importar de novo repetiria esses QSOs
        const before = this.log.length;
        this.log = await this.store.all().catch(() => this.log);
        this.notify(t('A importação parou no meio ({0}). Entraram {1} de {2} QSOs; importe o arquivo de novo que os que já entraram são pulados.', String(e), this.log.length - before, fresh.length), 'erro');
        return;
      }
    }
    const parts = [t('{0} QSOs importados de {1}', fresh.length, f.name)];
    if (dups) parts.push(t('{0} já estavam no log', dups));
    if (bad) parts.push(t('{0} sem indicativo, data, banda ou modo', bad));
    if (ignored.length) parts.push(t('colunas ignoradas: {0}', ignored.join(', ')));
    if (fmt !== 'adif') parts.unshift(fmt === 'csv' ? 'CSV' : 'Cabrillo');
    this.notify(parts.join(' · '), fresh.length || !bad ? 'ok' : 'erro');
  }

  async exportAdif() {
    const day = new Date().toISOString().slice(0, 10);
    const name = `${this.station.call || 'zululog'}-${day}.adi`.replace(/[\\/]/g, '-');
    const path = await saveTextFile(t('Exportar ADIF'), name, 'adi', writeAdif(this.log, VERSION));
    if (path) this.notify(t('{0} QSOs exportados para {1}', this.log.length, path));
  }

  async loadCty() {
    const f = await pickTextFile(t('Base de países (cty.csv ou cty.dat)'), ['csv', 'dat']);
    if (!f) return;
    const db = CtyDb.parse(f.text);
    if (!db.size) {
      this.notify(t('{0} não parece um cty.csv ou cty.dat', f.name), 'erro');
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    saveCtyText(f.text, today);
    this.cty = db;
    this.ctyDate = today;
    this.notify(t('Base de países carregada: {0} entidades', db.size));
  }

  /** Baixa a Big CTY mais nova do country-files.com (só no programa instalado). */
  async updateCty() {
    if (!isTauri()) {
      this.notify(t('Atualizar pela internet só funciona no programa instalado'), 'erro');
      return;
    }
    this.ctyUpdating = true;
    try {
      const { fetch } = await import('@tauri-apps/plugin-http');
      const r = await fetch(CTY_URL, { headers: { 'User-Agent': 'ZuluLog' } });
      if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
      const text = await r.text();
      const db = CtyDb.parse(text);
      if (db.size < 300) throw new Error(t('o arquivo baixado não parece a base de países'));
      const today = new Date().toISOString().slice(0, 10);
      saveCtyText(text, today);
      this.cty = db;
      this.ctyDate = today;
      this.notify(t('Base de países atualizada: {0} entidades', db.size));
    } catch (e) {
      this.notify(t('Não consegui atualizar a base: ') + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.ctyUpdating = false;
    }
  }
}

export const app = new AppState();
