/** Estado do programa: log, base de países, estação e avisos. */
import type { CallInfo, Qso, Station } from './types';
import { CtyDb } from './dxcc';
import { closeLogFile, openStore, type DbCheck, type HistItem, type LogStore, type TrashItem } from './store';
import { BUNDLED_CTY_DATE, ctyDue, emptyStation, loadCtyAuto, loadCtyText, loadCtyTry, loadStation, saveCtyAuto, saveCtyText, saveCtyTry, saveStation } from './settings';
import { vault } from './vault';
import bundledCty from '../data/cty.csv?raw';
import { isTauri } from './store';

const CTY_URL = 'https://www.country-files.com/bigcty/cty.csv';
import { keepStatus, rebaseQso, sameContact } from './qsodiff';
import { httpGo } from './nethttp';
import { writeKml } from './kml';
import { gridToLatLon, isGrid } from './geo';
import { isConfirmed } from './worked';
import { mayLeave } from './closeguard';
import { DupIndex, endsBefore, fillBlank, importPlan, farSecond, rivals, parseAdif, recordToQso, writeAdif, type AdifRecord } from './adif';
import { isRealDate, detectFormat, parseCabrillo, parseCsv } from './importers';
import { clubs } from './clubs.svelte';
import { pickTextFile, saveTextFile } from './fileio';
import { printHtml } from './qslprint';
import { rig } from './rig.svelte';
import { rotor } from './rotor.svelte';
import { bandOf, defaultRst, knownBand, modeGroup, rigModeFor } from './bands';
import { cluster, db, lookup } from './net.svelte';
import { fillQsoFromLookup, type CallData } from './qrz';
import type { SpotItem } from './spots';
import { LOCALE, t, setLang, type Lang } from './i18n';
import { parsePower } from './numbers';
import { stationExtra } from './station';
import { clearAuto, fillEmpty, type AutoValues } from './autofill';

/** Versão do package.json (o vite põe no lugar na hora de montar). */
export const VERSION: string = __APP_VERSION__;

export { emptyDraft, nextDraft, type Draft, type LockField } from './qsoentry';
import { refsExtra } from './spotrefs';
import { emptyDraft, nextDraft, otherCall, parkIn, unsavedCalls, type Draft, type LockField, type Parked } from './qsoentry';
import { PROFILES_KEY, activeProfile, addProfile, loadProfiles, removeProfile, updateProfile, type ProfileSet } from './profiles';
import { LOGFILE_KEY, currentLogFile, logName, pushRecent } from './logfile';

/** O cty.dat não traz o número DXCC: vem da base do programa, pelo prefixo principal (0.47.1). */
const parseCty = (text: string): CtyDb => {
  const db = CtyDb.parse(text);
  return db.size && !db.entities.some((e) => e.dxcc) ? db.numbersFrom(CtyDb.parse(bundledCty)) : db;
};

const RECENT_KEY = 'zululog.arquivos.recentes';

/** Quanto um QSO de outro programa espera a ficha do QRZ/HamQTH antes de ser gravado. */
const LOOKUP_WAIT_MS = 4000;

const RESTORED_KEY = 'zululog.backup.voltou';
/** Uma volta de backup parou no meio: o log está neste nome ({ file, old }). Enquanto existir, o log não é aberto. */
const STUCK_KEY = 'zululog.backup.preso';
const LOCKS_KEY = 'zululog.cadeados';
const COMPACT_KEY = 'zululog.compacto';

