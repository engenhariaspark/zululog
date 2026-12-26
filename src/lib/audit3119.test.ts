/** 0.31.19: os achados reais da auditoria externa e da 5ª varredura. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
type Args = { body: string };
const net = vi.hoisted(() => ({ h: (_u: string, _b: string): string | Promise<string> => '', inv: (_c: string, _a: Args): unknown => undefined }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async (u: string, i?: { body?: string }) => new Response(await net.h(u, String(i?.body ?? ''))) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string, a: Args) => net.inv(c, a) }));
vi.mock('./store', async (o) => ({ ...(await o<object>()), isTauri: () => true }));

import { importPlan } from './adif';
import { app } from './app.svelte';
import { dueDownloads, dueUploads, emptyAuto, nextRun } from './autosync';
import { submodesClash } from './bands';
import { decodes } from './decodes.svelte';
import { lookup } from './net.svelte';
import { httpGo, HttpTimeout } from './nethttp';
import { prop } from './propagation.svelte';
import { matchConfirmation } from './qsl';
import { qsl } from './qslsync.svelte';
import { sameContact } from './qsodiff';
import { sameQso } from './contact';
import { mhzText, typedMhz } from './qsoentry';
import { rig, type WsjtxStatus } from './rig.svelte';
import { updater } from './update.svelte';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:10Z', band: '20m', mode: 'SSB', extra: {}, ...x });
const inner = app as unknown as { store: unknown; logFromWsjtx: (a: string, r: null) => Promise<void> };
const today = () => new Date().toISOString().slice(0, 10);

beforeEach(() => {
  let n = 100;
  inner.store = { add: async (q: Qso) => ({ ...q, id: ++n }), update: async () => undefined, updateMany: async () => undefined };
  app.log = [];
  app.station.call = 'PR8EP';
  qsl.log = [];
  qsl.cfg.since = {};
  Object.assign(qsl.cfg, { eqslUser: 'PR8EP', eqslPassword: 'x', eqslNick: '', clublogCall: '', hrdlogCall: '' });
});
afterEach(() => {
  net.h = () => '';
  net.inv = () => undefined;
  vi.useRealTimers();
});

describe('contas de um indicativo só', () => {
  it('QSO feito com outro indicativo seu não vai pela conta errada', async () => {
    app.log = [Q('K1ABC', { id: 1, stationCall: 'PR8EP' }), Q('W1AW', { id: 2, stationCall: 'PY2XYZ' }), Q('N1MM', { id: 3 })];
    let body = '';
    net.h = (_u, b) => ((body = decodeURIComponent(b)), 'Result: 2 out of 2 records added');
    await qsl.uploadEqsl();
    expect([body.includes('K1ABC'), body.includes('N1MM'), body.includes('W1AW')]).toEqual([true, true, false]);
    expect(app.log.map((q) => q.eqslSent)).toEqual(['Y', undefined, 'Y']);
    for (const s of ['eqsl', 'clublog', 'hrdlog'] as const) expect(qsl.left(s).map((q) => q.call)).toEqual(['W1AW']);
    expect(qsl.pendingClublog().map((q) => q.call)).toEqual(['K1ABC', 'N1MM']);
    expect(qsl.pendingHrdlog()).toHaveLength(2);
    // o QRZ e o Wavelog recebem o indicativo no QSO e conferem lá
    expect(qsl.pendingQrz()).toHaveLength(3);
  });
  it('usuário do eQSL que não é indicativo não segura nada', () => {
    qsl.cfg.eqslUser = 'edimilson';
    app.log = [Q('W1AW', { id: 2, stationCall: 'PY2XYZ' })];
    expect(qsl.pendingEqsl()).toHaveLength(1);
  });
});

describe('envio e busca', () => {
  it('mudar a estação do Wavelog no meio do envio só vale para o próximo', async () => {
    app.log = [Q('K1ABC', { id: 1 }), Q('W1AW', { id: 2 })];
    Object.assign(qsl.cfg, { wavelogUrl: 'https://x.org', wavelogKey: 'k', wavelogStation: '1' });
    const ids: string[] = [];
    net.inv = (c, a) => {
      if (c !== 'weblog_post') return undefined;
      ids.push((JSON.parse(a.body) as { station_profile_id: string }).station_profile_id);
      qsl.cfg.wavelogStation = '2';
      return { status: 201, text: '{"status":"created"}' };
    };
    await qsl.uploadWavelog();
    expect(ids).toEqual(['1', '1']);
  });
  it('eQSL: o recusado que veio junto com outro erro continua pendente; o aceito é confirmado um a um', async () => {
    app.log = [Q('K1ABC', { id: 1, mode: 'XXX', start: '2026-12-10T12:00:10Z' }), Q('K2DEF', { id: 2, start: '2026-12-09T11:00:00Z' }), Q('W1AW', { id: 3, start: '2026-12-08T11:00:00Z' })];
    const asked: string[] = [];
    const replies = [
      'Warning: Y=2026 M=12 D=10 K1ABC 20M XXX Bad Mode: XXX<br>Error: No match on eQSL_User/eQSL_Pswd for date 20261208 11:00',
      'Warning: Y=2026 M=12 D=09 K2DEF 20M SSB Bad record: Duplicate<br>Result: 0 out of 1 records added',
    ];
    net.h = (_u, b) => {
      asked.push(['K1ABC', 'K2DEF', 'W1AW'].filter((c) => b.includes(c)).join(','));
      return replies[asked.length - 1] ?? 'Result: 0 out of 0 records added';
    };
    // o pedido vai do mais novo para o mais velho
    await qsl.uploadEqsl();
    expect(asked).toEqual(['K1ABC,K2DEF,W1AW', 'K2DEF']);
    expect(app.log.filter((q) => q.eqslSent === 'Y').map((q) => q.call)).toEqual(['K2DEF']);
    expect(qsl.log.some((l) => l.kind === 'erro' && l.text.includes('K1ABC'))).toBe(true);
  });
  it('eQSL: página de erro ou arquivo cortado não adianta a data da busca', async () => {
    const card = '<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:3>SSB';
    const get = async (file: string) => {
      qsl.cfg.since = {};
      net.h = (u) => (u.includes('DownloadInBox') ? '<a href="downloadedfiles/x.adi">' : file);
      await qsl.downloadEqsl();
      return qsl.since('eqsl');
    };
    expect(await get('<html>Service temporarily unavailable</html>')).toBe('');
    expect(qsl.log[0].kind).toBe('erro');
    expect(await get(`eQSL<EOH>${card}<EOR>${card}`)).toBe('');
    expect(await get(`eQSL<EOH>${card}<EOR>\n`)).toBe(today());
    expect(await get('eQSL<EOH>\n')).toBe(today());
  });
  it('QRZ: página cheia sem dizer de onde continuar não adianta a data', async () => {
    qsl.cfg.qrzlogKey = 'A-B';
    net.h = () => 'RESULT=OK&COUNT=250&ADIF=' + '<CALL:5>K1ABC <QSO_DATE:8>20261210 <TIME_ON:4>1200 <BAND:3>20m <MODE:2>CW <EOR>'.repeat(250);
    await qsl.downloadQrz();
    expect([qsl.since('qrz'), qsl.log[0].kind]).toEqual(['', 'erro']);
  });
  it('site mudo: desiste no tempo marcado', async () => {
    vi.useFakeTimers();
    net.h = () => new Promise<string>(() => {});
    const p = httpGo('https://x', {}, 60_000).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(await p).toBeInstanceOf(HttpTimeout);
  });
  it('Club Log mudo não conta como queda da internet', async () => {
    app.log = [Q('K1ABC', { id: 1 })];
    Object.assign(qsl.cfg, { clublogToken: 'cl_abc123', clublogStop: '', clublogWait: 0, clublogDrops: 0 });
    vi.useFakeTimers();
    net.h = () => new Promise<string>(() => {});
    const p = qsl.uploadClublog();
    await vi.advanceTimersByTimeAsync(200_000);
    await p;
    expect([qsl.busy, qsl.cfg.clublogWait, qsl.cfg.clublogDrops, qsl.log[0].kind]).toEqual(['', 0, 0, 'erro']);
  });
});

describe('identidade do QSO', () => {
  it('o complemento vai para o QSO do mesmo indicativo seu', async () => {
    const rec = (own: string, c = '') => `<CALL:5>K1ABC <QSO_DATE:8>20261210 <TIME_ON:6>120010 <BAND:3>20m <MODE:3>FT8 <STATION_CALLSIGN:${own.length}>${own} ${c ? `<COMMENT:${c.length}>${c} ` : ''}<EOR>`;
    await inner.logFromWsjtx(rec('PR8EP'), null);
    await inner.logFromWsjtx(rec('PY2XYZ'), null);
    await inner.logFromWsjtx(rec('PR8EP', 'oi'), null);
    expect(Object.fromEntries(app.log.map((q) => [q.stationCall, q.comment]))).toEqual({ PR8EP: 'oi', PY2XYZ: undefined });
  });
  it('satélites diferentes, e satélite × troposfera, são dois QSOs; quem não diz pode ser o mesmo', () => {
    const s = (sat: string, sec = '40', prop = 'SAT') => Q('K1ABC', { band: '2m', mode: 'FM', start: `2026-12-10T12:00:${sec}Z`, extra: { ...(prop ? { PROP_MODE: prop } : {}), ...(sat ? { SAT_NAME: sat } : {}) } });
    const fresh = (a: Qso, b: Qso) => importPlan([a], [b]).fresh.length;
    expect(fresh(s('AO-91'), s('SO-50', '10'))).toBe(1);
    expect(fresh(s('AO-91'), s('', '10', 'TR'))).toBe(1);
    expect(fresh(s('AO-91'), s('AO91', '10'))).toBe(0);
    expect(fresh(s('AO-91'), s('RADFXSAT'))).toBe(0); // outro nome, mesmo segundo
    expect(fresh(s('AO-91'), s('', '10', ''))).toBe(0);
  });
  it('submodos diferentes são outro contato; USB e LSB não', () => {
    const j = (submode?: string) => Q('K1ABC', { mode: 'JT65', submode });
    expect([sameContact(j('JT65A'), j('JT65B')), sameContact(j('JT65A'), j('JT65A')), sameContact(j(), j('JT65B'))]).toEqual([false, true, false]); // 0.33.2: submodo que aparece também muda (sameQso segue tolerante)
    expect(sameQso(j(), j('JT65B'))).toBe(true);
    expect(importPlan([j('JT65A')], [j('JT65B')]).fresh).toHaveLength(1);
    expect([submodesClash({ submode: 'USB' }, { submode: 'LSB' }), submodesClash({ submode: 'BPSK31' }, { submode: 'PSK31' }), submodesClash({ submode: 'D-STAR' }, { submode: 'DSTAR' })]).toEqual([false, false, false]);
  });
  it('C4FM não confirma DMR', () => {
    const c = (submode?: string) => ({ call: 'K1ABC', start: '2026-12-10T12:00:00Z', band: '70cm', mode: 'DIGITALVOICE', submode, fields: {} });
    const log = [Q('K1ABC', { band: '70cm', mode: 'DIGITALVOICE', submode: 'DMR' })];
    expect([!!matchConfirmation(log, c('C4FM')), !!matchConfirmation(log, c('DMR')), !!matchConfirmation(log, c())]).toEqual([false, true, true]);
    expect(!!matchConfirmation([Q('K1ABC', { submode: 'USB' })], { ...c('LSB'), band: '20m', mode: 'SSB' })).toBe(true);
  });
  it('475 e 137 são kHz; 432 e 50.1 continuam MHz', () => {
    expect([typedMhz('475'), typedMhz('137'), typedMhz('475.2', '630m'), typedMhz('432'), typedMhz('50.1'), typedMhz('0.475')]).toEqual([0.475, 0.137, 0.4752, 432, 50.1, 0.475]);
    expect(mhzText('475')).toBe('0.475');
  });
});

describe('programa', () => {
  it('sem o log aberto não há backup: avisa e abre a página em vez de instalar', async () => {
    inner.store = undefined;
    await expect(app.backupBefore()).rejects.toThrow();
    const install = vi.fn();
    Object.assign(updater, { latest: { version: '9.9.9', url: 'https://x', auto: true }, pending: { version: '9.9.9', download: async () => {}, install } });
    app.dbOpen = false;
    const open = vi.spyOn(updater, 'openPage').mockResolvedValue(undefined);
    await updater.install();
    expect([install.mock.calls.length, open.mock.calls.length, updater.progress]).toEqual([0, 1, null]);
  });
  it('limpar o indicativo tira o "Consultando…"', async () => {
    Object.assign(lookup.cfg, { service: 'qrz', user: 'u' });
    let go: (v: undefined) => void = () => {};
    Object.assign(lookup, { client: { lookup: () => new Promise((r) => (go = r)) } });
    const p = lookup.lookup('K1ABC');
    expect(lookup.loading).toBe(true);
    await lookup.lookup('');
    expect(lookup.loading).toBe(false);
    go(undefined);
    await p;
  });
  it('relógio que esteve adiantado não para a agenda nem a busca', () => {
    const now = Date.now();
    const c = { ...emptyAuto, every: ['qrz' as const], down: ['lotw' as const], lastUp: now + 1e11, lastDown: now + 1e11 };
    expect([dueUploads(c, now), dueDownloads(c, now)]).toEqual([['qrz'], ['lotw']]);
    expect(nextRun(c, now)!).toBeLessThan(now);
    qsl.cfg.since = new Proxy({}, { get: () => '2031-01-01' });
    expect(qsl.since('eqsl')).toBe('');
    qsl.cfg.clublogWait = now + 1e11;
    expect(qsl.clublogWaiting).toBe(false);
    qsl.cfg.clublogWait = now + 60_000;
    expect(qsl.clublogWaiting).toBe(true);
  });
  it('sem internet ao abrir: a propagação tenta de novo em 1 min', async () => {
    vi.useFakeTimers();
    let n = 0;
    net.h = () => {
      n++;
      throw new Error('sem internet');
    };
    await prop.refresh();
    await vi.advanceTimersByTimeAsync(61_000);
    expect(n).toBe(2);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(n).toBe(2); // a seguinte só 2 min depois
    await vi.advanceTimersByTimeAsync(61_000);
    expect(n).toBe(3);
    vi.clearAllTimers();
  });
});

describe('WSJT-X', () => {
  const S = (id: string, x: Partial<WsjtxStatus> = {}): WsjtxStatus => ({ id, dialHz: 14_074_000, mode: 'FT8', dxCall: '', dxGrid: '', deCall: 'PR8EP', transmitting: false, ...x });
  it('duas janelas: uma não troca o indicativo nem a frequência da outra', () => {
    vi.useFakeTimers();
    const dx: string[] = [];
    rig.onDxCall = (c) => void dx.push(c);
    rig.wsjtxStatus(S('A', { dxCall: 'K1ABC' }));
    rig.wsjtxStatus(S('B', { dialHz: 7_074_000 }));
    rig.wsjtxStatus(S('A', { dxCall: 'K1ABC', mode: 'FT4' }));
    rig.wsjtxStatus(S('B', { dialHz: 7_074_000, mode: 'FT4' }));
    expect(dx).toEqual(['K1ABC']);
    expect(rig.wsjtx!.id).toBe('A');
    const row = decodes.classify({ id: 'B', isNew: true, timeMs: 0, snr: 0, dt: 0, df: 1000, mode: '~', message: 'CQ W1AW FN31', lowConfidence: false, offAir: false });
    expect(row.band).toBe('40m');
    rig.wsjtxStatus(S('B', { dialHz: 7_074_000, dxCall: 'W1AW' }));
    expect([rig.wsjtx!.id, dx.length]).toEqual(['B', 2]);
    // fechou a da tela: fica a outra; parado, o sinal de vida o mantém aceso; mudo, apaga
    rig.wsjtxGone('B');
    expect(rig.wsjtx!.id).toBe('A');
    vi.advanceTimersByTime(35_000);
    rig.wsjtxAlive('A');
    vi.advanceTimersByTime(35_000);
    rig.wsjtxGone();
    expect([rig.wsjtx?.id, rig.wsjtxSeen > 0]).toEqual(['A', true]);
    vi.advanceTimersByTime(10_000);
    rig.wsjtxGone();
    expect([rig.wsjtx, rig.wsjtxSeen]).toEqual([null, 0]);
    // voltou sem mudar nada
    rig.wsjtxAlive('A');
    expect(rig.wsjtx!.id).toBe('A');
    rig.wsjtxGone('A');
    expect(rig.wsjtx).toBeNull();
  });
});
