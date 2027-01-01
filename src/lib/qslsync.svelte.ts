/** Enviar QSOs e baixar confirmações do LoTW (via TQSL) e do eQSL. */
import { app, VERSION } from './app.svelte';
import { parseAdif, writeAdif } from './adif';
import { isTauri } from './store';
import { httpGo, HttpTimeout } from './nethttp';
import { sameContact } from './qsodiff';
import { lotwAdif, lotwPlacer, lotwSettle, outsideCert, type LotwCert } from './lotw';
import type { Qso } from './types';
import { confirmationReport, type ConfReport } from './confreport';
import { readReply } from './reply';
import {
  acceptCountry,
  applyConfirmations,
  emptyQsl,
  eqslAdif,
  eqslDownloadLink,
  eqslErrorPt,
  eqslReply,
  eqslEmpty,
  eqslSettle,
  eqslWhen,
  type Confirmation,
  type QslService,
  type QslSettings,
} from './qsl';
import {
  adifLine,
  CLUBLOG_API,
  clublogBatchItems,
  clublogFail,
  clublogFileOutcome,
  clublogLogPath,
  clublogPending,
  clublogTokenOk,
  clublogUpload,
  clublogUserAgent,
  eqslPending,
  lotwPending,
  type ClublogFail,
  qrzlogNothing,
  qrzlogInsertOk,
  qrzlogReason,
  qrzlogReply,
  qrzlogPending,
  weblogMark,
  weblogSent,
  weblogTarget,
  weblogOldTarget,
  hrdlogSent,
  qrzlogFatal,
  type SendReply,
  weblogApiUrl,
  weblogBody,
  weblogReply,
  hrdlogReply,
} from './online';
import type { UpSvc } from './autosync';
import { currentLogFile } from './logfile';
import { textHash } from './text';
import { LOCALE, showDate, t } from './i18n';
import { hideUrl, vault } from './vault';

const KEY = 'zululog.qsl';

function load(): QslSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>;
    // e-mail, senha de aplicativo e chave de API eram da API antiga do Club Log (até a 0.23): não guardar mais
    // a data da última busca não dizia de qual conta nem de qual log: a próxima busca é completa
    for (const k of ['clublogEmail', 'clublogPassword', 'clublogApiKey', 'lotwSince', 'eqslSince', 'qrzlogSince']) delete saved[k];
    const c = vault.fill(KEY, { ...emptyQsl, since: {}, ...(saved as Partial<QslSettings>) });
    c.wavelogFirst ??= weblogTarget(c.wavelogUrl, c.wavelogStation);
    if (!c.wavelogOld) {
      // uma vez só: as marcas antigas valem para o endereço configurado na hora da atualização
      const [target, mark] = [weblogTarget(c.wavelogUrl, c.wavelogStation), weblogOldTarget(c.wavelogUrl, c.wavelogStation)];
      if (c.wavelogFirst === mark) c.wavelogFirst = target;
      c.wavelogOld = target === mark ? { target: '', mark: '' } : { target, mark };
      vault.save(KEY, c);
    }
    return c;
  } catch {
    return { ...emptyQsl, since: {} };
  }
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('./native');
  return invoke<T>(cmd, args);
}

/** Quanto esperar a resposta inteira de um serviço (o eQSL demora para montar a caixa de entrada). */
const WAIT_MS = 180_000;

async function http(url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }): Promise<string> {
  const r = await httpGo(url, { ...init, headers: { 'User-Agent': `PapaYankeeLogger/${VERSION}`, ...(init?.headers ?? {}) } }, WAIT_MS, true);
  if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
  return r.text;
}

/** Como `http`, mas devolve o código e o texto mesmo quando o site responde erro. */
async function httpRaw(url: string, init: { method: string; body: string | FormData; headers?: Record<string, string> }) {
  const r = await httpGo(url, { ...init, headers: { 'User-Agent': `PapaYankeeLogger/${VERSION}`, ...(init.headers ?? {}) } }, WAIT_MS, true);
  return { status: r.status, text: r.text };
}

