/** Enviar QSOs e baixar confirmações do LoTW (via TQSL) e do eQSL. */
import { app, VERSION } from './app.svelte';
import { writeAdif } from './adif';
import { isTauri } from './store';
import type { Qso } from './types';
import { confirmationReport, type ConfReport } from './confreport';
import {
  applyConfirmations,
  emptyQsl,
  eqslAdif,
  eqslDownloadLink,
  eqslResult,
  parseConfirmations,
  type Confirmation,
  type QslService,
  type QslSettings,
} from './qsl';
import {
  adifLine,
  clublogReply,
  clublogSent,
  qrzlogConfirmedAdif,
  qrzlogInsertOk,
  qrzlogReason,
  qrzlogReply,
  qrzlogSent,
} from './online';
import { t } from './i18n';

const KEY = 'zululog.qsl';

function load(): QslSettings {
  try {
    return { ...emptyQsl, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<QslSettings>) };
  } catch {
    return { ...emptyQsl };
  }
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<T>(cmd, args);
}

async function http(url: string, init?: { method?: string; body?: string; headers?: Record<string, string> }): Promise<string> {
  const { fetch } = await import('@tauri-apps/plugin-http');
  const r = await fetch(url, { ...init, headers: { 'User-Agent': `ZuluLog/${VERSION}`, ...(init?.headers ?? {}) } });
  if (!r.ok) throw new Error(t('o site respondeu {0}', r.status));
  return r.text();
}

/** Como `http`, mas devolve o código e o texto mesmo quando o site responde erro. */
async function httpRaw(url: string, init: { method: string; body: string | FormData; headers?: Record<string, string> }) {
  const { fetch } = await import('@tauri-apps/plugin-http');
  const r = await fetch(url, { ...init, headers: { 'User-Agent': `ZuluLog/${VERSION}`, ...(init.headers ?? {}) } });
  return { status: r.status, text: await r.text() };
}

const today = () => new Date().toISOString().slice(0, 10);
const ymd = () => today().replace(/-/g, '');