function loadLocks(): Partial<Record<LockField, boolean>> {
  try {
    return JSON.parse(localStorage.getItem(LOCKS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

export type View = 'log' | 'mapa' | 'lado' | 'diplomas' | 'qsl' | 'papel' | 'ft8' | 'bandas';
export type Layout = 'classica' | 'moderna';
/** Abas de cima da tela clássica (F1–F5) e de baixo (F6–F11 e as do programa). */
export type TopTab = 'stats' | 'info' | 'awards' | 'my' | 'ext';
export type BottomTab = 'main' | 'recent' | 'cluster' | 'prop' | 'before' | 'tempo' | 'ft8' | 'falta' | 'diplomas' | 'qsl' | 'papel' | 'bandas';

export type SettingsTab = 'estacao' | 'preferencias' | 'radio' | 'rotor' | 'cw' | 'voz' | 'wsjtx' | 'cluster' | 'alertas' | 'programas' | 'clubes' | 'qrz' | 'banco' | 'sobre';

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
    this.draftSeq++;
    this.draftStation = null;
    this.byHand = '';
    // o que for digitado agora é do operador, mesmo que seja o indicativo que o WSJT-X tinha posto (0.36.2)
    this.wsjtxDraft = '';
    Object.assign(this.draft, nextDraft(this.draft, this.locks));
  }
  /** Indicativo que o operador digitou (ou trouxe da espera); o que veio de spot ou de outro programa não entra (0.43.0). */
  byHand = $state('');
  /** Mandados gravar e ainda sem a resposta do banco: já saíram da entrada, mas não estão no log (0.43.1). */
  private saving = $state<Parked[]>([]);
  /** Chegaram de outro programa e ainda não foram gravados (a ficha do QRZ demora até 4 s): fechar agora os perderia (0.47.1). */
  private incoming = $state<{ id: number; label: string }[]>([]);
  private incomingSeq = 0;
  /** Chegaram de outro programa e o banco recusou gravar: ficam aqui, e o programa tenta de novo (0.48.7). */
  private stuck = $state<{ id: number; q: Qso; source: string; apart: boolean }[]>([]);
  private stuckTimer: ReturnType<typeof setTimeout> | undefined;
  /** QSOs que se perderiam ao fechar agora: os que estão sendo gravados, os que chegaram de outro programa, o digitado e os da espera. */
  get unsaved(): string[] {
    // o WSJT-X manda o mesmo QSO duas vezes: conta uma
    return [...this.saving.map((p) => p.draft.call), ...new Set([...this.incoming.map((x) => x.label), ...this.stuck.map((x) => x.q.call)]), ...unsavedCalls(this.draft, this.byHand, this.locks, this.parked, this.cameAlone)];
  }
  /** Um nome para cada QSO de `unsaved`: outro QSO com o mesmo indicativo é outro, e quem aceitou perder um não aceitou perder o outro (0.48.4). */
  get unsavedIds(): string[] {
    return [
      ...this.saving.map((p) => `e${p.id}`),
      ...this.incoming.map((x) => `r${x.id}`),
      ...this.stuck.map((x) => `s${x.id}`),
      ...(unsavedCalls(this.draft, this.byHand, this.locks, [], this.cameAlone).length ? [`d${this.draftSeq}`] : []),
      ...this.parked.map((p) => `e${p.id}`),
    ];
  }
  /** O que está na entrada e não foi o operador que escreveu. */
  private get cameAlone(): Record<string, string | undefined> {
    return { ...this.autoVals, refs: this.spotRef };
  }
  /** A referência que o spot pôs na entrada. */
  private spotRef = '';
  /** Muda quando a entrada passa a ser de outro QSO. */
  private draftSeq = 0;
  /** Espera o que está na fila para gravar (o do operador, os de outros programas e as senhas), sem prender a saída se o banco travar. */
  settled(ms = 5000): Promise<void> {
    const all = this.wsjtxChain.then(() => this.writeChain).then(() => vault.settled());
    return Promise.race([all, new Promise<void>((r) => setTimeout(r, ms))]);
  }
  /**
   * Antes de recarregar ou atualizar: termina de gravar e, com QSO pela metade, pergunta. false = o operador ficou (0.43.1).
   * `agreed`: os que ele já aceitou perder; não são perguntados outra vez (0.48.6).
   */
  mayLeave(agreed?: Set<string>): Promise<boolean> {
    return mayLeave(() => this.unsaved, () => this.settled(), () => this.unsavedIds, agreed);
  }
  /** Troca o idioma, que recarrega o programa. false = o operador desistiu. */
  async changeLang(l: Lang): Promise<boolean> {
    if (!(await this.mayLeave())) return false;
    setLang(l);
    return true;
  }

  /** O que foi preenchido sozinho no QSO sendo digitado (sai ao trocar o indicativo). */
  private autoVals: AutoValues = {};

  /** Troca o indicativo do QSO; nome/QTH/grid do indicativo anterior que vieram sozinhos saem. */
  setCall(call: string) {
    if (call === this.draft.call) return;
    // outro indicativo é outro QSO: a estação que tinha ficado com o anterior não vale para ele (0.43.1)
    if (otherCall(this.draft.call, call)) this.draftStation = null;
    if (!call || otherCall(this.draft.call, call)) this.draftSeq++;
    clearAuto(this.draft, this.autoVals);
    this.autoVals = {};
    this.draft.call = call;
    this.draft.refs = '';
    this.wsjtxDraft = '';
    if (!call) this.draftStation = null;
  }

  /** Preenche nome/QTH/grid vazios para o indicativo dado (se ainda for o do QSO). */
  fillAuto(call: string, vals: AutoValues) {
    if (this.draft.call !== call) return;
    this.autoVals = fillEmpty(this.draft, vals, this.autoVals);
  }

  /** QSOs na espera (deixados pela metade). Só na memória: somem ao fechar o programa. */
  parked = $state<Parked[]>([]);
  /** A estação do QSO que voltou da espera; null = a do perfil ativo. */
  draftStation = $state<Station | null>(null);
  /** O QSO digitado é de outra estação que não a do perfil ativo? */
  get draftElsewhere(): boolean {
    return this.isElsewhere(this.draftStation);
  }
  isElsewhere(s: Station | null | undefined): boolean {
    return !!s && JSON.stringify(s) !== JSON.stringify(this.stationNow());
  }

  /** O perfil vai mudar: o QSO que o operador já começou fica com a estação de quando começou; a tela avisa e deixa trocar (0.43.1). */
  private keepStation() {
    if (this.draftStation || !unsavedCalls(this.draft, this.byHand, this.locks, [], this.cameAlone).length) return;
    this.draftStation = this.stationNow();
  }

  private parkSeq = 0;
  private snapDraft(startedAt: string): Parked {
    return {
      id: ++this.parkSeq,
      draft: $state.snapshot(this.draft) as Draft,
      startedAt,
      auto: { ...this.autoVals } as Record<string, string>,
      station: this.draftStation ? ($state.snapshot(this.draftStation) as Station) : this.stationNow(),
    };
  }
  private loadDraft(p: Parked) {
    this.draftSeq++;
    Object.assign(this.draft, $state.snapshot(p.draft));
    this.byHand = p.draft.call;
    this.autoVals = { ...p.auto };
    this.rstMode = this.draft.mode;
    this.wsjtxDraft = '';
    this.draftStation = p.station ? ($state.snapshot(p.station) as Station) : null;
  }

  /**
   * Grava o QSO digitado. A entrada é limpa já, e não quando o banco termina: o que o operador digitar nesse meio-tempo
   * é do próximo QSO. Se não gravar, ele volta para a entrada, ou para a espera (mesmo cheia) se já houver outro nela.
   */
  async saveDraft(q: Qso, startedAt: string, cleared: () => void): Promise<{ error: unknown; back: 'entrada' | 'espera' } | undefined> {
    const p = this.snapDraft(startedAt);
    this.saving = [...this.saving, p];
    this.clearDraft();
    cleared();
    try {
      await this.addQso(q);
      return undefined;
    } catch (error) {
      if (!this.draft.call) {
        this.loadDraft(p);
        return { error, back: 'entrada' };
      }
      // nunca no lugar de outro: o que já estava na espera também não foi gravado (0.36.2)
      this.parked = [...this.parked, p];
      return { error, back: 'espera' };
    } finally {
      this.saving = this.saving.filter((x) => x.id !== p.id);
    }
  }

  /** Guarda o QSO digitado na espera e limpa a entrada. false = a espera está cheia. */
  park(startedAt: string): boolean {
    const list = parkIn(this.parked, this.snapDraft(startedAt));
    if (!list) return false;
    this.parked = list;
    this.clearDraft();
    this.autoVals = {};
    this.wsjtxDraft = '';
    return true;
  }

  /**
   * Volta um QSO da espera para a entrada; o que estava sendo digitado vai para o lugar dele.
   * Devolve a hora de início do que voltou, ou undefined se ele não está mais lá.
   */
  unpark(which: string | Parked, startedAt: string): string | undefined {
    const p = this.findParked(which);
    if (!p) return undefined;
    const rest = this.parked.filter((x) => x !== p);
    if (this.draft.call) {
      // um sai e outro entra: cabe sempre, mesmo com a espera acima do limite (QSO que não gravou) (0.36.2)
      const mine = this.snapDraft(startedAt);
      this.parked = parkIn(rest, mine) ?? [...rest, mine];
    } else this.parked = rest;
    this.loadDraft(p);
    return p.startedAt;
  }

  private findParked(which: string | Parked): Parked | undefined {
    return typeof which === 'string' ? this.parked.find((x) => x.draft.call === which) : this.parked.find((x) => x === which || (x.id !== undefined && x.id === which.id));
  }

  dropParked(which: string | Parked) {
    const p = this.findParked(which);
    this.parked = this.parked.filter((x) => x !== p);
  }
  log = $state<Qso[]>([]);
  station = $state<Station>(loadStation());
  /** Perfis de estação; `station` é sempre a do perfil ativo. */
  profiles = $state<ProfileSet>(loadProfiles(localStorage.getItem(PROFILES_KEY), loadStation()));
  /** Station Location do TQSL: quem guarda é o QSL Manager (ligado por ele). */
  /** O log ganhou QSOs que as últimas buscas de confirmações não viram (`day`: o mais antigo; vazio = o log é outro). */
  onLogBehind: (day?: string) => void = () => undefined;
  lotwLocation: { get: () => string; set: (v: string) => void } = { get: () => '', set: () => undefined };
  /** Arquivo de log aberto ('' = o principal). */
  logFile = currentLogFile();
  recentLogs = $state<string[]>((() => { try { return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]'); } catch { return []; } })());
  cty = $state<CtyDb>(new CtyDb());
  /** Data da base de países em uso (AAAA-MM-DD). */
  ctyDate = $state(BUNDLED_CTY_DATE);
  ctyUpdating = $state(false);
  ctyAuto = $state(loadCtyAuto());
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

  private store: LogStore | undefined;
  /** O log abriu? Sem ele nada pode ser gravado (a tela avisa). */
  dbOpen = $state(true);
  /** O banco, ou um erro que diz o que fazer (nunca perder um QSO calado). */
  private need(): LogStore {
    if (!this.store) throw new Error(t('o log não está aberto, nada foi gravado. Feche e abra o Papa Yankee Logger'));
    return this.store;
  }
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  async init() {
    // QSO de outro programa que chega antes de o log abrir espera na fila, em vez de se perder (0.38.2)
    let opened = () => {};
    this.wsjtxChain = new Promise<void>((r) => (opened = r));
    try {
      await this.openLog();
    } finally {
      opened();
    }
    void this.lastCrash();
    rig.onLogged = (adif, qso) => this.queueWsjtx(adif, qso);
    rig.onDxCall = (call, grid) => this.wsjtxDx(call, grid);
    rig.onFreqStuck = (asked, now, moved) =>
      this.notify(
        moved
          ? t('O rádio parou em {0} kHz, e não em {1} kHz: confira a frequência antes de gravar o QSO.', now / 1000, asked / 1000)
          : t('O rádio continua em {0} kHz: não foi para {1} kHz.', now / 1000, asked / 1000),
        'erro',
      );
    await rig.init();
    await rotor.init();
    await cluster.init(() => this.station.call);
    await this.dailyBackup();
    // programa aberto por dias: o backup de cada dia sai também na virada, não só ao abrir (0.36.2)
    clearInterval(this.backupTimer);
    this.backupTimer = setInterval(() => void this.dailyBackup(), 10 * 60_000);
  }

  /** O programa fechou sozinho da última vez? Diz onde está o registro da falha (falhas.rs). */
  private async lastCrash() {
    if (!isTauri()) return;
    const { invoke } = await import('./native');
    const f = await invoke<{ quando: string; arquivo: string } | null>('falha_anterior').catch(() => null);
    if (!f) return;
    const say = () => {
      // não passa por cima de um aviso que está na tela (o log que não abriu, por exemplo)
      if (this.toast) return void setTimeout(say, 1000);
      this.notify(t('O Papa Yankee Logger fechou por uma falha em {0} (UTC). O registro está em {1}: mande esse arquivo ao autor do programa, para a correção.', f.quando.replace(/Z$/, ''), f.arquivo), 'erro', 30_000);
      // só conta como visto depois de ficar na tela; se outro aviso tomou o lugar, mostra de novo (0.48.6)
      const mine = this.toast;
      setTimeout(() => {
        if (this.toast !== mine) say();
        else void invoke('falha_vista').catch(() => undefined);
      }, 8000);
    };
    say();
  }

  private async openLog() {
    // a base atualizada pelo usuário vale se for mais nova que a do programa
    const saved = loadCtyText();
    const useSaved = saved && saved.date >= BUNDLED_CTY_DATE && CtyDb.parse(saved.text).size > 0;
    this.cty = parseCty(useSaved ? saved.text : bundledCty);
    this.ctyDate = useSaved ? saved.date : BUNDLED_CTY_DATE;
    const open = async () => {
      await this.unstick();
      await this.resumeRestore();
      const s = await openStore();
      this.log = await s.all();
      this.store = s;
      this.storeKind = s.kind;
    };
    try {
      await open();
    } catch (e) {
      if (this.logFile) {
        // o outro arquivo não abriu: volta ao log principal
        localStorage.removeItem(LOGFILE_KEY);
        this.logFile = '';
        try {
          await open();
          this.notify(t('Não consegui abrir aquele log ({0}). Voltei ao log principal.', String(e)), 'erro');
        } catch (e2) {
          this.notify(t('Não consegui abrir aquele log ({0}) nem o log principal ({1}).', String(e), String(e2)), 'erro');
        }
      } else this.notify(t('Não consegui abrir o log: ') + String(e), 'erro');
    }
    this.dbOpen = !!this.store;
    this.ready = true;
    const bad = this.store?.skipped ?? [];
    if (bad.length) this.notify(t('{0} QSOs do banco não puderam ser lidos e ficaram de fora (números {1}). O arquivo não foi mexido; os backups guardam esses QSOs.', bad.length, bad.slice(0, 10).join(', ') + (bad.length > 10 ? '…' : '')), 'erro');
    const old = localStorage.getItem(RESTORED_KEY);
    if (old) {
      localStorage.removeItem(RESTORED_KEY);
      if (this.store) this.notify(t('Backup de volta: {0} QSOs. O log de antes ficou guardado como {1}.', this.log.length, old));
    }
    if (!this.station.call) this.openWizard(0);
  }

  private backupTimer: ReturnType<typeof setInterval> | undefined;
  /** Falhou: tenta de novo só depois desta hora (e avisa uma vez por dia). */
  private backupRetry = 0;
  private backupWarned = '';

  /** O backup do dia, se ainda não foi feito. Espera a vez das gravações: o log não é trocado no meio da cópia. */
  private async dailyBackup() {
    if (Date.now() < this.backupRetry) return;
    try {
      const p = await this.locked(() => db.autoBackup(this.store?.backupTo?.bind(this.store)));
      this.backupRetry = 0;
      if (p) console.info('backup automático:', p);
      if (p && db.mirrorError) this.notify(t('Backup do dia feito, mas a cópia extra falhou: {0}', db.mirrorError), 'erro');
    } catch (e) {
      this.backupRetry = Date.now() + 3600_000;
      const day = new Date().toISOString().slice(0, 10);
      if (this.backupWarned !== day) this.notify(t('Backup automático falhou: ') + String(e), 'erro');
      this.backupWarned = day;
    }
  }

  /** As voltas de backup que pararam no meio, uma por arquivo de log (até a 0.36.1 só cabia uma). */
  private stuckList(): { file: string; old: string }[] {
    try {
      const v = JSON.parse(localStorage.getItem(STUCK_KEY) ?? '[]');
      return (Array.isArray(v) ? v : [v]).filter((s) => s?.old).map((s) => ({ file: s.file ?? '', old: s.old }));
    } catch {
      return []; // anotação estragada
    }
  }

  /** Termina de desfazer uma volta de backup que parou no meio. Dá erro (e o log não abre) se ainda não der. */
  private async unstick() {
    const s = this.stuckList().find((x) => x.file === this.logFile);
    if (!s) return;
    const { invoke } = await import('./native');
    try {
      await invoke('backup_put_back', { path: s.file || null, old: s.old });
    } catch (e) {
      throw new Error(t('o log está guardado como {0} e não consegui pôr de volta no lugar ({1})', s.old, e instanceof Error ? e.message : String(e)));
    }
    // só a deste log: a de outro arquivo continua esperando ele ser aberto (0.36.2)
    const left = this.stuckList().filter((x) => x.file !== s.file);
    if (left.length) localStorage.setItem(STUCK_KEY, JSON.stringify(left));
    else localStorage.removeItem(STUCK_KEY);
  }

  /**
   * O PC desligou no meio de uma volta de backup? O Rust deixa isso anotado no disco e termina aqui, antes de abrir: sem
   * o arquivo no lugar, o SQLite criaria um log vazio (0.38.2). Se não der, dá erro e o log não abre.
   */
  private async resumeRestore() {
    if (!isTauri()) return;
    const { invoke } = await import('./native');
    const r = await invoke<{ done: boolean; old: string } | null>('backup_resume', { path: this.logFile || null });
    if (!r?.old) return;
    if (r.done) {
      localStorage.setItem(RESTORED_KEY, r.old);
      this.onLogBehind();
    } else this.notify(t('A volta do backup foi interrompida (o PC desligou?). O seu log de antes está de volta no lugar; se quiser, volte o backup de novo.'), 'erro', 60_000);
  }

  /** Backup antes de algo arriscado (atualizar, apagar em lote). Dá erro se a cópia falhar. */
  async backupBefore(): Promise<void> {
    // sem o log aberto não há de onde copiar: quem chamou precisa saber que não há backup
    if (!this.store && isTauri()) throw new Error(t('o log não está aberto'));
    if (this.store?.backupTo) await db.backupNow(this.store.backupTo.bind(this.store), true);
  }

  /** Manutenção do log: backup, confere o arquivo e, se estiver inteiro, compacta e otimiza. */
  async maintainDb(): Promise<DbCheck | undefined> {
    if (!this.store?.maintain) {
      this.notify(t('A manutenção do banco só funciona no programa instalado'), 'erro');
      return undefined;
    }
    try {
      // backup antes: se algo der errado no meio, o log de agora está guardado
      await this.backupBefore();
      const r = await this.store.maintain();
      if (r.ok) this.notify(t('Banco conferido e compactado: {0} → {1}', fmtSize(r.before), fmtSize(r.after)));
      else this.notify(t('O SQLite achou defeito no arquivo do log. Nada foi mexido; na aba Banco de dados, use Voltar um backup… se faltar QSO.'), 'erro');
      return r;
    } catch (e) {
      this.notify(t('Não consegui fazer a manutenção do banco: ') + (e instanceof Error ? e.message : String(e)), 'erro');
      return undefined;
    }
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

  /** Modo a que pertence o RST que está na tela. */
  private rstMode = this.draft.mode;

  /** Troca o modo do QSO digitado, e o RST junto. Toda troca de modo passa por aqui. */
  setMode(mode: string) {
    this.draft.mode = mode;
    this.modeChanged();
  }
  /** O modo mudou: o RST padrão do modo anterior vira o do novo; o que o operador digitou fica. */
  modeChanged() {
    const [old, now] = [defaultRst(this.rstMode), defaultRst(this.draft.mode)];
    if (this.draft.rstSent === old) this.draft.rstSent = now;
    if (this.draft.rstRcvd === old) this.draft.rstRcvd = now;
    this.rstMode = this.draft.mode;
  }

  /** Clique num spot: indicativo, banda, modo e o rádio vai para a frequência. */
  /** Lê as referências do comentário do spot (ligado pelos alertas, que têm as listas oficiais). */
  spotRefs: (s: SpotItem) => string = () => '';

  takeSpot(s: SpotItem) {
    if (s.call !== this.draft.call) this.draftStation = null;
    this.setCall(s.call);
    // a referência do spot vai para o QSO: sem ela no log, o diploma e o alerta não sabem que foi trabalhada (0.37.0)
    const refs = this.spotRefs(s);
    if (refs) this.draft.refs = this.spotRef = refs;
    this.draft.band = s.band;
    this.draft.freq = (s.freqKhz / 1000).toFixed(4).replace(/0+$/, '').replace(/\.$/, '');
    this.setMode(s.mode);
    // na mesma fila das memórias, e o modo só vai se o rádio aceitou a frequência (0.34.2)
    const run = async () => {
      const f = await rig.setFreq(s.freqKhz * 1000);
      if (f === false) return this.notify(t('O rádio não aceitou {0} kHz: o modo ficou como estava.', s.freqKhz), 'erro');
      if (f && rig.spotMode && (await rig.setMode(rigModeFor(s.mode, s.freqKhz / 1000))) === false)
        this.notify(t('O rádio foi para {0} kHz, mas não aceitou o modo {1}.', s.freqKhz, s.mode), 'erro');
    };
    const done = this.tuning.then(run, run);
    this.tuning = done;
  }

  /** Memória de frequência: só banda, modo e rádio; o QSO que está sendo digitado fica. Fora das bandas, só o rádio vai. */
  /**
   * `'ok'`: o rádio aceitou frequência e modo; `'falha'`: recusou um dos dois; `'sem'`: não há rádio para mandar.
   * Cliques seguidos vão em fila: o modo de uma memória não chega depois da frequência da seguinte.
   */
  tune(mhz: number, mode: string): Promise<'ok' | 'falha' | 'sem'> {
    const band = bandOf(mhz);
    if (band) {
      this.draft.band = band;
      this.draft.freq = mhz.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
      this.setMode(mode);
    }
    const run = async (): Promise<'ok' | 'falha' | 'sem'> => {
      const f = await rig.setFreq(mhz * 1e6);
      if (f === undefined) return 'sem';
      if (!f) return 'falha';
      return (await rig.setMode(rigModeFor(mode, mhz))) === false ? 'falha' : 'ok';
    };
    const done = this.tuning.then(run, run);
    this.tuning = done;
    return done;
  }
  private tuning: Promise<unknown> = Promise.resolve();

  /** Indicativo que o WSJT-X pôs no campo (para não atropelar o que o operador digitou). */
  private wsjtxDraft = '';

  /** O WSJT-X está chamando/respondendo outra estação: mostra a ficha e busca no QRZ. */
  private wsjtxDx(call: string, grid: string) {
    const d = this.draft;
    const mine = !d.call || d.call === this.wsjtxDraft;
    if (!mine || !call || call === d.call) return;
    Object.assign(d, { call, name: '', qth: '', refs: '', grid: grid.length >= 4 ? grid : '', comment: this.locks.comment ? d.comment : '' });
    this.autoVals = { grid: d.grid };
    this.wsjtxDraft = call;
  }

  private wsjtxChain: Promise<void> = Promise.resolve();

  /** Grava em fila: o WSJT-X manda o mesmo QSO duas vezes (campos e ADIF). */
  private queueWsjtx(adif: string | null, qso: Record<string, unknown> | null, source = 'WSJT-X') {
    // a estação é a de quando o QSO chegou: trocar de perfil durante a consulta ao QRZ não muda quem o fez
    const st = this.stationNow();
    const calls = adif ? [...adif.matchAll(/<CALL:\d+[^>]*>\s*([A-Z0-9/]+)/gi)].map((m) => m[1]) : [String(qso?.dxCall ?? '').trim()];
    const id = ++this.incomingSeq;
    this.incoming.push(...(calls.some(Boolean) ? calls.filter(Boolean) : [source]).map((c) => ({ id, label: c.toUpperCase() })));
    this.wsjtxChain = this.wsjtxChain
      .then(() => this.logFromWsjtx(adif, qso, source, st))
      .catch((e) => this.notify(t('Não consegui gravar o QSO do {0}: ', source) + String(e), 'erro'))
      .finally(() => (this.incoming = this.incoming.filter((x) => x.id !== id)));
  }

  /** QSO que chegou de outro programa (N1MM, FLDigi, JS8Call), em ADIF. */
  queueExternal(source: string, adif: string) {
    this.queueWsjtx(adif, null, source);
  }

  /**
   * QSOs que chegaram há pouco de outro programa: número → hora e o QSO como ficou. O número não basta: outro log, ou um
   * backup de volta, repete os números, e o operador pode ter feito dele outro contato.
   */
  private fromOther = new Map<number, { at: number; q: Qso; auto: (keyof Qso)[] }>();

  private told = new Set<string>();
  /** Chegou de outro programa e não foi gravado porque há um igual no mesmo minuto, longe nos segundos: o operador decide (0.48.3). */
  private skipped(source: string, q: Qso, cur: Qso) {
    // o WSJT-X manda o mesmo QSO duas vezes: avisa uma
    const k = `${q.call}|${q.start}|${q.band}|${cur.id}`;
    if (this.told.has(k)) return;
    if (this.told.size > 500) this.told.clear();
    this.told.add(k);
    this.notify(t('{0}: QSO com {1} das {2} não foi gravado, porque o log já tem um igual às {3}. Se for outro contato, registre-o à mão.', source, q.call, q.start.slice(11, 19), cur.start.slice(11, 19)), 'erro', 60_000);
  }

  /** A segunda mensagem do mesmo QSO (o ADIF) traz o que a primeira não tinha: concurso, satélite… Só completa. */
  private async completeFromOther(q: Qso, source: string) {
    await this.locked(async () => {
      // o QSO que combina agora, e só se não há dúvida: dois satélites no mesmo minuto são dois QSOs
      const m = new DupIndex(this.log).match(q);
      if (!m) return;
      // o mesmo minuto com segundos bem diferentes pode ser outro contato: nada dele entra neste (0.48.3)
      if (farSecond(m.qso.start, q.start)) return this.skipped(source, q, m.qso);
      if (!(m.only || (m.sure && m.qso.start === q.start))) return;
      const cur = m.qso;
      const it = this.fromOther.get(cur.id ?? -1);
      if (!it || !sameContact(it.q, cur) || Date.now() - it.at > 5 * 60_000) return;
      // campo preenchido pela estação (potência padrão, grid) cede ao valor que o programa mandou de fato (0.34.2);
      // mas só enquanto ainda é o valor que a estação pôs: corrigido à mão, é do operador e não muda mais (0.34.3)
      const was = it.q as unknown as Record<string, unknown>;
      const now = cur as unknown as Record<string, unknown>;
      const auto = new Set<string>(it.auto.filter((k) => now[k] === was[k]));
      const fill = <T extends object>(a: T, b: T, top: boolean): T => {
        const out = { ...a } as Record<string, unknown>;
        for (const [k, v] of Object.entries(b))
          if (k !== 'id' && k !== 'extra' && v !== undefined && v !== '' && (out[k] === undefined || out[k] === '' || (top && auto.has(k)))) {
            if (top) auto.delete(k);
            out[k] = v;
          }
        return out as T;
      };
      const out: Qso = { ...fill(cur, endsBefore(cur.start, q.end) ? { ...q, end: undefined } : q, true), extra: fill(cur.extra, q.extra, false) };
      if (JSON.stringify(out) === JSON.stringify(cur)) {
        it.auto = [...auto] as (keyof Qso)[];
        return;
      }
      await this.need().update(out, false);
      // só depois de gravado: se o banco recusar, o mesmo ADIF reenviado ainda completa o QSO (0.34.3)
      it.auto = [...auto] as (keyof Qso)[];
      this.log = this.log.map((x) => (x.id === out.id ? out : x));
      it.q = out;
      this.behind([[cur, out]]);
    });
  }

  /**
   * O log tem este contato só como "DATA", e agora chegou o modo certo: ele entra no mesmo QSO, como na importação. Só quando
   * não há dúvida de qual é; senão devolve false, e o que chegou é gravado à parte (0.43.1). Nome, grid, comentário… que vieram
   * junto entram só nos campos vazios (0.47.1).
   */
  private nameMode(q: Qso): Promise<boolean> {
    return this.locked(async () => {
      const cur = new DupIndex(this.log).vague(q);
      if (!cur || farSecond(cur.start, q.start)) return false;
      const out: Qso = { ...fillBlank(cur, q), mode: q.mode, submode: q.submode };
      // com histórico: o modo é parte do contato, e o operador pode querer voltar atrás (0.48.1)
      await this.need().update(out);
      this.log = this.log.map((x) => (x.id === out.id ? out : x));
      const it = this.fromOther.get(cur.id ?? -1);
      if (it) it.q = { ...it.q, mode: q.mode, submode: q.submode };
      this.behind([[cur, out]]);
      return true;
    });
  }

  /** Muda quando o QSO digitado é limpo por fora (WSJT-X): a entrada acerta a RX Freq e a hora de início. */
  draftCleared = $state(0);

  stationNow(): Station {
    return $state.snapshot(this.station) as Station;
  }

  /**
   * A estação de um QSO que já diz o indicativo: a ativa ou a do perfil desse indicativo. Sem perfil, PR8EP/QRP é a mesma
   * estação com menos potência; PR8EP/P e EA8/PR8EP são o mesmo operador em outro lugar, e daí só vêm o nome e o operador.
   */
  private stationOf(call: string | undefined, active: Station): Station | undefined {
    const up = (s: string | undefined) => (s ?? '').trim().toUpperCase();
    const root = (s: string | undefined) => up(s).split('/').reduce((a, b) => (b.length > a.length ? b : a), '');
    // perfil sem indicativo não é de ninguém: o grid e a potência dele não servem para quem diz outro
    if (!up(call) || up(call) === up(active.call)) return active;
    const own = this.profiles.list.filter((p) => up(p.station.call) === up(call));
    if (own.length === 1) return $state.snapshot(own[0].station) as Station;
    if (root(call) !== root(active.call)) return undefined;
    const place = (s: string | undefined) => up(s).split('/').filter((p) => !/^QRPP?$/.test(p)).join('/');
    return place(call) === place(active.call) ? { ...active, txPwr: 0 } : { ...emptyStation, txPwr: 0, name: active.name, operator: active.operator };
  }

  private async logFromWsjtx(adif: string | null, raw: Record<string, unknown> | null, source = 'WSJT-X', active = this.stationNow()) {
    const list: Qso[] = [];
    if (adif) {
      const file = parseAdif(adif);
      for (const x of file.refused) this.notify(t('{0}: um QSO chegou com defeito ({1}) e não foi gravado. Registre-o à mão.', source, x.what), 'erro');
      for (const r of file.records) {
        const q = recordToQso(r);
        if (q) list.push(q);
        else this.lost(source, r.CALL?.trim().toUpperCase(), r.CALL ? t('a data ou a hora') : t('o indicativo'));
      }
    } else if (raw) {
      const str = (k: string) => (typeof raw[k] === 'string' ? (raw[k] as string).trim() : '');
      const start = str('timeOn') || str('timeOff');
      const hz = Number(raw.txFreqHz) || 0;
      const freq = hz ? hz / 1e6 : undefined;
      if (!str('dxCall') || !start) this.lost(source, str('dxCall').toUpperCase(), str('dxCall') ? t('a data ou a hora') : t('o indicativo'), '', true, { stationCall: str('myCall'), band: bandOf(freq) });
      else {
        list.push({
          call: str('dxCall').toUpperCase(),
          start,
          end: str('timeOff') || undefined,
          band: bandOf(freq) ?? '',
          mode: str('mode').toUpperCase(),
          freq,
          rstSent: str('reportSent') || undefined,
          rstRcvd: str('reportRcvd') || undefined,
          grid: str('dxGrid') || undefined,
          name: str('name') || undefined,
          comment: str('comments') || undefined,
          // escrito por gente: "5W", "0,5", "100" (0.34.2); o que não der para entender fica guardado como veio
          txPwr: parsePower(str('txPower')),
          stationCall: str('myCall') || undefined,
          myGrid: str('myGrid') || undefined,
          extra: str('txPower') && parsePower(str('txPower')) === undefined ? { APP_ZULULOG_TX_PWR: str('txPower') } : {},
        });
      }
    }
    const seen = new DupIndex(this.log);
    // FT8 e FT4 para um "DATA" só: ele fica como está, e os dois são gravados à parte (0.48.1)
    const rival = rivals(seen, list);
    if (rival.size) {
      const l = [...rival];
      this.notify(t('{0}: {1} do mesmo minuto podem ser o QSO que está no log só como DATA. Gravei à parte; confira e apague o que sobrar: {2}', source, l.map((q) => q.submode || q.mode).join(', '), l[0].call), 'erro', 60_000);
    }
    for (let q of list) {
      // um que falha não leva os outros do mesmo lote (0.48.7)
      try {
        const split = rival.has(q);
        if (!q.band) {
          this.lost(source, q.call, t('a banda (ou a frequência está fora das bandas)'), q.start, !adif, { stationCall: q.stationCall });
          continue;
        }
        // sem modo não é um QSO completo: inventar um (FT8) ou gravar vazio estraga ADIF, diplomas e envios (0.34.3)
        if (!q.mode) {
          this.notify(t('{0}: QSO com {1} chegou sem o modo e não foi gravado. Registre-o à mão.', source, q.call), 'erro');
          continue;
        }
        q.stationCall ||= active.call || undefined;
        const st = this.stationOf(q.stationCall, active);
        if (seen.find(q) || (!split && seen.vague(q) && (await this.nameMode(q)))) {
          await this.completeFromOther(q, source);
          continue;
        }
        // o que o operador escreveu no campo vale; o resto vem do QRZ/HamQTH
        if (this.draft.call === q.call) {
          q.name ||= this.draft.name || undefined;
          q.qth ||= this.draft.qth || undefined;
          q.grid ||= this.draft.grid || undefined;
        }
        /** a ficha não veio a tempo: o QSO é gravado já, e completado quando ela chegar (0.42.2) */
        let late: Promise<CallData | undefined> | undefined;
        if ((!q.name || !q.qth || !q.grid) && lookup.active && lookup.cfg.fill) {
          // `quiet`: a consulta do indicativo que o operador está digitando não é cancelada (0.42.2)
          const ask = lookup.data?.call.toUpperCase() === q.call ? Promise.resolve(lookup.data) : lookup.quiet(q.call).catch(() => undefined);
          const d = await Promise.race([ask, new Promise<'demora'>((r) => setTimeout(() => r('demora'), LOOKUP_WAIT_MS))]);
          if (d === 'demora') late = ask;
          else q = fillQsoFromLookup(q, d);
        }
        q.extra = { ...(st ? stationExtra(st) : {}), ...clubs.extraFor(q.call), ...(source === 'WSJT-X' && this.draft.call === q.call ? refsExtra(this.draft.refs) : {}), ...q.extra };
        const auto: (keyof Qso)[] = [];
        if (!q.myGrid && st?.grid) auto.push('myGrid');
        if (q.txPwr === undefined && st?.txPwr) auto.push('txPwr');
        q.myGrid ||= st?.grid || undefined;
        q.txPwr ??= st?.txPwr || undefined;
        seen.add(q);
        const saved = await this.addToLog(q, true);
        if (!saved) {
          // entrou por outro caminho (gravado à mão, importado) enquanto o QRZ respondia
          await this.completeFromOther(q, source);
          continue;
        }
        if (saved.id !== undefined) this.fromOther.set(saved.id, { at: Date.now(), q: saved, auto });
        if (this.fromOther.size > 500) this.fromOther.delete(this.fromOther.keys().next().value!);
        this.notify(t('{0}: QSO com {1} gravado pelo {2}', q.mode, q.call, source));
        this.runAddedHooks(saved);
        void late
          ?.then((d) =>
            d &&
            this.changeMany([saved], (cur) => {
              const f = fillQsoFromLookup(cur, d);
              return f.name === cur.name && f.qth === cur.qth && f.grid === cur.grid ? cur : f;
            }, false),
          )
          .catch((e) => console.error(e));
        // só o WSJT-X limpa o que o WSJT-X pôs: o mesmo indicativo vindo do N1MM é outro QSO (0.36.2)
        if (source === 'WSJT-X' && this.draft.call === q.call && this.wsjtxDraft === q.call) {
          this.clearDraft();
          this.draftCleared++;
          this.wsjtxDraft = '';
        }
      } catch (e) {
        this.hold(q, source, e, rival.has(q));
      }
    }
  }

  /** O banco recusou este (disco cheio, arquivo preso): guarda, avisa qual foi e tenta de novo a cada meio minuto (0.48.7). */
  private hold(q: Qso, source: string, e: unknown, apart: boolean) {
    // o WSJT-X manda o mesmo QSO duas vezes: guarda um, com o que os dois dizem
    const had = this.stuck.find((x) => new DupIndex([x.q]).find(q));
    if (had) had.q = fillBlank(had.q, q);
    else this.stuck.push({ id: ++this.incomingSeq, q, source, apart });
    this.notify(t('{0}: não consegui gravar o QSO com {1} ({2}). Ele está guardado, e vou tentar de novo; não feche o programa.', source, q.call, String(e)), 'erro', 60_000);
    this.retryLater();
  }
  private retryLater() {
    this.stuckTimer ??= setTimeout(() => {
      this.stuckTimer = undefined;
      this.wsjtxChain = this.wsjtxChain.then(() => this.retryStuck());
    }, 30_000);
  }
  private async retryStuck() {
    for (const x of [...this.stuck]) {
      try {
        const q = $state.snapshot(x.q) as Qso;
        // o mesmo caminho da chegada: pode ser o modo certo de um "DATA", ou já ter entrado de outro jeito
        const named = !x.apart && !new DupIndex(this.log).find(q) && (await this.nameMode(q));
        const saved = named ? undefined : await this.addToLog(q, true);
        if (!saved) await this.completeFromOther(q, x.source);
        this.stuck = this.stuck.filter((y) => y.id !== x.id);
        if (!saved) continue;
        this.notify(t('{0}: QSO com {1} gravado pelo {2}', q.mode, q.call, x.source));
        this.runAddedHooks(saved);
      } catch (e) {
        console.error(e);
      }
    }
    if (this.stuck.length) this.retryLater();
  }

  /**
   * QSO de outro programa que não dá para gravar: o operador precisa saber, senão só descobre no LoTW. `wait`: o WSJT-X manda
   * o mesmo QSO duas vezes, e a segunda (o ADIF) costuma ter o que faltou na primeira; só avisa se ele não entrou.
   */
  private lost(source: string, call: string | undefined, what: string, start = '', wait = false, known: { stationCall?: string; band?: string } = {}) {
    const warn = () => this.notify(t('{0}: QSO com {1} chegou sem {2} e não foi gravado. Registre-o à mão.', source, call || '?', what), 'erro', 60_000);
    if (!wait) return warn();
    const from = Date.now() - 15 * 60_000;
    setTimeout(() => {
      const near = (q: Qso) => (start ? Math.abs(Date.parse(q.start) - Date.parse(start)) < 60_000 : Date.parse(q.start) > from);
      // outro QSO com a mesma estação há pouco (de outro indicativo nosso, noutra banda) não é este (0.36.2)
      const may = (a: string | undefined, b: string | undefined) => !a || !b || a.trim().toUpperCase() === b.trim().toUpperCase();
      if (!call || !this.log.some((q) => q.call === call && near(q) && may(q.stationCall, known.stationCall) && may(q.band, known.band))) warn();
    }, 5000);
  }

  notify(text: string, kind: 'ok' | 'erro' = 'ok', ms = kind === 'erro' ? 8000 : 4000) {
    this.toast = { text, kind };
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => (this.toast = null), ms);
  }

  /** Salva um arquivo de texto; se falhar (aberto no Excel, sem permissão), avisa e devolve null. */
  async saveText(title: string, name: string, ext: string, text: string): Promise<string | null> {
    try {
      return await saveTextFile(title, name, ext, text);
    } catch (e) {
      this.notify(t('Não salvei {0}: {1}. Se ele estiver aberto em outro programa (Excel, por exemplo), feche e tente de novo.', name, e instanceof Error ? e.message : String(e)), 'erro');
      return null;
    }
  }

  /** Abre a janela de impressão; se falhar, avisa. */
  async print(html: string, title: string) {
    try {
      await printHtml(html, title);
    } catch (e) {
      this.notify(t('Não consegui abrir a impressão: {0}', e instanceof Error ? e.message : String(e)), 'erro');
    }
  }

  lookup(call: string): CallInfo | undefined {
    return this.cty.lookup(call);
  }

  /** Completa país, continente e zonas pelo cty quando o QSO não traz. */
  private fillEntity(q: Qso): Qso {
    if (q.dxcc && q.country && q.cont && q.cqz && q.ituz) return q;
    const info = this.cty.lookup(q.call);
    if (q.dxcc && info?.dxcc !== q.dxcc) {
      // o país anotado não é o do indicativo (KH6 operando do continente): nome e continente vêm do número, e as
      // zonas ficam em branco, porque as do indicativo seriam do outro país
      const e = this.cty.entities.find((x) => x.dxcc === q.dxcc && !x.waeOnly);
      return e ? { ...q, country: q.country || e.name, cont: q.cont || e.cont } : q;
    }
    if (!info) return q;
    return {
      ...q,
      dxcc: q.dxcc ?? info.dxcc,
      country: q.country || info.name,
      cont: q.cont || info.cont,
      cqz: q.cqz ?? info.cqz,
      ituz: q.ituz ?? info.ituz,
    };
  }

  /** Chamados depois de gravar um QSO novo (envio automático, repasse a outro programa). */
  qsoAddedHooks: ((q: Qso) => void)[] = [];

  async addQso(q: Qso) {
    const saved = await this.addToLog(q);
    this.notify(t('QSO com {0} gravado', q.call));
    this.runAddedHooks(saved);
  }

  /** Grava se ainda não estiver no log; diz se gravou. */
  async addQsoIfNew(q: Qso): Promise<boolean> {
    const saved = await this.addToLog(q, true);
    if (saved) this.runAddedHooks(saved);
    return !!saved;
  }

  /**
   * O que vem depois de gravar (repasse, envio automático). O QSO já está no log: erro de uma integração vira aviso
   * e não faz a gravação parecer que falhou, o que levaria o operador a gravar de novo (0.34.3).
   */
  private runAddedHooks(saved: Qso) {
    const fail = (e: unknown) => {
      console.error(e);
      this.notify(t('QSO com {0} gravado, mas uma integração falhou: {1}', saved.call, e instanceof Error ? e.message : String(e)), 'erro');
    };
    for (const h of this.qsoAddedHooks) {
      try {
        const r: unknown = h(saved);
        if (r instanceof Promise) r.catch(fail);
      } catch (e) {
        fail(e);
      }
    }
  }

  /** Uma gravação de cada vez: o operador e a sincronização podem mexer no mesmo QSO. */
  private writeChain: Promise<unknown> = Promise.resolve();
  private locked<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.writeChain.then(async () => {
      // a tela não sabe o que está no banco: gravar em cima disso repetiria QSOs (0.49.1)
      if (this.blind) await this.reread();
      return fn();
    });
    this.writeChain = p.catch(() => undefined);
    return p;
  }
  /** O banco gravou (ou pode ter gravado) e não deu para ler de volta: `log` está atrasado até uma leitura dar certo (0.49.1). */
  private blind = false;
  private blindTimer: ReturnType<typeof setTimeout> | undefined;
  /** Lê o log inteiro de novo. Só na vez de gravar. */
  private async reread() {
    try {
      this.log = await this.need().all();
    } catch (e) {
      this.blind = true;
      this.blindTimer ??= setTimeout(() => {
        this.blindTimer = undefined;
        // `locked` já relê; se falhar de novo, marca outra tentativa
        void this.locked(async () => undefined).catch(() => undefined);
      }, 10_000);
      throw new Error(t('não consegui ler o log do disco ({0}). Nada mais é gravado até ele voltar; tento de novo a cada 10 segundos', e instanceof Error ? e.message : String(e)));
    }
    if (!this.blind) return;
    this.blind = false;
    clearTimeout(this.blindTimer);
    this.blindTimer = undefined;
    // não se sabe o que entrou: as confirmações são buscadas de novo, e buscar à toa não faz mal
    this.onLogBehind();
    this.notify(t('O log foi lido de novo: {0} QSOs.', this.log.length));
  }
  private addToLog(q: Qso): Promise<Qso>;
  private addToLog(q: Qso, onlyNew: true): Promise<Qso | undefined>;
  /** `onlyNew`: se na vez de gravar o mesmo QSO já está no log, não grava e devolve undefined. */
  private addToLog(q: Qso, onlyNew = false): Promise<Qso | undefined> {
    return this.locked(async () => {
      if (onlyNew && new DupIndex(this.log).find(q)) return undefined;
      const saved = await this.need().add(this.fillEntity(q));
      this.log = [...this.log, saved].sort((a, b) => a.start.localeCompare(b.start));
      this.behind([[undefined, saved]]);
      return saved;
    });
  }
  private logIdx: { log: Qso[]; map: Map<number | undefined, Qso> } | null = null;
  /** O QSO como está agora. */
  private current(id: number | undefined): Qso | undefined {
    if (id === undefined) return undefined;
    if (this.logIdx?.log !== this.log) this.logIdx = { log: this.log, map: new Map(this.log.map((x) => [x.id, x])) };
    return this.logIdx.map.get(id);
  }

  /**
   * QSOs que entraram ou mudaram ([antes, depois]): as confirmações dos novos, e dos que viraram outro contato ou outro
   * país, podem já ter passado sem achar o QSO. Comentário, nome ou marca de envio não contam.
   */
  private behind(pairs: [Qso | undefined, Qso][]) {
    const conf = (q: Qso) => [q.lotwRcvd, q.eqslRcvd, q.extra?.QRZCOM_QSO_DOWNLOAD_STATUS].join();
    const other = (a: Qso | undefined, b: Qso) => !a || !sameContact(a, b) || (!!a.dxcc && a.dxcc !== b.dxcc && conf(a) === conf(b));
    const days = pairs.filter(([a, b]) => other(a, b)).map(([, b]) => b.start.slice(0, 10));
    // roda depois de gravar: um erro aqui não pode fazer a gravação parecer que falhou (0.34.3)
    if (days.length)
      try {
        this.onLogBehind(days.reduce((a, b) => (b < a ? b : a)));
      } catch (e) {
        console.error(e);
      }
  }

  /** `base`: o QSO como estava ao abrir a edição; só o que mudou dali para cá é gravado. */
  async updateQso(q: Qso, base?: Qso) {
    await this.locked(async () => {
      const cur = this.current(q.id);
      if (base && !cur) throw new Error(t('este QSO não está mais no log (foi excluído). Ele está na lixeira: Configurações → Banco de dados.'));
      let out = base && cur ? rebaseQso(base, q, cur) : q;
      // marca que chegou com a edição aberta era do contato como ele estava antes
      if (base && !sameContact(base, q)) out = keepStatus(out, q);
      await this.need().update(out);
      this.log = this.log.map((x) => (x.id === q.id ? out : x)).sort((a, b) => a.start.localeCompare(b.start));
      this.behind([[cur, out]]);
    });
    this.notify(t('QSO com {0} alterado', q.call));
  }

  /**
   * Altera o log em lote. `fn` roda na vez da gravação, com o log como ele está naquele momento, e devolve só os QSOs
   * mudados: nada calculado antes (banda pela frequência, país pelo indicativo…) é gravado sobre um QSO que já mudou.
   * Se falhar, nenhum é alterado. `history: false` nas marcas automáticas, que mexem em milhares e não precisam de "desfazer".
   */
  async changeLog(fn: (log: Qso[]) => Qso[], history = true): Promise<Qso[]> {
    return this.locked(async () => {
      // sem o log aberto, "nada a mudar" seria mentira: quem chamou acharia que deu certo
      const store = this.need();
      const outs = new Map<number, Qso>();
      for (const q of fn(this.log)) if (q.id !== undefined && this.current(q.id)) outs.set(q.id, q);
      if (!outs.size) return [];
      await store.updateMany([...outs.values()], history);
      const pairs = [...outs.values()].map((q) => [this.current(q.id), q] as [Qso | undefined, Qso]);
      this.log = this.log.map((x) => (x.id !== undefined && outs.get(x.id)) || x).sort((a, b) => a.start.localeCompare(b.start));
      this.behind(pairs);
      return [...outs.values()];
    });
  }

  /**
   * O mesmo, para uma lista de QSOs escolhida antes (`seen`, como estavam). `fn` recebe o QSO de agora e o visto:
   * devolve o novo, o mesmo (nada a mudar) ou undefined (não serve mais: volta em `skipped`). Apagado não volta.
   */
  async changeMany(seen: Qso[], fn: (cur: Qso, seen: Qso, i: number) => Qso | undefined, history = true): Promise<{ done: Qso[]; skipped: Qso[] }> {
    const skipped: Qso[] = [];
    const done = await this.changeLog(() => {
      const outs = new Map<number, Qso>();
      for (const [i, s] of seen.entries()) {
        if (s.id === undefined) continue;
        const cur = outs.get(s.id) ?? this.current(s.id);
        if (!cur) continue;
        const out = fn(cur, s, i);
        if (!out) skipped.push(cur);
        else if (out !== cur) outs.set(s.id, out);
      }
      return [...outs.values()];
    }, history);
    return { done, skipped };
  }

  /**
   * Apaga vários QSOs (Gerenciador de QSOs). Faz uma cópia do banco antes, porque
   * não tem volta; se a cópia falhar, não apaga nada. `still`: dos escolhidos, os que ainda podem ser apagados, vistos
   * no log da hora de apagar (o backup e a pergunta demoram, e uma confirmação pode chegar nesse meio).
   */
  async deleteMany(qs: Qso[], still?: (log: Qso[]) => Set<number>): Promise<boolean> {
    if (!qs.length) return false;
    const store = this.need();
    if (store.backupTo) {
      try {
        await db.backupNow(store.backupTo.bind(store), true);
      } catch (e) {
        this.notify(t('Não apaguei nada: o backup antes de apagar falhou ({0})', String(e)), 'erro');
        return false;
      }
    }
    let ids = new Set(qs.flatMap((q) => (q.id === undefined ? [] : [q.id])));
    const asked = ids.size;
    try {
      await this.locked(async () => {
        if (still) {
          const ok = still(this.log);
          ids = new Set([...ids].filter((id) => ok.has(id)));
        }
        if (!ids.size) return;
        await store.removeMany([...ids]);
        this.log = this.log.filter((x) => x.id === undefined || !ids.has(x.id));
      });
    } catch (e) {
      this.notify(t('Não apaguei nada: {0}', String(e)), 'erro');
      return false;
    }
    this.notify(t('{0} QSOs excluídos (estão na lixeira e no backup)', ids.size) + (ids.size < asked ? ' · ' + t('{0} mudaram enquanto isso e ficaram como estão', asked - ids.size) : ''));
    return true;
  }

  /** País, continente e zonas de novo pela base de países (corrige QSOs antigos). */
  refreshEntity(q: Qso): Qso {
    const info = this.cty.lookup(q.call);
    if (!info) return q;
    // sem mudança devolve o mesmo QSO: quem chama conta só os que mudaram
    if (q.country === info.name && q.dxcc === (info.dxcc ?? q.dxcc) && q.cont === info.cont && q.cqz === info.cqz && q.ituz === info.ituz) return q;
    return { ...q, dxcc: info.dxcc ?? q.dxcc, country: info.name, cont: info.cont, cqz: info.cqz, ituz: info.ituz };
  }

  async deleteQso(q: Qso) {
    if (q.id === undefined) return;
    const id = q.id;
    await this.locked(async () => {
      await this.need().remove(id);
      this.log = this.log.filter((x) => x.id !== id);
    });
    this.notify(t('QSO com {0} excluído (está na lixeira)', q.call));
  }

  /** Lixeira (aba Banco de dados). */
  trash(): Promise<TrashItem[]> {
    return this.store ? this.store.trash() : Promise.resolve([]);
  }

  /** Itens da lixeira que não deu para ler. */
  get trashSkipped(): number {
    return this.store?.trashSkipped ?? 0;
  }

  async restoreQso(id: number): Promise<boolean> {
    const q = await this.locked(async () => {
      let back: Qso | undefined;
      try {
        back = await this.need().restore(id);
      } catch (e) {
        // o erro pode ter vindo depois de ele voltar, ao ler: mostra o que está no banco (0.49.1)
        const had = new Set(this.log.map((x) => x.id));
        await this.reread();
        back = this.log.find((x) => !had.has(x.id));
        if (!back) throw e;
      }
      if (back && !this.log.some((x) => x.id === back.id)) this.log = [...this.log, back].sort((a, b) => a.start.localeCompare(b.start));
      return back;
    });
    if (!q) {
      this.notify(t('Esse QSO não está mais na lixeira.'), 'erro');
      return false;
    }
    this.onLogBehind(q.start.slice(0, 10));
    this.notify(t('QSO com {0} voltou para o log', q.call));
    return true;
  }

  async emptyTrash() {
    await this.need().emptyTrash();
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
    this.keepStation();
    // o Station Location em uso fica guardado no perfil que sai
    this.profiles = updateProfile(this.profiles, this.profiles.active, { lotwLocation: this.lotwLocation.get() });
    this.profiles = { ...this.profiles, active: id };
    const p = activeProfile(this.profiles);
    this.station = { ...p.station };
    saveStation(this.station);
    // vazio também: o local do perfil que saiu assinaria os QSOs deste com a estação errada
    const had = !!this.lotwLocation.get();
    this.lotwLocation.set(p.lotwLocation);
    this.saveProfiles();
    this.notify(
      t('Perfil: {0} ({1})', p.name, p.station.call || '—') +
        (had && !p.lotwLocation ? '. ' + t('Escolha o Station Location do LoTW deste perfil antes de enviar (QSL Manager).') : ''),
    );
  }

  /** Novo perfil copiando a estação dada; fica ativo. O Station Location do LoTW não é copiado: ele é de outra estação. */
  newProfile(name: string, from: Station) {
    this.keepStation();
    this.profiles = updateProfile(this.profiles, this.profiles.active, { lotwLocation: this.lotwLocation.get() });
    this.profiles = addProfile(this.profiles, name, from);
    this.lotwLocation.set('');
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
      this.keepStation();
      const p = activeProfile(this.profiles);
      this.station = { ...p.station };
      saveStation(this.station);
      this.lotwLocation.set(p.lotwLocation);
    }
    this.saveProfiles();
  }

  /** Nome do log aberto para o rodapé. */
  get logLabel(): string {
    return this.logFile ? logName(this.logFile) : 'zululog.db';
  }

  /** Abre outro arquivo de log (recarrega o programa com ele). */
  async switchLog(path: string) {
    const p = path.trim();
    if (p === this.logFile) return;
    if (!(await this.mayLeave())) return;
    if (this.logFile) this.recentLogs = pushRecent(this.recentLogs, this.logFile);
    if (p) this.recentLogs = pushRecent(this.recentLogs, p);
    localStorage.setItem(RECENT_KEY, JSON.stringify(this.recentLogs));
    if (p) localStorage.setItem(LOGFILE_KEY, p);
    else localStorage.removeItem(LOGFILE_KEY);
    location.reload();
  }

  /** Troca o log por um backup. O log de agora fica guardado na mesma pasta, e o programa recarrega. */
  async restoreBackup(path: string) {
    if (!(await this.mayLeave())) return;
    await this.locked(async () => {
      await closeLogFile();
      this.store = undefined;
      let old = '';
      try {
        old = await db.restore(path);
      } catch (e) {
        // nem desfazer deu certo: o log não está no lugar, e abrir agora criaria um vazio
        const stuck = /^LOG-FORA-DO-LUGAR:([^|]+)\|([\s\S]*)$/.exec(e instanceof Error ? e.message : String(e));
        if (stuck) {
          this.dbOpen = false;
          this.log = [];
          try {
            localStorage.setItem(STUCK_KEY, JSON.stringify([...this.stuckList().filter((x) => x.file !== this.logFile), { file: this.logFile, old: stuck[1] }]));
          } catch {
            /* o aviso abaixo diz o nome */
          }
          this.notify(t('Não voltei o backup, e o log não pôde ser posto de volta no lugar: {0}. Seus QSOs estão guardados em {1}, na pasta do log. Feche o Papa Yankee Logger e abra de novo: ele tenta terminar.', stuck[2], stuck[1]), 'erro', 3600_000);
          return;
        }
        this.notify(t('Não voltei o backup, e o log continua como estava: {0}', e instanceof Error ? e.message : String(e)), 'erro');
        // o que está na tela sai do arquivo que abriu, nunca do que estava antes
        const s = await openStore().catch(() => undefined);
        const log = await s?.all().catch(() => undefined);
        this.dbOpen = !!log;
        if (log) this.log = log;
        this.store = log && s;
        return;
      }
      // daqui em diante o arquivo já é outro: com o log fechado, nada do que está na tela pode ser gravado nele
      this.dbOpen = false;
      this.log = [];
      const failed: string[] = [];
      for (const step of [() => localStorage.setItem(RESTORED_KEY, old), () => this.onLogBehind()])
        try {
          step();
        } catch (e) {
          failed.push(e instanceof Error ? e.message : String(e));
        }
      if (!failed.length) return location.reload();
      this.notify(t('O backup voltou, e o log de antes ficou guardado como {0}. Só não consegui anotar isso no programa ({1}). Vou recarregar.', old, failed.join('; ')), 'erro');
      setTimeout(() => location.reload(), 6000);
    });
  }

  async openLogFile() {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const f = await open({ title: t('Abrir outro arquivo de log'), multiple: false, filters: [{ name: 'Papa Yankee Logger (SQLite)', extensions: ['db', 'sqlite'] }] });
    if (typeof f === 'string') await this.switchLog(f);
  }

  async newLogFile() {
    const { save } = await import('@tauri-apps/plugin-dialog');
    const f = await save({ title: t('Novo arquivo de log'), defaultPath: 'novo-log.db', filters: [{ name: 'Papa Yankee Logger (SQLite)', extensions: ['db'] }] });
    if (f) await this.switchLog(/\.db$/i.test(f) ? f : f + '.db');
  }

  /** Importa ADIF, CSV (planilha) ou Cabrillo (concurso); o formato sai do conteúdo. */
  async importAdif() {
    const f = await pickTextFile(t('Importar log (ADIF, CSV ou Cabrillo)'), ['adi', 'adif', 'csv', 'txt', 'cbr', 'log']);
    if (!f) return;
    if (!this.store) return this.notify(t('Não importei nada: o log não está aberto.'), 'erro');
    const fmt = detectFormat(f.name, f.text);
    let records: AdifRecord[];
    let ignored: string[] = [];
    let badQuotes: number[] = [];
    let badZones: string[] = [];
    let badTimes: string[] = [];
    let unsureFreqs: string[] = [];
    let refused: { what: string }[] = [];
    let trimmed = 0;
    let cut = false;
    if (fmt === 'csv') ({ records, ignored, badQuotes, badZones, badTimes, unsureFreqs } = parseCsv(f.text));
    else if (fmt === 'cabrillo') records = parseCabrillo(f.text).records;
    else ({ records, refused, trimmed, cut } = parseAdif(f.text));
    if (!records.length && !badZones.length && !badTimes.length && !refused.length) {
      this.notify(t('Não achei nenhum QSO em {0}. Aceito ADIF, CSV com os nomes das colunas na primeira linha, ou Cabrillo.', f.name), 'erro');
      return;
    }
    const valid: Qso[] = [];
    let bad = 0;
    const badDates: string[] = [];
    for (const r of records) {
      const q = recordToQso(r);
      if (!q || !q.band || !q.mode) {
        bad++;
        if (r.QSO_DATE && !isRealDate(r.QSO_DATE)) badDates.push(`${r.CALL ?? '?'} ${r.QSO_DATE}`);
        continue;
      }
      valid.push(this.fillEntity(q));
    }
    let plan = importPlan(this.log, valid);
    if (plan.fresh.length || plan.named.length || plan.sat.length || plan.filled.length) {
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
        const store = this.store;
        await this.locked(async () => {
          // de novo na vez de gravar: outro QSO (ou outra importação) pode ter entrado durante o backup
          plan = importPlan(this.log, valid);
          const changed = [...plan.named, ...plan.sat, ...plan.filled];
          if (changed.length || plan.fresh.length) this.log = await store.importMany(changed, plan.fresh);
        });
      } catch (e) {
        // a gravação é tudo ou nada, mas o erro pode ter vindo depois dela (ao reler): mostra o que está no banco
        let missing: number;
        try {
          missing = await this.locked(async () => {
            await this.reread();
            return importPlan(this.log, valid).fresh.length;
          });
        } catch (e2) {
          // nem gravou com certeza, nem dá para saber: dizer "entraram 0" faria importar de novo (0.49.1)
          this.notify(t('Não sei se a importação entrou: {0}. Não precisa importar de novo agora; espere o aviso de que o log foi lido.', e2 instanceof Error ? e2.message : String(e2)), 'erro', 60_000);
          return;
        }
        // pode ter entrado: as confirmações desses dias precisam ser buscadas de novo, e buscar à toa não faz mal
        this.behind([...plan.fresh, ...plan.named, ...plan.sat].map((q) => [undefined, q]));
        this.notify(t('A importação falhou ({0}). Entraram {1} de {2} QSOs.', String(e), Math.max(0, plan.fresh.length - missing), plan.fresh.length), 'erro');
        return;
      }
    }
    const { fresh, named, sat, filled, dups, ambiguous, near } = plan;
    this.behind([...fresh, ...named, ...sat].map((q) => [undefined, q]));
    const generic = fresh.filter((q) => q.mode === 'DATA').length;
    const parts = [t('{0} QSOs importados de {1}', fresh.length, f.name)];
    if (named.length) parts.push(t('{0} que estavam como DATA ganharam o modo certo', named.length));
    if (dups) parts.push(t('{0} já estavam no log', dups));
    if (filled.length) parts.push(t('{0} que já estavam no log ganharam nome, grid ou confirmação que faltavam', filled.length));
    if (sat.length) parts.push(t('{0} que já estavam no log ganharam o satélite que o arquivo informa', sat.length));
    const few = (l: string[]) => l.slice(0, 5).join(', ') + (l.length > 5 ? '…' : '');
    if (ambiguous.length)
      parts.push(t('{0} podem ser de mais de um QSO do log, e deixei o log como estava; confira à mão: {1}', ambiguous.length, few(ambiguous.map((q) => `${q.call} ${q.start.slice(0, 16).replace('T', ' ')} ${q.submode || q.mode} ${q.extra.SAT_NAME ?? ''}`.trim()))));
    if (near.length)
      parts.push(t('{0} no mesmo minuto de outro igual, mas com segundos diferentes: não importei; se for outro contato, registre à mão: {1}', near.length, few(near.map((q) => `${q.call} ${q.start.slice(0, 19).replace('T', ' ')} ${q.submode || q.mode}`))));
    if (cut) parts.push(t('o arquivo termina no meio de um QSO: pode estar incompleto, exporte de novo no outro programa'));
    if (unsureFreqs.length) parts.push(t('{0} frequências para conferir, porque a unidade (MHz ou kHz) não está clara ou não combina com a banda: {1}', unsureFreqs.length, few(unsureFreqs)));
    if (refused.length) parts.push(t('{0} ficaram de fora porque um campo essencial veio cortado (tamanho errado no arquivo): {1}', refused.length, few(refused.map((x) => x.what))));
    if (trimmed) parts.push(t('{0} entraram sem um campo secundário, que veio cortado (frequência, país, zona…)', trimmed));
    const oddBands = [...new Set(fresh.filter((q) => !knownBand(q.band)).map((q) => q.band))];
    if (oddBands.length) parts.push(t('banda que não existe ({0}): corrija em Utilitários → Conferir o log', few(oddBands)));
    if (bad) parts.push(t('{0} sem indicativo, data, hora válida, banda ou modo', bad));
    if (badDates.length) parts.push(t('datas que não existem: {0}', badDates.slice(0, 5).join(', ') + (badDates.length > 5 ? '…' : '')));
    if (generic) parts.push(t('{0} entraram com o modo DATA: o arquivo só diz "digital" (troque no Gerenciador de QSOs)', generic));
    if (ignored.length) parts.push(t('colunas ignoradas: {0}', ignored.join(', ')));
    if (badZones.length) parts.push(t('{0} ficaram de fora porque não entendi o fuso (use -03:00 ou UTC): {1}', badZones.length, badZones.slice(0, 5).join(', ') + (badZones.length > 5 ? '…' : '')));
    if (badTimes.length) parts.push(t('{0} ficaram de fora porque não entendi a hora: {1}', badTimes.length, few(badTimes)));
    if (badQuotes.length) parts.push(t('aspas sem fechar, confira as linhas: {0}', badQuotes.slice(0, 10).join(', ')));
    if (fmt !== 'adif') parts.unshift(fmt === 'csv' ? 'CSV' : 'Cabrillo');
    this.notify(parts.join(' · '), fresh.length || named.length || sat.length || !(bad || badZones.length || badTimes.length || refused.length) && !cut ? 'ok' : 'erro');
  }

  async exportAdif() {
    const day = new Date().toISOString().slice(0, 10);
    const name = `${this.station.call || 'zululog'}-${day}.adi`.replace(/[\\/]/g, '-');
    const path = await this.saveText(t('Exportar ADIF'), name, 'adi', writeAdif(this.log, VERSION));
    if (path) this.notify(t('{0} QSOs exportados para {1}', this.log.length, path));
  }

  async exportKml() {
    const day = new Date().toISOString().slice(0, 10);
    const name = `${this.station.call || 'zululog'}-${day}.kml`.replace(/[\\/]/g, '-');
    const home = isGrid(this.station.grid) ? gridToLatLon(this.station.grid) : undefined;
    const text = writeKml(this.log, {
      call: this.station.call,
      home,
      homeGrid: this.station.grid,
      countryPos: (c) => this.lookup(c),
      confirmed: isConfirmed,
      labels: { confirmed: t('Confirmados'), worked: t('Não confirmados'), lines: t('Linhas'), qsos: 'QSOs', bands: t('Bandas'), modes: t('Modos'), first: t('Primeiro'), last: t('Último') },
    });
    const path = await this.saveText(t('Exportar para o Google Earth (KML)'), name, 'kml', text);
    if (path) this.notify(t('Mapa do log salvo em {0}. Abra no Google Earth.', path) + (text.includes('<LineString>') || !this.log.length ? '' : ' ' + t('Sem o grid da estação, saiu sem as linhas.')));
  }

  async loadCty() {
    const f = await pickTextFile(t('Base de países (cty.csv ou cty.dat)'), ['csv', 'dat']);
    if (!f) return;
    const db = parseCty(f.text);
    if (!db.size || db.bad > db.size) {
      this.notify(t('{0} não parece um cty.csv ou cty.dat', f.name), 'erro');
      return;
    }
    const today = new Date().toISOString().slice(0, 10);
    this.ctyPick++;
    saveCtyText(f.text, today);
    this.cty = db;
    this.ctyDate = today;
    // o arquivo que o operador escolheu não pode ser trocado sozinho no mês que vem
    const wasAuto = this.ctyAuto;
    this.setCtyAuto(false);
    // a escolha é do operador (pode ser uma base dele), mas ele precisa saber (0.48.6)
    const odd = !db.sane;
    this.notify(
      t('Base de países carregada: {0} entidades', db.size) +
        (wasAuto ? ' · ' + t('a atualização automática foi desligada') : '') +
        (odd ? ' · ' + t('ATENÇÃO: este arquivo tem erros, e alguns países podem sair errados. Para voltar à base boa, use Atualizar pela internet') : ''),
      odd ? 'erro' : 'ok',
      odd ? 15_000 : undefined,
    );
  }

  /** Muda quando o operador abre um arquivo: o download que já estava a caminho não toma o lugar dele (0.47.1). */
  private ctyPick = 0;

  setCtyAuto(on: boolean) {
    this.ctyAuto = on;
    saveCtyAuto(on);
  }

  /** Confere pouco depois de abrir e a cada 6 horas (há PC de estação que fica ligado semanas). */
  initCtyAuto() {
    const check = () => {
      if (!isTauri() || !this.ctyAuto || this.ctyUpdating || !ctyDue(this.ctyDate, loadCtyTry(), Date.now())) return;
      saveCtyTry(Date.now());
      void this.updateCty(true);
    };
    setTimeout(check, 60_000);
    setInterval(check, 6 * 3_600_000);
  }

  /** Baixa a Big CTY mais nova do country-files.com (só no programa instalado). `auto`: sem aviso se falhar. */
  async updateCty(auto = false) {
    if (this.ctyUpdating) return;
    if (!isTauri()) {
      this.notify(t('Atualizar pela internet só funciona no programa instalado'), 'erro');
      return;
    }
    this.ctyUpdating = true;
    const pick = this.ctyPick;
    try {
      const r = await httpGo(CTY_URL, { headers: { 'User-Agent': 'PapaYankeeLogger' } }, 180_000);
      if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
      // enquanto baixava, o operador abriu o arquivo dele ou desligou a atualização automática (0.47.1)
      if (pick !== this.ctyPick || (auto && !this.ctyAuto)) return;
      const text = r.text;
      const db = parseCty(text);
      // sozinho é mais exigente: arquivo cortado no meio não toma o lugar da base boa
      if (db.size < 300 || (auto && db.size < this.cty.size - 5) || !db.sane || (auto && !db.covers(this.cty))) throw new Error(t('o arquivo baixado não parece a base de países'));
      const today = new Date().toISOString().slice(0, 10);
      saveCtyText(text, today);
      this.cty = db;
      this.ctyDate = today;
      this.notify(t('Base de países atualizada: {0} entidades', db.size));
    } catch (e) {
      if (auto) console.warn('base de países:', e);
      else this.notify(t('Não consegui atualizar a base: ') + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.ctyUpdating = false;
    }
  }
}

export const app = new AppState();

/** 1536 → "1,5 KB"; 2_400_000 → "2,3 MB". */
export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toLocaleString(LOCALE, { maximumFractionDigits: 1 })} KB`;
  return `${(kb / 1024).toLocaleString(LOCALE, { maximumFractionDigits: 1 })} MB`;
}
