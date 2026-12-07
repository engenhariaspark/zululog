/** Enviar QSOs e baixar confirmações do LoTW (via TQSL) e do eQSL. */
import { app, VERSION } from './app.svelte';
import { writeAdif } from './adif';
import { isTauri } from './store';
import type { Qso } from './types';
import {
  applyConfirmations,
  emptyQsl,
  eqslAdif,
  eqslDownloadLink,
  eqslResult,
  parseConfirmations,
  type QslSettings,
} from './qsl';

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
  if (!r.ok) throw new Error(`o site respondeu ${r.status}`);
  return r.text();
}

const today = () => new Date().toISOString().slice(0, 10);
const ymd = () => today().replace(/-/g, '');

class QslSync {
  cfg = $state<QslSettings>(load());
  tqsl = $state<{ path: string | null; locations: string[] }>({ path: null, locations: [] });
  busy = $state<'' | 'lotw-up' | 'lotw-down' | 'eqsl-up' | 'eqsl-down'>('');
  log = $state<{ t: string; text: string; kind: 'ok' | 'erro' | 'info' }[]>([]);

  save() {
    localStorage.setItem(KEY, JSON.stringify(this.cfg));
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

  private async markSent(qs: Qso[], which: 'lotw' | 'eqsl') {
    const d = ymd();
    const upd = qs.map((q) =>
      which === 'lotw'
        ? { ...q, lotwSent: 'Y', extra: { ...q.extra, LOTW_QSLSDATE: d } }
        : { ...q, eqslSent: 'Y', extra: { ...q.extra, EQSL_QSLSDATE: d } },
    );
    await app.updateMany(upd);
  }

  async uploadLotw() {
    const qs = this.pendingLotw();
    if (!qs.length) return this.say('LoTW: nenhum QSO pendente de envio.', 'ok');
    const path = this.tqsl.path;
    if (!path) return this.say('LoTW: TQSL não encontrado. Instale o TQSL da ARRL ou informe o caminho.', 'erro');
    this.busy = 'lotw-up';
    try {
      this.say(`LoTW: assinando e enviando ${qs.length} QSOs pelo TQSL (${this.cfg.location || 'local padrão'})…`);
      const r = await invoke<{ code: number; ok: boolean; message: string; output: string }>('tqsl_upload', {
        tqsl: path,
        location: this.cfg.location,
        adif: writeAdif(qs, VERSION),
      });
      if (r.ok) {
        await this.markSent(qs, 'lotw');
        this.say(`LoTW: ${r.message}.`, 'ok');
      } else {
        const detail = r.output.trim().split('\n').slice(-2).join(' ');
        this.say(`LoTW: ${r.message} (código ${r.code})${detail ? ' — ' + detail : ''}`, 'erro');
      }
    } catch (e) {
      this.say('LoTW: ' + String(e), 'erro');
    } finally {
      this.busy = '';
    }
  }

  async downloadLotw(all = false) {
    if (!this.cfg.lotwUser || !this.cfg.lotwPassword) return this.say('LoTW: informe usuário e senha do site do LoTW.', 'erro');
    this.busy = 'lotw-down';
    try {
      const since = all || !this.cfg.lotwSince ? '1945-01-01' : this.cfg.lotwSince;
      const u = encodeURIComponent(this.cfg.lotwUser.trim());
      const p = encodeURIComponent(this.cfg.lotwPassword);
      this.say(`LoTW: baixando confirmações desde ${since.split('-').reverse().join('/')}…`);
      const text = await http(
        `https://lotw.arrl.org/lotwuser/lotwreport.adi?login=${u}&password=${p}&qso_query=1&qso_qsl=yes&qso_qsldetail=yes&qso_qslsince=${since}`,
      );
      if (!/<eoh>/i.test(text)) throw new Error(/password|login/i.test(text) ? 'usuário ou senha do LoTW não aceitos' : 'resposta inesperada do LoTW');
      const confs = parseConfirmations(text, 'lotw');
      const { changed, unmatched } = applyConfirmations(app.log, confs, 'lotw');
      if (changed.length) await app.updateMany(changed);
      this.cfg.lotwSince = today();
      this.save();
      this.say(
        `LoTW: ${confs.length} confirmações recebidas, ${changed.length} QSOs atualizados${unmatched ? `, ${unmatched} sem QSO correspondente no log` : ''}.`,
        'ok',
      );
    } catch (e) {
      this.say('LoTW: ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }

  async uploadEqsl() {
    const qs = this.pendingEqsl();
    if (!qs.length) return this.say('eQSL: nenhum QSO pendente de envio.', 'ok');
    if (!this.cfg.eqslUser || !this.cfg.eqslPassword) return this.say('eQSL: informe usuário e senha do eQSL.', 'erro');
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
        this.say(`eQSL: enviados ${Math.min(i + 50, qs.length)} de ${qs.length}…`);
      }
      this.say(`eQSL: ${added} QSOs aceitos${dups ? `, ${dups} já estavam lá` : ''}.`, 'ok');
    } catch (e) {
      this.say('eQSL: ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }

  async downloadEqsl(all = false) {
    if (!this.cfg.eqslUser || !this.cfg.eqslPassword) return this.say('eQSL: informe usuário e senha do eQSL.', 'erro');
    this.busy = 'eqsl-down';
    try {
      const since = all || !this.cfg.eqslSince ? '' : this.cfg.eqslSince.replace(/-/g, '') + '0000';
      const q = new URLSearchParams({ UserName: this.cfg.eqslUser.trim(), Password: this.cfg.eqslPassword });
      if (since) q.set('RcvdSince', since);
      if (this.cfg.eqslNick.trim()) q.set('QTHNickname', this.cfg.eqslNick.trim());
      this.say('eQSL: pedindo a caixa de entrada…');
      const page = await http(`https://www.eqsl.cc/qslcard/DownloadInBox.cfm?${q}`);
      const link = eqslDownloadLink(page);
      if (!link) {
        const r = eqslResult(page);
        if (/no records|no QSLs/i.test(page)) {
          this.say('eQSL: nenhuma confirmação nova.', 'ok');
          return;
        }
        throw new Error(r.error ?? 'o eQSL não mandou o arquivo');
      }
      const text = await http(link);
      const confs = parseConfirmations(text, 'eqsl');
      const { changed, unmatched } = applyConfirmations(app.log, confs, 'eqsl');
      if (changed.length) await app.updateMany(changed);
      this.cfg.eqslSince = today();
      this.save();
      this.say(
        `eQSL: ${confs.length} cartões recebidos, ${changed.length} QSOs atualizados${unmatched ? `, ${unmatched} sem QSO correspondente` : ''}.`,
        'ok',
      );
    } catch (e) {
      this.say('eQSL: ' + (e instanceof Error ? e.message : String(e)), 'erro');
    } finally {
      this.busy = '';
    }
  }
}

export const qsl = new QslSync();