/** Pedido à API do Club Log com o token e o User-Agent que ela exige. */
async function clublogHttp(call: string, token: string, path: string, init: { method: string; json?: unknown; form?: FormData }) {
  const headers: Record<string, string> = { Authorization: `Bearer ${token.trim()}`, 'User-Agent': clublogUserAgent(VERSION, call), Accept: 'application/json' };
  if (init.json !== undefined) headers['Content-Type'] = 'application/json';
  try {
    const r = await httpGo(CLUBLOG_API + path, { method: init.method, headers, body: init.json !== undefined ? JSON.stringify(init.json) : init.form }, WAIT_MS, true);
    return { status: r.status, text: r.text, retryAfter: r.headers.get('Retry-After') };
  } catch (e) {
    // atendeu e ficou mudo: não é o Club Log fechando a porta
    if (e instanceof HttpTimeout) throw e;
    // conexão fechada sem resposta (o Club Log faz isso com quem passou muito do limite)
    return { status: 0, text: '', retryAfter: null };
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** até 500 QSOs vão em lotes de 100 (um pedido cada); mais que isso vai em arquivo ADIF */
const CLUBLOG_BATCH = 100;
const CLUBLOG_FILE_FROM = 500;
const CLUBLOG_FILE_SIZE = 5000;

const today = () => new Date().toISOString().slice(0, 10);
const ymd = () => today().replace(/-/g, '');

class QslSync {
  cfg = $state<QslSettings>(load());
  tqsl = $state<{ path: string | null; locations: string[] }>({ path: null, locations: [] });
  busy = $state<'' | 'lotw-up' | 'lotw-down' | 'eqsl-up' | 'eqsl-down' | 'clublog-up' | 'qrz-up' | 'qrz-down' | 'wavelog-up' | 'hrdlog-up'>('');
  /** progresso do envio ao QRZ (um QSO por vez) */
  progress = $state('');
  private stop = false;
  private turn = 0;
  log = $state<{ t: string; text: string; kind: 'ok' | 'erro' | 'info' }[]>([]);

  save() {
    vault.save(KEY, this.cfg);
  }

  /** Janela com os QSOs confirmados no último download (null = fechada). */
  report = $state<ConfReport | null>(null);
  /** a última, para reabrir pelo botão depois de fechar */
  lastReport = $state<ConfReport | null>(null);

  /** Grava as confirmações baixadas e abre o relatório. O cruzamento é feito na vez da gravação, com o log como está nessa hora. */
  private async applyConfs(confs: Confirmation[], which: QslService): Promise<{ changed: number; unmatched: number }> {
    let before: Qso[] = [];
    let r = applyConfirmations([], [], which);
    await app.changeLog((log) => {
      before = log;
      r = applyConfirmations(log, confs, which, (call) => app.cty.lookup(call)?.dxcc);
      return r.changed;
    }, false);
    this.showReport(which, before, r.fresh, r.missing);
    return { changed: r.changed.length, unmatched: r.unmatched };
  }

  /** O operador aceitou o país que o serviço diz: corrige o QSO e confirma. */
  async acceptEntity(c: Confirmation) {
    const r = this.report;
    if (!r || !c.otherDxcc) return;
    const said = $state.snapshot(c) as Confirmation;
    const done = await app.changeLog((log) => {
      const out = acceptCountry(log.find((x) => x.id !== undefined && x.id === said.otherDxcc?.id), said, r.service, app.cty.entities);
      return out ? [out] : [];
    });
    if (!done.length) return app.notify(t('Esse QSO mudou no log e não combina mais com a confirmação.'), 'erro');
    this.report = this.lastReport = { ...r, missing: r.missing.filter((x) => x !== c) };
    app.notify(t('QSO com {0} alterado', c.call));
  }

  private showReport(service: QslService, before: Qso[], fresh: Qso[], missing: Confirmation[]) {
    if (!fresh.length && !missing.length) return;
    this.report = this.lastReport = confirmationReport(service, before, fresh, missing, undefined, app.cty.entities);
  }

  /** Quais foram recusados, um a um e com o motivo: sem isso, o operador não sabe o que corrigir. */
  private refused(name: string, list: { q: Qso; why: string }[]) {
    if (!list.length) return;
    const line = ({ q, why }: { q: Qso; why: string }) => `${q.call} ${showDate(q.start)} ${q.band} — ${why}`;
    this.say(
      t('{0} recusou {1} QSOs, que continuam a enviar: {2}', name, list.length, list.slice(0, 8).map(line).join('; ') + (list.length > 8 ? t(' e mais {0}', list.length - 8) : '')) +
        // o Wavelog e o Ham365 não têm esse campo no Gerenciador
        (/Wavelog|Ham365/.test(name) ? '' : '. ' + t('Se não adianta insistir, escolha Não enviar no Gerenciador de QSOs.')),
      'erro',
    );
  }

  private say(text: string, kind: 'ok' | 'erro' | 'info' = 'info') {
    this.log = [{ t: new Date().toISOString().slice(11, 16) + 'Z', text, kind }, ...this.log].slice(0, 40);
  }

  /** A data da última busca vale para um serviço, uma conta e um arquivo de log. */
  private sinceKey(s: QslService): string {
    const c = this.cfg;
    const account =
      s === 'lotw' ? c.lotwUser.trim().toUpperCase() : s === 'eqsl' ? `${c.eqslUser.trim().toUpperCase()}/${c.eqslNick.trim()}` : 'h' + textHash(c.qrzlogKey.trim());
    return [s, account, currentLogFile()].join('|');
  }
  since(s: QslService): string {
    const d = this.cfg.since[this.sinceKey(s)] ?? '';
    // gravada com o relógio do PC adiantado: buscaria só o que ainda não aconteceu
    return d > today() ? '' : d;
  }
  /** `turn`: a vez em que a busca começou; se o log ganhou QSOs de lá para cá, ela não os viu e a data não anda. */
  private setSince(key: string, day: string, turn = this.turn) {
    if (turn !== this.turn) return;
    this.cfg.since = { ...this.cfg.since, [key]: day };
    this.save();
  }

  /**
   * O log ganhou QSOs que não estavam nele nas últimas buscas (backup de volta, importação, lixeira): as confirmações
   * deles podem já ter passado. `day`: o QSO mais antigo que entrou; a próxima busca começa na véspera dele (ninguém
   * confirma antes do contato). Sem `day`, é completa. QSO de agora não muda nada.
   */
  forgetSince(day = '') {
    if (day && day >= today()) return;
    this.turn++;
    const file = '|' + currentLogFile();
    const eve = day && new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);
    let moved = false;
    const since: Record<string, string> = {};
    for (const [k, d] of Object.entries(this.cfg.since)) {
      const stays = !k.endsWith(file) || (!!day && d <= day);
      moved ||= !stays;
      if (stays) since[k] = d;
      else if (eve) since[k] = eve;
    }
    if (!moved) return;
    this.cfg.since = since;
    this.save();
  }

  /** O Wavelog/Cloudlog configurado agora (servidor + perfil). */
  get weblogTarget(): string {
    return weblogTarget(this.cfg.wavelogUrl, this.cfg.wavelogStation);
  }
  weblogSent(q: Qso): boolean {
    const [target, old] = [this.weblogTarget, this.cfg.wavelogOld];
    return weblogSent(q, target, this.cfg.wavelogFirst) || (!!old?.mark && old.target === target && weblogSent(q, old.mark, '-'));
  }

  /** Certificados do TQSL: indicativo e datas. */
  certs = $state.raw<LotwCert[]>([]);
  private async loadCerts() {
    this.certs = await invoke<LotwCert[]>('tqsl_certs').catch(() => this.certs);
  }
  /** Fora das datas do certificado: o LoTW não aceita, então o QSO não fica na fila. */
  noCert = (q: Qso): boolean => outsideCert(q, this.certs, app.station.call);

  async findTqsl() {
    if (!isTauri()) return;
    await this.loadCerts();
    const r = await invoke<{ path: string | null; locations: string[] }>('tqsl_info', { path: this.cfg.tqslPath || null });
    this.tqsl = r;
    // só escolhe sozinho quando não há dúvida: um local e um perfil
    if (!this.cfg.location && r.locations.length === 1 && app.profiles.list.length === 1) {
      this.cfg.location = r.locations[0];
      this.save();
    }
  }

  /** O TQSL tem locais e este perfil ainda não escolheu o seu. */
  get lotwNeedsLocation(): boolean {
    return !this.cfg.location && this.tqsl.locations.length > 0;
  }

  /** O Station Location com que cada QSO vai; undefined = feito em outro lugar, sem perfil que diga qual (0.49.1). */
  private readonly placer = $derived.by(() => {
    // sem a lista do TQSL não há o que escolher
    if (!this.tqsl.locations.length) return () => this.cfg.location as string | undefined;
    const { active, list } = app.profiles;
    return lotwPlacer(
      list.map((p) =>
        p.id === active
          ? { call: app.station.call, grid: app.station.grid, location: this.cfg.location, active: true }
          : { call: p.station.call, grid: p.station.grid, location: p.lotwLocation, active: false },
      ),
    );
  });
  noPlace = (q: Qso): boolean => this.placer(q) === undefined;
  /** O LoTW não vai receber este QSO como está: data sem certificado ou lugar sem perfil. */
  lotwHeld = (q: Qso): boolean => this.noCert(q) || this.noPlace(q);

  pendingLotw(): Qso[] {
    return app.log.filter((q) => lotwPending(q) && !this.lotwHeld(q));
  }
  pendingEqsl(): Qso[] {
    return app.log.filter((q) => eqslPending(q) && !this.foreign('eqsl', q));
  }

  /** De quem é a conta do serviço (vazio = o serviço confere sozinho, ou ainda não se sabe). */
  accountCall(s: UpSvc): string {
    const c = this.cfg;
    const v = (s === 'eqsl' ? c.eqslUser : s === 'clublog' ? c.clublogCall.trim() || app.station.call : s === 'hrdlog' ? c.hrdlogCall.trim() || app.station.call : '').trim().toUpperCase();
    return /^(?=.*\d)(?=.*[A-Z])[A-Z0-9/]{3,}$/.test(v) ? v : '';
  }
  /** Feito com outro indicativo seu: nesta conta ele sairia como se fosse dela. */
  foreign(s: UpSvc, q: Qso): boolean {
    const acc = this.accountCall(s);
    const own = (q.stationCall || app.station.call).trim().toUpperCase();
    return !!acc && !!own && own !== acc;
  }
  /** Os que faltariam mandar, mas são de outro indicativo seu. */
  left(s: 'eqsl' | 'clublog' | 'hrdlog'): Qso[] {
    const pend = { eqsl: eqslPending, clublog: clublogPending, hrdlog: (q: Qso) => !hrdlogSent(q) }[s];
    return app.log.filter((q) => pend(q) && this.foreign(s, q));
  }

  pendingClublog(): Qso[] {
    return app.log.filter((q) => clublogPending(q) && !this.foreign('clublog', q));
  }
  pendingQrz(): Qso[] {
    return app.log.filter(qrzlogPending);
  }
  pendingWavelog(): Qso[] {
    return app.log.filter((q) => !this.weblogSent(q));
  }
  pendingHrdlog(): Qso[] {
    return app.log.filter((q) => !hrdlogSent(q) && !this.foreign('hrdlog', q));
  }

  /** QSOs que faltam mandar a um serviço. */
  pending(s: UpSvc): Qso[] {
    return s === 'lotw' ? this.pendingLotw() : s === 'eqsl' ? this.pendingEqsl() : s === 'clublog' ? this.pendingClublog() : s === 'qrz' ? this.pendingQrz() : s === 'wavelog' ? this.pendingWavelog() : this.pendingHrdlog();
  }

  /** Esperando o limite do Club Log. Ele nunca passa de um dia: mais que isso foi o relógio do PC que esteve errado. */
  get clublogWaiting(): boolean {
    const ms = (this.cfg.clublogWait || 0) - Date.now();
    return ms > 0 && ms <= 25 * 3_600_000;
  }

  /** O serviço tem os dados de acesso preenchidos? */
  ready(s: UpSvc | 'lotw-down'): boolean {
    const c = this.cfg;
    switch (s) {
      case 'lotw':
        return !!this.tqsl.path && !this.lotwNeedsLocation;
      case 'lotw-down':
        return !!(c.lotwUser && c.lotwPassword);
      case 'eqsl':
        return !!(c.eqslUser && c.eqslPassword);
      case 'clublog':
        return clublogTokenOk(c.clublogToken) && !!(c.clublogCall.trim() || app.station.call) && !c.clublogStop && !this.clublogWaiting;
      case 'qrz':
        return !!c.qrzlogKey.trim();
      case 'wavelog':
        return !!(c.wavelogUrl.trim() && c.wavelogKey.trim());
      case 'hrdlog':
        return !!(c.hrdlogCall.trim() || app.station.call) && !!c.hrdlogCode.trim();
    }
  }

  /** Manda o que falta (filtrado) a um serviço. */
  async upload(s: UpSvc, only: (q: Qso) => boolean = () => true) {
    if (s === 'lotw') return this.uploadLotw(only);
    if (s === 'eqsl') return this.uploadEqsl(only);
    if (s === 'clublog') return this.uploadClublog(only);
    if (s === 'qrz') return this.uploadQrz(only);
    if (s === 'wavelog') return this.uploadWavelog(only);
    return this.uploadHrdlog(only);
  }

  /** Token ou indicativo do Club Log trocado: libera o envio que tinha parado por erro. */
  clublogChanged() {
    // a espera do limite (429) fica: ele é da conta, não do token
    this.cfg.clublogStop = '';
    this.save();
  }

  /** Um pedido ao Club Log; qualquer resposta dele zera a conta dos pedidos sem resposta. */
  private async clublogAsk(...a: Parameters<typeof clublogHttp>) {
    const r = await clublogHttp(...a);
    if (r.status !== 0 && this.cfg.clublogDrops) {
      this.cfg.clublogDrops = 0;
      this.save();
    }
    return r;
  }

  /** Guarda o motivo de parar, para o envio automático não insistir (o Club Log bane quem insiste). */
  private clublogFailed(r: { status: number; text: string; retryAfter: string | null }): ClublogFail {
    const f = clublogFail(r.status, r.text, r.retryAfter, Date.now(), this.cfg.clublogDrops || 0);
    if (r.status === 0) this.cfg.clublogDrops = (this.cfg.clublogDrops || 0) + 1;
    if (f.stop === 'token') this.cfg.clublogStop = f.message;
    if (f.stop === 'wait') this.cfg.clublogWait = f.until;
    this.save();
    return f;
  }

  private async markSent(qs: Qso[], which: UpSvc, ids?: string[], target = '') {
    const d = ymd();
    const mark = (q: Qso, i: number): Qso =>
      which === 'wavelog'
        ? { ...q, extra: { ...q.extra, APP_ZULULOG_WAVELOG: weblogMark(q, target) } }
        : which === 'hrdlog'
          ? { ...q, extra: { ...q.extra, HRDLOG_QSO_UPLOAD_STATUS: 'Y', HRDLOG_QSO_UPLOAD_DATE: d } }
          : which === 'lotw'
        ? { ...q, lotwSent: 'Y', extra: { ...q.extra, LOTW_QSLSDATE: d } }
        : which === 'eqsl'
          ? { ...q, eqslSent: 'Y', extra: { ...q.extra, EQSL_QSLSDATE: d } }
          : which === 'clublog'
            ? { ...q, extra: { ...q.extra, CLUBLOG_QSO_UPLOAD_STATUS: 'Y', CLUBLOG_QSO_UPLOAD_DATE: d, ...(ids?.[i] ? { APP_CLUBLOG_QSOID: ids[i] } : {}) } }
            : { ...q, extra: { ...q.extra, QRZCOM_QSO_UPLOAD_STATUS: 'Y', QRZCOM_QSO_UPLOAD_DATE: d } };
    // `qs` é como estavam ao enviar: quem virou outro contato no meio não é marcado
    const { skipped: changed } = await app.changeMany(qs, (cur, sent, i) => (sameContact(cur, sent) ? mark(cur, i) : undefined), false);
    if (changed.length)
      app.notify(t('{0} mudou durante o envio e continua pendente; no serviço ficou como estava antes: confira lá.', changed.map((q) => q.call).slice(0, 5).join(', ')), 'erro');
  }

  /** Para o envio ao QRZ no meio. */
  cancel() {
    this.stop = true;
  }

  /**
   * Club Log pela REST API v1 (https://clublog.org/api/v1), com o token pessoal do usuário.
   * Até 500 QSOs: lotes de 100 em POST /qso/batch (resposta QSO a QSO, com o número no Club Log).
   * Mais que isso: arquivo ADIF em POST /logs/{call}/uploads, conferido a cada 6 s até terminar.
   * O arquivo só diz quantos foram recusados; se houve algum, os lotes dizem quais (os aceitos voltam como repetidos).
   * Qualquer recusa para o envio na hora; 401/403/404 param até trocar o token ou o indicativo.
   */
  async uploadClublog(only: (q: Qso) => boolean = () => true) {
    const qs = this.pendingClublog().filter(only);
    if (!qs.length) return this.say(t('ClubLog: nenhum QSO pendente de envio.'), 'ok');
    const c = this.cfg;
    const call = (c.clublogCall.trim() || app.station.call).toUpperCase();
    const token = c.clublogToken.trim();
    if (!clublogTokenOk(token)) return this.say(t('ClubLog: cole o token do Club Log (começa com cl_; crie em Settings → API).'), 'erro');
    if (!call) return this.say(t('ClubLog: informe o indicativo do log.'), 'erro');
    if (c.clublogStop) return this.say(t('ClubLog: parado — {0}. Troque o token ou o indicativo para tentar de novo.', c.clublogStop), 'erro');
    if (this.clublogWaiting) return this.say(t('ClubLog: esperando o limite do Club Log até {0}Z.', new Date(c.clublogWait).toISOString().slice(11, 16)), 'erro');
    if (!isTauri()) return this.say(t('{0}: só no programa instalado.', 'ClubLog'), 'erro');
    this.busy = 'clublog-up';
    try {
      if (qs.length <= CLUBLOG_FILE_FROM) {
        this.say(t('ClubLog: enviando {0} QSOs para o log {1}…', qs.length, call));
        const { ok, fail, test, lost, bad } = await this.clublogBatches(call, token, qs);
        if (test) return this.say(t('ClubLog: token de teste — o Club Log conferiu {0} QSOs e não gravou nada.', test), 'ok');
        this.say(t('ClubLog: {0} QSOs enviados{1}.', ok, (fail ? t(', {0} recusados', fail) : '') + (lost ? t(', {0} sem resposta clara do Club Log (continuam pendentes)', lost) : '')), lost || (fail && !ok) ? 'erro' : 'ok');
        this.refused('ClubLog', bad);
      } else await this.clublogFiles(call, token, qs);
    } catch (e) {
      this.say(t('ClubLog: ') + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
      this.progress = '';
    }
  }

  /** Manda em lotes e marca só os que o Club Log aceitou (ou já tinha). */
  private async clublogBatches(call: string, token: string, qs: Qso[]) {
    let ok = 0;
    let fail = 0;
    let test = 0;
    /** a resposta não diz o que houve com eles: não são marcados, e vão de novo no próximo envio */
    let lost = 0;
    const bad: { q: Qso; why: string }[] = [];
    for (let i = 0; i < qs.length; i += CLUBLOG_BATCH) {
      if (i) await sleep(2000);
      const part = qs.slice(i, i + CLUBLOG_BATCH);
      const r = await this.clublogAsk(call, token, '/qso/batch', { method: 'POST', json: { qsos: part.map((q) => ({ call, adif: adifLine(q, call) })) } });
      if (r.status !== 200) {
        throw new Error(this.clublogFailed(r).message);
      }
      const items = clublogBatchItems(r.text);
      // os itens vêm na ordem do envio, sem dizer de qual QSO são: faltando algum, não dá para saber qual (0.38.2).
      // Mandar de novo não duplica: o Club Log responde "duplicate"
      if (items.length !== part.length) {
        lost += part.length;
        this.progress = `${Math.min(i + CLUBLOG_BATCH, qs.length)}/${qs.length}`;
        continue;
      }
      const done: Qso[] = [];
      const ids: string[] = [];
      part.forEach((q, k) => {
        const it = items[k];
        if (it.test) test++;
        else if (it.ok) {
          done.push(q);
          ids.push(it.qsoid);
        } else {
          fail++;
          bad.push({ q, why: it.message });
        }
      });
      ok += done.length;
      if (done.length) await this.markSent(done, 'clublog', ids);
      this.progress = `${Math.min(i + CLUBLOG_BATCH, qs.length)}/${qs.length}`;
    }
    return { ok, fail, test, lost, bad };
  }

  private async clublogFiles(call: string, token: string, qs: Qso[]) {
    let sent = 0;
    let refused = 0;
    const bad: { q: Qso; why: string }[] = [];
    const check = async (part: Qso[]) => {
      this.say(t('ClubLog: conferindo QSO a QSO quais o Club Log aceitou…'));
      const r = await this.clublogBatches(call, token, part);
      sent += r.ok;
      refused += part.length - r.ok;
      bad.push(...r.bad);
    };
    for (let i = 0; i < qs.length; i += CLUBLOG_FILE_SIZE) {
      const part = qs.slice(i, i + CLUBLOG_FILE_SIZE);
      const form = new FormData();
      // nunca clear=1: apagaria o log inteiro no Club Log antes de importar
      form.set('file', new Blob([writeAdif(part, VERSION)], { type: 'text/plain' }), 'zululog.adi');
      this.say(t('ClubLog: enviando {0} QSOs para o log {1}…', part.length, call));
      const r = await this.clublogAsk(call, token, `${clublogLogPath(call)}/uploads`, { method: 'POST', form });
      if (r.status === 409) {
        // o mesmo arquivo já foi processado nos últimos 3 dias, mas pode ter tido recusados
        await check(part);
        continue;
      }
      if (r.status !== 202 && r.status !== 200) {
        throw new Error(this.clublogFailed(r).message);
      }
      const up = clublogUpload(r.text);
      if (up.status === 'test') return this.say(t('ClubLog: token de teste — o Club Log conferiu o arquivo e não gravou nada.'), 'ok');
      if (!up.id) throw new Error(t('o Club Log não devolveu o número do envio'));
      // conferir no máximo a cada 5 s (regra do Club Log); desiste depois de ~15 min
      let st = up;
      for (let k = 0; k < 150 && !st.finished; k++) {
        await sleep(6000);
        this.progress = t('{0} na fila do Club Log', `${i + part.length}/${qs.length}`);
        const g = await this.clublogAsk(call, token, `${clublogLogPath(call)}/uploads/${encodeURIComponent(up.id)}?limit=1`, { method: 'GET' });
        if (g.status !== 200) {
          throw new Error(this.clublogFailed(g).message);
        }
        st = clublogUpload(g.text);
      }
      if (!st.finished) throw new Error(t('o Club Log ainda não processou o arquivo; veja o relatório de envio no site antes de mandar de novo'));
      const outcome = clublogFileOutcome(st, part.length);
      if (outcome === 'all') {
        await this.markSent(part, 'clublog');
        sent += part.length;
      } else if (outcome === 'none') refused += part.length;
      else await check(part);
    }
    this.say(
      t('ClubLog: {0} QSOs enviados{1}.', sent, refused ? t(', {0} recusados', refused) : '') +
        (refused > bad.length ? ' ' + t('Os recusados continuam pendentes; veja o motivo no relatório de envio do Club Log.') : ''),
      refused && !sent ? 'erro' : 'ok',
    );
    this.refused('ClubLog', bad);
  }

  /** Um QSO por vez (Wavelog/Cloudlog e HRDlog), marcando os enviados de 25 em 25. */
  private async oneByOne(
    name: string,
    busy: 'wavelog-up' | 'hrdlog-up',
    which: UpSvc,
    qs: Qso[],
    send: (q: Qso) => Promise<SendReply>,
    target = '',
  ) {
    this.busy = busy;
    this.stop = false;
    let ok = 0;
    let dup = 0;
    let fail = 0;
    let lastErr = '';
    const bad: { q: Qso; why: string }[] = [];
    try {
      this.say(t('{0}: enviando {1} QSOs…', name, qs.length));
      const done: Qso[] = [];
      try {
        for (let i = 0; i < qs.length && !this.stop; i++) {
          const r = await send(qs[i]);
          if (r.res === 'erro') {
            fail++;
            if (r.fatal) {
              lastErr = r.message;
              break;
            }
            bad.push({ q: qs[i], why: r.message });
          } else {
            r.res === 'ok' ? ok++ : dup++;
            done.push(qs[i]);
          }
          if (done.length >= 25) await this.markSent(done.splice(0), which, undefined, target);
          this.progress = `${i + 1}/${qs.length}`;
        }
      } finally {
        // a internet caiu no meio: os que já entraram ficam marcados
        if (done.length) await this.markSent(done, which, undefined, target);
      }
      const msg = t('{0}: {1} QSOs enviados{2}{3}{4}.', name, ok, dup ? t(', {0} já estavam lá', dup) : '', fail ? (lastErr ? t(', {0} recusados ({1})', fail, lastErr) : t(', {0} recusados', fail)) : '', this.stop ? t(' — parado por você') : '');
      this.say(msg, fail && !ok && !dup ? 'erro' : 'ok');
      this.refused(name, bad);
    } catch (e) {
      this.say(name + ': ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
      this.progress = '';
    }
  }

  async uploadWavelog(only: (q: Qso) => boolean = () => true) {
    const qs = this.pendingWavelog().filter(only);
    const name = 'Wavelog/Cloudlog';
    if (!qs.length) return this.say(t('{0}: nenhum QSO pendente de envio.', name), 'ok');
    const url = weblogApiUrl(this.cfg.wavelogUrl);
    if (!url || !this.cfg.wavelogKey.trim()) return this.say(t('{0}: informe o endereço e a chave de API.', name), 'erro');
    if (!isTauri()) return this.say(t('{0}: só no programa instalado.', name), 'erro');
    // o destino é o de quando o envio começou: mudar a configuração no meio só vale para o próximo
    const { wavelogKey: key, wavelogStation } = this.cfg;
    const own = app.station.call;
    await this.oneByOne(name, 'wavelog-up', 'wavelog', qs, async (q) => {
      const r = await invoke<{ status: number; text: string }>('weblog_post', { url, body: weblogBody(key, wavelogStation || '1', adifLine(q, own)) });
      return weblogReply(r.status, r.text);
    }, this.weblogTarget);
  }

  async uploadHrdlog(only: (q: Qso) => boolean = () => true) {
    const qs = this.pendingHrdlog().filter(only);
    const name = 'Ham365';
    if (!qs.length) return this.say(t('{0}: nenhum QSO pendente de envio.', name), 'ok');
    const call = (this.cfg.hrdlogCall.trim() || app.station.call).toUpperCase();
    if (!call || !this.cfg.hrdlogCode.trim()) return this.say(t('Ham365: informe o indicativo e o código de envio.'), 'erro');
    const code = this.cfg.hrdlogCode.trim();
    await this.oneByOne(name, 'hrdlog-up', 'hrdlog', qs, async (q) => {
      const body = new URLSearchParams({ Callsign: call, Code: code, App: `Papa Yankee Logger ${VERSION}`, ADIFData: adifLine(q, call) }).toString();
      // pelo TLS do Windows: o servidor do Ham365 (robot.hrdlog.net, o mesmo do antigo HRDlog) só tem cifras que o fetch do plugin recusa
      const r = isTauri()
        ? await invoke<{ status: number; text: string }>('hrdlog_post', { body })
        : await httpRaw('https://robot.hrdlog.net/NewEntry.aspx', { method: 'POST', body, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } });
      if (r.status !== 200) return { res: 'erro' as const, message: t('o Ham365 respondeu {0}', r.status) };
      return hrdlogReply(r.text);
    });
  }

  private async qrzApi(key: string, params: Record<string, string>) {
    const body = new URLSearchParams({ KEY: key, ...params }).toString();
    const r = await httpRaw('https://logbook.qrz.com/api', {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    if (r.status !== 200) throw new Error(t('o QRZ respondeu {0}', r.status));
    return qrzlogReply(r.text);
  }

  async uploadQrz(only: (q: Qso) => boolean = () => true) {
    const qs = this.pendingQrz().filter(only);
    if (!qs.length) return this.say(t('QRZ: nenhum QSO pendente de envio.'), 'ok');
    if (!this.cfg.qrzlogKey.trim()) return this.say(t('QRZ: informe a chave de API do logbook do QRZ.com.'), 'erro');
    this.busy = 'qrz-up';
    const key = this.cfg.qrzlogKey.trim();
    const own = app.station.call;
    this.stop = false;
    let ok = 0;
    let dup = 0;
    let fail = 0;
    let lastErr = '';
    const bad: { q: Qso; why: string }[] = [];
    try {
      this.say(t('QRZ: enviando {0} QSOs, um por vez…', qs.length));
      const done: Qso[] = [];
      try {
        for (let i = 0; i < qs.length && !this.stop; i++) {
          const r = await this.qrzApi(key, { ACTION: 'INSERT', ADIF: adifLine(qs[i], own) });
          const res = qrzlogInsertOk(r);
          if (res === 'erro') {
            fail++;
            // chave errada: não adianta continuar
            if (qrzlogFatal(r)) {
              lastErr = qrzlogReason(r);
              break;
            }
            bad.push({ q: qs[i], why: qrzlogReason(r) });
          } else {
            res === 'ok' ? ok++ : dup++;
            done.push(qs[i]);
          }
          if (done.length >= 25) await this.markSent(done.splice(0), 'qrz');
          this.progress = `${i + 1}/${qs.length}`;
        }
      } finally {
        if (done.length) await this.markSent(done, 'qrz');
      }
      const msg = t('QRZ: {0} QSOs enviados{1}{2}{3}.', ok, dup ? t(', {0} já estavam lá', dup) : '', fail ? (lastErr ? t(', {0} recusados ({1})', fail, lastErr) : t(', {0} recusados', fail)) : '', this.stop ? t(' — parado por você') : '');
      this.say(msg, fail && !ok && !dup ? 'erro' : 'ok');
      this.refused('QRZ.com', bad);
    } catch (e) {
      this.say('QRZ: ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
      this.progress = '';
    }
  }

  async downloadQrz(all = false) {
    if (!app.dbOpen) return this.say(t('{0}: o log não está aberto; não baixei nada. Feche e abra o Papa Yankee Logger.', 'QRZ'), 'erro');
    if (!this.cfg.qrzlogKey.trim()) return this.say(t('QRZ: informe a chave de API do logbook do QRZ.com.'), 'erro');
    this.busy = 'qrz-down';
    try {
      const key = this.sinceKey('qrz');
      const { turn } = this;
      const api = this.cfg.qrzlogKey.trim();
      let cut = false;
      // o dia em que o pedido saiu: se virar 00:00 UTC no meio, a próxima busca não pula nada
      const day = today();
      const since = all ? '' : this.since('qrz');
      this.say(since ? t('QRZ: buscando QSOs alterados desde {0}…', since.split('-').reverse().join('/')) : t('QRZ: buscando o logbook inteiro…'));
      let after = 0;
      let total = 0;
      const confs = [];
      for (;;) {
        const opt = [`TYPE:ADIF`, `MAX:250`, `AFTERLOGID:${after}`];
        if (since) opt.push(`MODSINCE:${since}`);
        const r = await this.qrzApi(api, { ACTION: 'FETCH', OPTION: opt.join(',') });
        if (r.RESULT !== 'OK') {
          // sem nada novo o QRZ responde FAIL com COUNT=0
          if (qrzlogNothing(r)) break;
          throw new Error(qrzlogReason(r));
        }
        const page = readReply(r.ADIF ?? '', 'qrz');
        confs.push(...page.confs);
        total += page.total;
        // registro estragado no meio: o resto ainda vale, e a data não anda
        if (!page.whole) cut = true;
        // registro sem fim, ou menos QSOs do que ele diz: a resposta chegou cortada
        if (page.cut || (page.total < 250 && Number(r.COUNT) > total)) {
          cut = true;
          break;
        }
        if (page.total < 250) break;
        // página cheia sem dizer de onde continuar: há mais QSOs que não dá para pedir
        if (!page.maxLogId || page.maxLogId <= after) {
          cut = true;
          break;
        }
        after = page.maxLogId;
        this.say(t('QRZ: lidos {0} QSOs…', total));
      }
      const { changed, unmatched } = await this.applyConfs(confs, 'qrz');
      if (cut) {
        this.say(t('QRZ: a busca ficou incompleta (lidos {0} QSOs, {1} atualizados no log). A próxima começa da mesma data.', total, changed), 'erro');
        return;
      }
      this.setSince(key, day, turn);
      this.say(
        t('QRZ: {0} QSOs lidos, {1} confirmados, {2} atualizados no log{3}.', total, confs.length, changed, unmatched ? t(', {0} sem QSO correspondente', unmatched) : ''),
        'ok',
      );
    } catch (e) {
      this.say('QRZ: ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }

  /** Marcados como enviados ao LoTW e sem confirmação. */
  sentNoConf(): Qso[] {
    return app.log.filter((q) => (q.lotwSent ?? '').toUpperCase() === 'Y' && (q.lotwRcvd ?? '').toUpperCase() !== 'Y');
  }

  /** `again`: manda de novo os que estão marcados como enviados e não confirmaram (o TQSL separa os que o LoTW já tem). */
  async uploadLotw(only: (q: Qso) => boolean = () => true, again = false) {
    if (this.busy) return;
    // o certificado pode ter sido renovado com o programa aberto: a fila depende das datas dele
    this.busy = 'lotw-up';
    try {
      await this.loadCerts();
      const asked = (again ? this.sentNoConf() : app.log.filter((q) => lotwPending(q) && !this.noCert(q))).filter(only);
      const placer = this.placer;
      const all = asked.filter((q) => this.noCert(q) || placer(q) !== undefined);
      const held = asked.filter((q) => !this.noCert(q) && placer(q) === undefined);
      if (held.length)
        this.say(
          t('LoTW: {0} QSOs não foram, porque são de outro grid seu ({1}) e nenhum perfil com esse indicativo e grid tem Station Location: {2}', held.length, [...new Set(held.map((q) => q.myGrid))].slice(0, 4).join(', '), held.slice(0, 8).map((q) => `${q.call} ${showDate(q.start)}`).join('; ') + (held.length > 8 ? t(' e mais {0}', held.length - 8) : '')),
          'erro',
        );
      if (!all.length && held.length) return;
      if (!all.length) return this.say(t('LoTW: nenhum QSO pendente de envio.'), 'ok');
      // o local é o de quando o envio começou: trocar de perfil no meio só vale para o próximo
      const { path } = this.tqsl;
      if (!path) return this.say(t('LoTW: TQSL não encontrado. Instale o TQSL da ARRL ou informe o caminho.'), 'erro');
      if (this.lotwNeedsLocation) return this.say(t('LoTW: escolha o Station Location deste perfil antes de enviar.'), 'erro');
      const label = (q: Qso) => `${q.call} ${showDate(q.start)}`;
      const list = (items: string[]) => items.slice(0, 8).join('; ') + (items.length > 8 ? t(' e mais {0}', items.length - 8) : '');
      const out = all.filter(this.noCert);
      const qs = all.filter((q) => !this.noCert(q));
      /** Estavam marcados como enviados e não foram: voltam a pendentes. */
      const unmark = async (bad: Qso[]) => {
        if (again && bad.length) await app.changeMany(bad, (cur, seen) => (sameContact(cur, seen) && cur.lotwRcvd !== 'Y' ? { ...cur, lotwSent: undefined } : cur), false);
      };
      if (out.length) {
        await unmark(out);
        this.say(t('LoTW: {0} QSOs ficaram de fora porque nenhum certificado seu cobre a data deles: {1}', out.length, list(out.map(label))), 'erro');
      }
      if (!qs.length) return;
      // um envio por Station Location: cada QSO vai com o do lugar onde foi feito (0.49.1)
      const groups = new Map<string, Qso[]>();
      for (const q of qs) {
        const g = groups.get(placer(q)!);
        if (g) g.push(q);
        else groups.set(placer(q)!, [q]);
      }
      for (const [location, qs] of groups) {
        this.say(t('LoTW: assinando e enviando {0} QSOs pelo TQSL ({1})…', qs.length, location || t('local padrão')));
        const r = await invoke<{ code: number; ok: boolean; message: string; output: string }>('tqsl_upload', {
          tqsl: path,
          location,
          adif: lotwAdif(qs),
        });
        if (!r.ok) {
          const detail = r.output.trim().split('\n').slice(-2).join(' ');
          this.say(t('LoTW: {0} (código {1}){2}', r.message, r.code, detail ? ' — ' + detail : ''), 'erro');
          continue;
        }
        const st = lotwSettle(qs, r.code, r.output);
        if (st.sent.length) {
          await this.markSent(st.sent, 'lotw');
          this.say(r.code === 8 ? t('LoTW: {0} QSOs já tinham sido enviados antes.', st.sent.length) : t('LoTW: {0} QSOs entregues (os novos e os que já estavam lá).', st.sent.length), 'ok');
        }
        await unmark(st.rejected.map((x) => x.q));
        this.refused('LoTW (TQSL)', st.rejected);
        if (st.unsure.length)
          this.say(
            t('LoTW: o TQSL deixou QSOs de fora sem dizer quais; não marquei {0} como enviados. Resposta dele: {1}', st.unsure.length, r.output.trim().split('\n').slice(-3).join(' ') || r.code),
            'erro',
          );
      }
    } catch (e) {
      this.say(t('LoTW: ') + String(e), 'erro');
    } finally {
      this.busy = '';
    }
  }

  /** Para o download do LoTW que está em andamento. */
  cancelDownload = $state.raw<(() => void) | null>(null);

  /** Baixa um arquivo que pode demorar: mostra o andamento, dá para cancelar e nunca fica parado para sempre. */
  private async slowHttp(url: string, waitMs = 300_000, idleMs = 60_000): Promise<string> {
    const { fetch } = await import('@tauri-apps/plugin-http');
    const ac = new AbortController();
    const t0 = Date.now();
    let last = t0;
    let got = 0;
    let giveUp: (e: Error) => void = () => {};
    const stopped = new Promise<never>((_, rej) => (giveUp = rej));
    this.cancelDownload = () => giveUp(new Error(t('download cancelado')));
    const tick = setInterval(() => {
      const now = Date.now();
      this.progress = got
        ? t('Recebidos {0} MB…', (got / 1048576).toLocaleString(LOCALE, { maximumFractionDigits: 1 }))
        : t('Esperando o LoTW montar o arquivo… {0} s', Math.round((now - t0) / 1000));
      if (now - last > (got ? idleMs : waitMs)) giveUp(new Error(t('o site parou de responder. Tente de novo daqui a pouco.')));
    }, 1000);
    const work = async () => {
      const r = await fetch(url, { headers: { 'User-Agent': `PapaYankeeLogger/${VERSION}` }, signal: ac.signal, connectTimeout: 30_000 });
      if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
      const reader = r.body?.getReader();
      if (!reader) return r.text();
      const dec = new TextDecoder();
      let text = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) return text + dec.decode();
        got += value.length;
        last = Date.now();
        text += dec.decode(value, { stream: true });
      }
    };
    const job = work();
    job.catch(() => undefined);
    try {
      return await Promise.race([job, stopped]);
    } catch (e) {
      throw new Error(hideUrl(e instanceof Error ? e.message : String(e)));
    } finally {
      clearInterval(tick);
      ac.abort();
      this.progress = '';
      this.cancelDownload = null;
    }
  }

  /** Desde quando buscar tudo: nenhuma confirmação é mais antiga que o primeiro QSO do log, nem que o LoTW (2003). */
  lotwFirstDay(): string {
    const first = app.log.reduce((m, q) => (q.start < m ? q.start : m), today()).slice(0, 10);
    return first < '2003-01-01' ? '2003-01-01' : first;
  }

  async downloadLotw(all = false) {
    if (!app.dbOpen) return this.say(t('{0}: o log não está aberto; não baixei nada. Feche e abra o Papa Yankee Logger.', 'LoTW'), 'erro');
    if (!this.cfg.lotwUser || !this.cfg.lotwPassword) return this.say(t('LoTW: informe usuário e senha do site do LoTW.'), 'erro');
    this.busy = 'lotw-down';
    try {
      const key = this.sinceKey('lotw');
      const { turn } = this;
      // o dia em que o pedido saiu: o que chegar enquanto baixa vem na próxima
      const day = today();
      const last = all ? '' : this.since('lotw');
      const since = last || this.lotwFirstDay();
      // poucos dias: o LoTW responde em segundos. O log inteiro ele pode levar minutos para montar
      const small = !!last && Date.now() - Date.parse(last) < 60 * 86_400_000;
      const u = encodeURIComponent(this.cfg.lotwUser.trim());
      const p = encodeURIComponent(this.cfg.lotwPassword);
      this.say(t('LoTW: baixando confirmações desde {0}…', since.split('-').reverse().join('/')));
      const text = await this.slowHttp(
        `https://lotw.arrl.org/lotwuser/lotwreport.adi?login=${u}&password=${p}&qso_query=1&qso_qsl=yes&qso_qsldetail=yes&qso_withown=yes&qso_qslsince=${since}`,
        small ? 90_000 : 300_000,
      );
      if (!/<eoh>/i.test(text)) throw new Error(/password|login/i.test(text) ? t('usuário ou senha do LoTW não aceitos') : t('resposta inesperada do LoTW'));
      // o LoTW termina o arquivo com <APP_LoTW_EOF>: sem ele, a conexão caiu no meio
      const file = readReply(text, 'lotw');
      if (file.cut) throw new Error(t('o arquivo do LoTW chegou incompleto. Tente de novo.'));
      const { confs } = file;
      const { changed, unmatched } = await this.applyConfs(confs, 'lotw');
      // o que chegou inteiro vale, mas a conta não fecha: a próxima busca começa da mesma data
      if (!file.whole) {
        this.say(t('LoTW: o arquivo veio incompleto ou com defeito ({0} registros bons de {1}, {2} QSOs atualizados). A próxima busca começa da mesma data; tente de novo.', file.good, file.want ?? file.total, changed), 'erro');
        return;
      }
      this.setSince(key, day, turn);
      this.say(
        t('LoTW: {0} confirmações recebidas, {1} QSOs atualizados{2}.', confs.length, changed, unmatched ? t(', {0} sem QSO correspondente no log', unmatched) : ''),
        'ok',
      );
    } catch (e) {
      this.say(t('LoTW: ') + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }

  async uploadEqsl(only: (q: Qso) => boolean = () => true) {
    // mais novos primeiro: QSO antigo fora do período do QTH no eQSL não segura os recentes
    const qs = this.pendingEqsl()
      .filter(only)
      .sort((a, b) => b.start.localeCompare(a.start));
    if (!qs.length) return this.say(t('eQSL: nenhum QSO pendente de envio.'), 'ok');
    if (!this.cfg.eqslUser || !this.cfg.eqslPassword) return this.say(t('eQSL: informe usuário e senha do eQSL.'), 'erro');
    this.busy = 'eqsl-up';
    let added = 0;
    let dups = 0;
    let sent = 0;
    /** já sabemos que usuário e senha estão certos (o eQSL aceitou algum QSO) */
    let proven = false;
    let unsure = 0;
    const rejected: { q: Qso; why: string }[] = [];
    const outOfRange: Qso[] = [];
    const queue = [...qs];
    /** Estavam no pedido que parou com erro: vão de novo sem o que deu erro, e a resposta diz um a um. */
    const retry: Qso[] = [];
    // a conta é a de quando o envio começou
    const nick = this.cfg.eqslNick.trim();
    const user = this.cfg.eqslUser.trim();
    const password = this.cfg.eqslPassword;
    const label = (q: Qso) => `${q.call} ${showDate(q.start)} ${q.start.slice(11, 16)}`;
    const list = (items: string[]) => items.slice(0, 8).join('; ') + (items.length > 8 ? t(' e mais {0}', items.length - 8) : '');
    try {
      while (retry.length || queue.length) {
        const part = retry.length ? retry.splice(0) : queue.splice(0, 50);
        const body = new URLSearchParams({
          EQSL_USER: user,
          EQSL_PSWD: password,
          ADIFData: eqslAdif(part, nick),
        }).toString();
        const html = await http('https://www.eqsl.cc/qslcard/ImportADIF.cfm', {
          method: 'POST',
          body,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        });
        const r = eqslReply(html);
        if (r.error) {
          const at = r.errorAt ? part.findIndex((q) => eqslWhen(q).date === r.errorAt!.date && eqslWhen(q).time === r.errorAt!.time) : -1;
          if (at < 0 || !/No match on eQSL_User/i.test(r.error)) throw new Error(eqslErrorPt(r.error));
          // o eQSL leu os QSOs antes do que deu erro, mas pode ter recusado algum: os avisos dizem quais, e os
          // outros vão de novo num pedido só deles (os que entraram voltam como "já estava lá")
          if (at > 0) {
            proven = true;
            const before = part.slice(0, at);
            const st = eqslSettle(before, r);
            if (st.sent.length) await this.markSent(st.sent, 'eqsl');
            sent += st.sent.length;
            dups += st.sent.length;
            rejected.push(...st.rejected);
            retry.push(...before.filter((q) => !st.sent.includes(q) && !st.rejected.some((x) => x.q === q)));
          }
          // sem nenhum aceito ainda: pode ser senha errada; para e explica
          if (!proven) throw new Error(eqslErrorPt(r.error) + ' ' + t('QSO: {0}.', label(part[at])));
          // senha certa: esse dia está fora do período do QTH no eQSL; pula o dia e segue
          const day = eqslWhen(part[at]).date;
          const rest = [...part.slice(at), ...queue];
          queue.length = 0;
          for (const q of rest) (eqslWhen(q).date === day ? outOfRange : queue).push(q);
          if (outOfRange.length >= 300) break;
          continue;
        }
        if (r.total === null) throw new Error(t('o eQSL respondeu algo inesperado: "{0}"', r.text.slice(0, 200) || t('resposta vazia')));
        proven ||= r.added > 0 || r.dups > 0;
        added += r.added;
        dups += r.dups;
        const st = eqslSettle(part, r);
        if (st.sent.length) await this.markSent(st.sent, 'eqsl');
        sent += st.sent.length;
        rejected.push(...st.rejected);
        if (!st.sure) unsure += part.length - st.sent.length - st.rejected.length;
        this.say(t('eQSL: enviados {0} de {1}…', qs.length - queue.length - retry.length, qs.length));
      }
      const left = queue.length + retry.length;
      if (added || dups || (!rejected.length && !outOfRange.length))
        this.say(t('eQSL: {0} QSOs aceitos{1}.', added, dups ? t(', {0} já estavam lá', dups) : ''), added || dups ? 'ok' : 'info');
      if (rejected.length)
        this.say(
          t('eQSL recusou {0} QSOs (continuam pendentes): {1}', rejected.length, list(rejected.map(({ q, why }) => `${label(q)} — ${t(why)}`))),
          'erro',
        );
      if (outOfRange.length)
        this.say(
          t(
            'eQSL: {0} QSOs ficaram de fora porque o QTH cadastrado no eQSL não cobre a data deles (eQSL → My Profile → datas do QTH): {1}',
            outOfRange.length,
            list(outOfRange.map(label)),
          ) + (left ? ' ' + t('Faltaram {0} QSOs; envie de novo depois de acertar as datas.', left) : ''),
          'erro',
        );
      if (unsure)
        this.say(t('eQSL: não deu para conferir {0} QSOs um a um; ficam pendentes e vão de novo no próximo envio (os que já entraram voltam como "já estavam lá").', unsure));
    } catch (e) {
      this.say(t('eQSL: ') + (e instanceof Error ? e.message : String(e)), 'erro');
      if (sent) this.say(t('eQSL: {0} QSOs foram aceitos antes do erro.', sent), 'info');
    } finally {
      this.busy = '';
    }
  }

  async downloadEqsl(all = false) {
    if (!app.dbOpen) return this.say(t('{0}: o log não está aberto; não baixei nada. Feche e abra o Papa Yankee Logger.', 'eQSL'), 'erro');
    if (!this.cfg.eqslUser || !this.cfg.eqslPassword) return this.say(t('eQSL: informe usuário e senha do eQSL.'), 'erro');
    this.busy = 'eqsl-down';
    try {
      const key = this.sinceKey('eqsl');
      const { turn } = this;
      const day = today();
      const since = all || !this.since('eqsl') ? '' : this.since('eqsl').replace(/-/g, '') + '0000';
      const q = new URLSearchParams({ UserName: this.cfg.eqslUser.trim(), Password: this.cfg.eqslPassword });
      if (since) q.set('RcvdSince', since);
      if (this.cfg.eqslNick.trim()) q.set('QTHNickname', this.cfg.eqslNick.trim());
      this.say(t('eQSL: pedindo a caixa de entrada…'));
      const page = await http(`https://www.eqsl.cc/qslcard/DownloadInBox.cfm?${q}`);
      const link = eqslDownloadLink(page);
      if (!link) {
        if (eqslEmpty(page)) {
          this.say(t('eQSL: nenhuma confirmação nova.'), 'ok');
          return;
        }
        const r = eqslReply(page);
        const why = r.error ?? r.text.slice(0, 300);
        throw new Error(why ? eqslErrorPt(why) : t('o eQSL não mandou o arquivo'));
      }
      const text = await http(link);
      // uma página de erro também vem com "200 OK"; e cada cartão termina em <EOR>
      if (!/<eoh>/i.test(text)) throw new Error(t('o eQSL não mandou o arquivo de cartões. Tente de novo mais tarde.'));
      const file = readReply(text, 'eqsl');
      if (file.cut) throw new Error(t('o arquivo do eQSL chegou incompleto. Tente de novo.'));
      const { confs } = file;
      const { changed, unmatched } = await this.applyConfs(confs, 'eqsl');
      if (!file.whole) {
        this.say(t('eQSL: o arquivo veio com defeito ({0} cartões lidos, {1} QSOs atualizados). A próxima busca começa da mesma data; tente de novo.', confs.length, changed), 'erro');
        return;
      }
      this.setSince(key, day, turn);
      this.say(
        t('eQSL: {0} cartões recebidos, {1} QSOs atualizados{2}.', confs.length, changed, unmatched ? t(', {0} sem QSO correspondente', unmatched) : ''),
        'ok',
      );
    } catch (e) {
      this.say(t('eQSL: ') + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }
}

export const qsl = new QslSync();

// cada perfil de estação lembra o seu Station Location do TQSL
app.lotwLocation = {
  get: () => qsl.cfg.location,
  set: (v: string) => {
    qsl.cfg.location = v;
    qsl.save();
  },
};

app.onLogBehind = (day) => qsl.forgetSince(day);

// só no modo de desenvolvimento: abrir a janela de confirmações pelo console para testar a tela
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__zuluQsl = { qsl, confirmationReport };