class QslSync {
  cfg = $state<QslSettings>(load());
  tqsl = $state<{ path: string | null; locations: string[] }>({ path: null, locations: [] });
  busy = $state<'' | 'lotw-up' | 'lotw-down' | 'eqsl-up' | 'eqsl-down' | 'clublog-up' | 'qrz-up' | 'qrz-down'>('');
  /** progresso do envio ao QRZ (um QSO por vez) */
  progress = $state('');
  private stop = false;
  log = $state<{ t: string; text: string; kind: 'ok' | 'erro' | 'info' }[]>([]);

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
  }

  /** Janela com os QSOs confirmados no último download (null = fechada). */
  report = $state<ConfReport | null>(null);
  /** a última, para reabrir pelo botão depois de fechar */
  lastReport = $state<ConfReport | null>(null);

  private showReport(service: QslService, before: Qso[], fresh: Qso[], missing: Confirmation[]) {
    if (!fresh.length && !missing.length) return;
    this.report = this.lastReport = confirmationReport(service, before, fresh, missing);
  }

  private say(text: string, kind: 'ok' | 'erro' | 'info' = 'info') {
    this.log = [{ t: new Date().toISOString().slice(11, 16) + 'Z', text, kind }, ...this.log].slice(0, 40);
  }

  async findTqsl() {
    if (!isTauri()) return;
    const r = await invoke<{ path: string | null; locations: string[] }>('tqsl_info', { path: this.cfg.tqslPath || null });
    this.tqsl = r;
    if (!this.cfg.location && r.locations.length) {
      this.cfg.location = r.locations[0];
      this.save();
    }
  }

  pendingLotw(): Qso[] {
    return app.log.filter((q) => q.lotwSent !== 'Y' && q.lotwRcvd !== 'Y');
  }
  pendingEqsl(): Qso[] {
    return app.log.filter((q) => q.eqslSent !== 'Y' && q.eqslRcvd !== 'Y');
  }

  pendingClublog(): Qso[] {
    return app.log.filter((q) => !clublogSent(q));
  }
  pendingQrz(): Qso[] {
    return app.log.filter((q) => !qrzlogSent(q));
  }

  private async markSent(qs: Qso[], which: 'lotw' | 'eqsl' | 'clublog' | 'qrz') {
    const d = ymd();
    const upd = qs.map((q) =>
      which === 'lotw'
        ? { ...q, lotwSent: 'Y', extra: { ...q.extra, LOTW_QSLSDATE: d } }
        : which === 'eqsl'
          ? { ...q, eqslSent: 'Y', extra: { ...q.extra, EQSL_QSLSDATE: d } }
          : which === 'clublog'
            ? { ...q, extra: { ...q.extra, CLUBLOG_QSO_UPLOAD_STATUS: 'Y', CLUBLOG_QSO_UPLOAD_DATE: d } }
            : { ...q, extra: { ...q.extra, QRZCOM_QSO_UPLOAD_STATUS: 'Y', QRZCOM_QSO_UPLOAD_DATE: d } },
    );
    await app.updateMany(upd, false);
  }

  /** Para o envio ao QRZ no meio. */
  cancel() {
    this.stop = true;
  }

  async uploadClublog() {
    const qs = this.pendingClublog();
    if (!qs.length) return this.say(t('ClubLog: nenhum QSO pendente de envio.'), 'ok');
    const c = this.cfg;
    const call = (c.clublogCall.trim() || app.station.call).toUpperCase();
    if (!c.clublogEmail || !c.clublogPassword) return this.say(t('ClubLog: informe e-mail e senha do ClubLog.'), 'erro');
    if (!c.clublogApiKey.trim()) return this.say(t('ClubLog: falta a chave de API do ClubLog.'), 'erro');
    if (!call) return this.say(t('ClubLog: informe o indicativo do log.'), 'erro');
    this.busy = 'clublog-up';
    try {
      // o ClubLog recebe arquivos de até alguns MB; mandamos em partes de 2000 QSOs
      for (let i = 0; i < qs.length; i += 2000) {
        const part = qs.slice(i, i + 2000);
        const form = new FormData();
        form.set('email', c.clublogEmail.trim());
        form.set('password', c.clublogPassword);
        form.set('callsign', call);
        form.set('api', c.clublogApiKey.trim());
        form.set('clear', '0');
        form.set('file', new Blob([writeAdif(part, VERSION)], { type: 'text/plain' }), 'zululog.adi');
        this.say(t('ClubLog: enviando {0} QSOs para o log {1}…', part.length, call));
        const r = await httpRaw('https://clublog.org/putlogs.php', { method: 'POST', body: form });
        const res = clublogReply(r.status, r.text);
        if (!res.ok) throw new Error(res.message);
        await this.markSent(part, 'clublog');
      }
      this.say(t('ClubLog: {0} QSOs enviados. O ClubLog processa o arquivo em alguns minutos.', qs.length), 'ok');
    } catch (e) {
      this.say(t('ClubLog: ') + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }

  private async qrzApi(params: Record<string, string>) {
    const body = new URLSearchParams({ KEY: this.cfg.qrzlogKey.trim(), ...params }).toString();
    const r = await httpRaw('https://logbook.qrz.com/api', {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    });
    if (r.status !== 200) throw new Error(t('o QRZ respondeu {0}', r.status));
    return qrzlogReply(r.text);
  }

  async uploadQrz() {
    const qs = this.pendingQrz();
    if (!qs.length) return this.say(t('QRZ: nenhum QSO pendente de envio.'), 'ok');
    if (!this.cfg.qrzlogKey.trim()) return this.say(t('QRZ: informe a chave de API do logbook do QRZ.com.'), 'erro');
    this.busy = 'qrz-up';
    this.stop = false;
    let ok = 0;
    let dup = 0;
    let fail = 0;
    let lastErr = '';
    try {
      this.say(t('QRZ: enviando {0} QSOs, um por vez…', qs.length));
      const done: Qso[] = [];
      for (let i = 0; i < qs.length && !this.stop; i++) {
        const r = await this.qrzApi({ ACTION: 'INSERT', ADIF: adifLine(qs[i], app.station.call) });
        const res = qrzlogInsertOk(r);
        if (res === 'erro') {
          fail++;
          lastErr = qrzlogReason(r);
          // chave errada: não adianta continuar
          if (/chave|assinatura/.test(lastErr)) break;
        } else {
          res === 'ok' ? ok++ : dup++;
          done.push(qs[i]);
        }
        if (done.length >= 25) await this.markSent(done.splice(0), 'qrz');
        this.progress = `${i + 1}/${qs.length}`;
      }
      if (done.length) await this.markSent(done, 'qrz');
      const msg = t('QRZ: {0} QSOs enviados{1}{2}{3}.', ok, dup ? t(', {0} já estavam lá', dup) : '', fail ? t(', {0} recusados ({1})', fail, lastErr) : '', this.stop ? t(' — parado por você') : '');
      this.say(msg, fail && !ok && !dup ? 'erro' : 'ok');
    } catch (e) {
      this.say('QRZ: ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
      this.progress = '';
    }
  }

  async downloadQrz(all = false) {
    if (!this.cfg.qrzlogKey.trim()) return this.say(t('QRZ: informe a chave de API do logbook do QRZ.com.'), 'erro');
    this.busy = 'qrz-down';
    try {
      const since = all ? '' : this.cfg.qrzlogSince;
      this.say(since ? t('QRZ: buscando QSOs alterados desde {0}…', since.split('-').reverse().join('/')) : t('QRZ: buscando o logbook inteiro…'));
      let after = 0;
      let total = 0;
      const confs = [];
      for (;;) {
        const opt = [`TYPE:ADIF`, `MAX:250`, `AFTERLOGID:${after}`];
        if (since) opt.push(`MODSINCE:${since}`);
        const r = await this.qrzApi({ ACTION: 'FETCH', OPTION: opt.join(',') });
        if (r.RESULT !== 'OK') {
          // sem nada novo o QRZ responde FAIL com COUNT=0
          if (r.COUNT === '0' || /no log entries/i.test(r.REASON ?? '')) break;
          throw new Error(qrzlogReason(r));
        }
        const page = qrzlogConfirmedAdif(r.ADIF ?? '');
        confs.push(...parseConfirmations(page.adif, 'qrz'));
        total += page.total;
        if (page.total < 250 || !page.maxLogId || page.maxLogId <= after) break;
        after = page.maxLogId;
        this.say(t('QRZ: lidos {0} QSOs…', total));
      }
      const before = app.log;
      const { changed, unmatched, fresh, missing } = applyConfirmations(before, confs, 'qrz');
      if (changed.length) await app.updateMany(changed, false);
      this.showReport('qrz', before, fresh, missing);
      this.cfg.qrzlogSince = today();
      this.save();
      this.say(
        t('QRZ: {0} QSOs lidos, {1} confirmados, {2} atualizados no log{3}.', total, confs.length, changed.length, unmatched ? t(', {0} sem QSO correspondente', unmatched) : ''),
        'ok',
      );
    } catch (e) {
      this.say('QRZ: ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }

  async uploadLotw() {
    const qs = this.pendingLotw();
    if (!qs.length) return this.say(t('LoTW: nenhum QSO pendente de envio.'), 'ok');
    const path = this.tqsl.path;
    if (!path) return this.say(t('LoTW: TQSL não encontrado. Instale o TQSL da ARRL ou informe o caminho.'), 'erro');
    this.busy = 'lotw-up';
    try {
      this.say(t('LoTW: assinando e enviando {0} QSOs pelo TQSL ({1})…', qs.length, this.cfg.location || t('local padrão')));
      const r = await invoke<{ code: number; ok: boolean; message: string; output: string }>('tqsl_upload', {
        tqsl: path,
        location: this.cfg.location,
        adif: writeAdif(qs, VERSION),
      });
      if (r.ok) {
        await this.markSent(qs, 'lotw');
        this.say(t('LoTW: {0}.', r.message), 'ok');
      } else {
        const detail = r.output.trim().split('\n').slice(-2).join(' ');
        this.say(t('LoTW: {0} (código {1}){2}', r.message, r.code, detail ? ' — ' + detail : ''), 'erro');
      }
    } catch (e) {
      this.say(t('LoTW: ') + String(e), 'erro');
    } finally {
      this.busy = '';
    }
  }

  async downloadLotw(all = false) {
    if (!this.cfg.lotwUser || !this.cfg.lotwPassword) return this.say(t('LoTW: informe usuário e senha do site do LoTW.'), 'erro');
    this.busy = 'lotw-down';
    try {
      const since = all || !this.cfg.lotwSince ? '1945-01-01' : this.cfg.lotwSince;
      const u = encodeURIComponent(this.cfg.lotwUser.trim());
      const p = encodeURIComponent(this.cfg.lotwPassword);
      this.say(t('LoTW: baixando confirmações desde {0}…', since.split('-').reverse().join('/')));
      const text = await http(
        `https://lotw.arrl.org/lotwuser/lotwreport.adi?login=${u}&password=${p}&qso_query=1&qso_qsl=yes&qso_qsldetail=yes&qso_qslsince=${since}`,
      );
      if (!/<eoh>/i.test(text)) throw new Error(/password|login/i.test(text) ? t('usuário ou senha do LoTW não aceitos') : t('resposta inesperada do LoTW'));
      const confs = parseConfirmations(text, 'lotw');
      const before = app.log;
      const { changed, unmatched, fresh, missing } = applyConfirmations(before, confs, 'lotw');
      if (changed.length) await app.updateMany(changed, false);
      this.showReport('lotw', before, fresh, missing);
      this.cfg.lotwSince = today();
      this.save();
      this.say(
        t('LoTW: {0} confirmações recebidas, {1} QSOs atualizados{2}.', confs.length, changed.length, unmatched ? t(', {0} sem QSO correspondente no log', unmatched) : ''),
        'ok',
      );
    } catch (e) {
      this.say(t('LoTW: ') + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }

  async uploadEqsl() {
    const qs = this.pendingEqsl();
    if (!qs.length) return this.say(t('eQSL: nenhum QSO pendente de envio.'), 'ok');
    if (!this.cfg.eqslUser || !this.cfg.eqslPassword) return this.say(t('eQSL: informe usuário e senha do eQSL.'), 'erro');
    this.busy = 'eqsl-up';
    let added = 0;
    let dups = 0;
    try {
      for (let i = 0; i < qs.length; i += 50) {
        const part = qs.slice(i, i + 50);
        const body = new URLSearchParams({
          EQSL_USER: this.cfg.eqslUser.trim(),
          EQSL_PSWD: this.cfg.eqslPassword,
          ADIFData: eqslAdif(part, this.cfg.eqslNick.trim()),
        }).toString();
        const html = await http('https://www.eqsl.cc/qslcard/ImportADIF.cfm', {
          method: 'POST',
          body,
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        });
        const r = eqslResult(html);
        if (r.error) throw new Error(r.error);
        added += r.added;
        dups += r.dups;
        await this.markSent(part, 'eqsl');
        this.say(t('eQSL: enviados {0} de {1}…', Math.min(i + 50, qs.length), qs.length));
      }
      this.say(t('eQSL: {0} QSOs aceitos{1}.', added, dups ? t(', {0} já estavam lá', dups) : ''), 'ok');
    } catch (e) {
      this.say(t('eQSL: ') + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }

  async downloadEqsl(all = false) {
    if (!this.cfg.eqslUser || !this.cfg.eqslPassword) return this.say(t('eQSL: informe usuário e senha do eQSL.'), 'erro');
    this.busy = 'eqsl-down';
    try {
      const since = all || !this.cfg.eqslSince ? '' : this.cfg.eqslSince.replace(/-/g, '') + '0000';
      const q = new URLSearchParams({ UserName: this.cfg.eqslUser.trim(), Password: this.cfg.eqslPassword });
      if (since) q.set('RcvdSince', since);
      if (this.cfg.eqslNick.trim()) q.set('QTHNickname', this.cfg.eqslNick.trim());
      this.say(t('eQSL: pedindo a caixa de entrada…'));
      const page = await http(`https://www.eqsl.cc/qslcard/DownloadInBox.cfm?${q}`);
      const link = eqslDownloadLink(page);
      if (!link) {
        const r = eqslResult(page);
        if (/no records|no QSLs/i.test(page)) {
          this.say(t('eQSL: nenhuma confirmação nova.'), 'ok');
          return;
        }
        throw new Error(r.error ?? t('o eQSL não mandou o arquivo'));
      }
      const text = await http(link);
      const confs = parseConfirmations(text, 'eqsl');
      const before = app.log;
      const { changed, unmatched, fresh, missing } = applyConfirmations(before, confs, 'eqsl');
      if (changed.length) await app.updateMany(changed, false);
      this.showReport('eqsl', before, fresh, missing);
      this.cfg.eqslSince = today();
      this.save();
      this.say(
        t('eQSL: {0} cartões recebidos, {1} QSOs atualizados{2}.', confs.length, changed.length, unmatched ? t(', {0} sem QSO correspondente', unmatched) : ''),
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

// só no modo de desenvolvimento: abrir a janela de confirmações pelo console para testar a tela
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as Record<string, unknown>).__zuluQsl = { qsl, confirmationReport };
