/** 0.31.21: os achados da auditoria da 0.31.20 e os parecidos achados ao conferir. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso, Station } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) }, location: { reload: () => undefined } });
});
const net = vi.hoisted(() => ({ h: (_u: string, _b: string): string => '', urls: [] as string[], inv: (_c: string): unknown => 'antigo.db' }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async (u: string, i?: { body?: string }) => (net.urls.push(u), new Response(net.h(u, String(i?.body ?? '')))) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string) => net.inv(c) }));
vi.mock('./store', async (o) => ({ ...(await o<object>()), isTauri: () => true, closeLogFile: async () => undefined }));

import { importPlan, parseAdif, recordToQso, writeAdif } from './adif';
import { app } from './app.svelte';
import { isSat } from './entity';
import { parseCsv } from './importers';
import { checkLog } from './logcheck';
import { byCountry, summary } from './logstats';
import { lookup } from './net.svelte';
import { lotwPending, weblogOldTarget, weblogReply, weblogTarget } from './online';
import { stationFor } from './profiles';
import { applyConfirmations, matchConfirmation, parseConfirmations } from './qsl';
import { readReply } from './reply';
import { qsl } from './qslsync.svelte';
import { emptyStation } from './settings';
import { readRows } from './store';
import { isConfirmed, totals } from './worked';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...x });
const inner = app as any;
const today = () => new Date().toISOString().slice(0, 10);
const open = () => {
  let n = 100;
  inner.store = { add: async (q: Qso) => ({ ...q, id: ++n }), update: async () => undefined, updateMany: async () => undefined, restore: async () => Q('K1ABC', { id: 5, start: '2015-01-01T00:00:00Z' }) };
};
const rec = '<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:3>SSB<QSL_RCVD:1>Y';
const lotw = (n: number, body: string) => `x<APP_LoTW_NUMREC:1>${n}<EOH>${body}<APP_LoTW_EOF>\n`;

beforeEach(() => {
  open();
  app.dbOpen = true;
  app.log = [];
  net.urls = [];
  qsl.log = [];
  Object.assign(qsl.cfg, { since: {}, lotwUser: 'PR8EP', lotwPassword: 'x', eqslUser: 'PR8EP', eqslPassword: 'x', eqslNick: '', qrzlogKey: 'A-B' });
});
afterEach(() => {
  net.h = () => '';
  net.inv = () => 'antigo.db';
});

describe('Conferir o log', () => {
  const dups = (l: Qso[]) => checkLog(l, { now: new Date('2026-12-17') }).filter((i) => i.kind === 'dup');
  const del = (l: Qso[]) => dups(l).filter((i) => !i.keep).map((i) => i.qso.id);
  const at = (id: number, min: string, x: Partial<Qso> = {}) => Q('K1ABC', { id, start: `2026-12-10T12:${min}:00Z`, ...x });
  const sat = (s: string) => ({ band: '2m', mode: 'FM', extra: s ? { PROP_MODE: 'SAT', SAT_NAME: s } : {} }) as Partial<Qso>;
  it('satélite, propagação ou submodo diferentes não são repetidos', () => {
    expect(dups([at(1, '00', sat('AO-91')), at(2, '04', sat('SO-50'))])).toEqual([]);
    expect(dups([at(1, '00', { mode: 'JT65', submode: 'JT65A' }), at(2, '04', { mode: 'JT65', submode: 'JT65B' })])).toEqual([]);
    expect(del([at(1, '00', sat('AO-91')), at(2, '04', sat('AO91'))])).toEqual([2]);
  });
  it('fica o confirmado; na dúvida, ficam os dois', () => {
    expect(del([at(1, '00'), at(2, '01', { lotwRcvd: 'Y' })])).toEqual([1]);
    expect(del([at(1, '00'), at(2, '01', { name: 'Ed', qth: 'X' })])).toEqual([1]);
    expect(del([at(1, '00'), at(2, '01')])).toEqual([2]);
    // cada um com uma confirmação: apagar qualquer um perderia a dele
    expect(del([at(1, '00', { lotwRcvd: 'Y' }), at(2, '01', { eqslRcvd: 'Y' })])).toEqual([]);
    // um diz o satélite e o outro não: no mesmo minuto é o mesmo; em outro, não se sabe
    expect(del([at(1, '00', sat('')), at(2, '00', sat('AO-91'))])).toEqual([1]);
    expect(del([at(1, '00', sat('')), at(2, '04', sat('AO-91'))])).toEqual([]);
  });
});

describe('CSV', () => {
  const one = (h: string, v: string) => recordToQso(parseCsv(`CALL;QSO_DATE;TIME_ON;${h}\nK1ABC;20261210;1200;${v}`).records[0])!;
  const f = (h: string, v: string) => { const q = one(`${h};MODE`, `${v};FM`); return [q.freq, q.band]; };
  it('a unidade do nome da coluna ou do valor manda', () => {
    expect(f('FREQ_MHZ', '10136.27')).toEqual([10136.27, '3cm']);
    expect(f('FREQ_MHZ', '145000')).toEqual([145000, '2mm']);
    expect(f('MHz', '14,074')).toEqual([14.074, '20m']);
    expect(f('MHz', '14074')).toEqual([14.074, '20m']); // não há banda em 14074 MHz
    expect(f('FREQ_KHZ', '10136.27')).toEqual([10.13627, '30m']);
    expect(f('FREQ', '10136.27 MHz')).toEqual([10136.27, '3cm']);
    expect(f('FREQ', '10136 kHz')).toEqual([10.136, '30m']);
    expect(f('FREQ', '14.074,5')).toEqual([14.0745, '20m']);
    expect(f('FREQ', '10136.0')).toEqual([10.136, '30m']);
  });
  it('recepção e potência com vírgula', () => {
    const q = one('BAND;MODE;FREQ_RX;TX_PWR', '2m;FM;145,950;0,5');
    expect([q.extra.FREQ_RX, q.extra.BAND_RX, q.txPwr]).toEqual(['145.95', '2m', 0.5]);
    expect(one('BAND;MODE;FREQ_RX;BAND_RX', '3cm;FM;10136.27;3cm').extra.FREQ_RX).toBe('10136.27');
    expect(['100 W', '1,500', '2,5'].map((p) => one('BAND;MODE;TX_PWR', `2m;FM;${p}`).txPwr)).toEqual([100, 1500, 2.5]);
  });
  it('ADIF com vírgula decimal', () => {
    const q = recordToQso(parseAdif(rec + '<FREQ:6>14,074<FREQ_RX:7>145,950<EOR>').records[0])!;
    expect([q.freq, q.extra.FREQ_RX]).toEqual([14.074, '145.95']);
  });
});

describe('satélite', () => {
  it('só com o nome do satélite já não conta no DXCC comum, e sai no ADIF com PROP_MODE', () => {
    const q = recordToQso(parseAdif(rec + '<DXCC:3>291<SAT_NAME:5>AO-91<LOTW_QSL_RCVD:1>Y<EOR>').records[0])!;
    expect([isSat(q), totals([q]).dxccWorked, q.extra.PROP_MODE]).toEqual([true, 0, 'SAT']);
    const old = Q('K1ABC', { dxcc: 291, extra: { SAT_NAME: 'AO-91' } });
    expect([isSat(old), totals([old]).dxccConfirmed]).toEqual([true, 0]);
    expect(writeAdif([old])).toContain('<PROP_MODE:3>SAT');
    expect(isSat(Q('K1ABC', { extra: { SAT_NAME: 'AO-91', PROP_MODE: 'TR' } }))).toBe(false);
  });
  const inc = Q('K1ABC', { stationCall: 'PR8EP', extra: { PROP_MODE: 'SAT', SAT_NAME: 'AO-91', SAT_MODE: 'UV', FREQ_RX: '435.25', BAND_RX: '70cm' } });
  it('completa o QSO da estação certa, com a recepção; empate não mexe em nenhum', () => {
    const p = importPlan([Q('K1ABC', { id: 1 }), Q('K1ABC', { id: 2, stationCall: 'PR8EP' })], [inc]);
    expect(p.sat.map((q) => [q.id, q.extra])).toEqual([[2, inc.extra]]);
    expect(importPlan([Q('K1ABC', { id: 1 }), Q('K1ABC', { id: 2 })], [inc])).toMatchObject({ fresh: [], sat: [], dups: 0, ambiguous: [inc] });
    expect(importPlan([Q('K1ABC', { id: 1, extra: { BAND_RX: '2m' } })], [inc]).sat[0].extra).toMatchObject({ BAND_RX: '2m', SAT_NAME: 'AO-91' });
    expect(importPlan([Q('K1ABC', { id: 1, extra: { BAND_RX: '2m' } })], [inc]).sat[0].extra.FREQ_RX).toBeUndefined();
  });
});

describe('respostas cortadas', () => {
  it('LoTW: <EOR> em comentário ou solto não é registro', async () => {
    for (const b of [rec + '<COMMENT:5><EOR><EOR>', rec + '<EOR><EOR>', rec + '<EOR>' + rec]) {
      expect(readReply(lotw(2, b), 'lotw')).toMatchObject({ want: 2, good: 1, whole: false });
      net.h = () => lotw(2, b);
      await qsl.downloadLotw();
      expect([qsl.since('lotw'), qsl.log[0].kind]).toEqual(['', 'erro']);
    }
    net.h = () => lotw(2, rec + '<EOR>' + rec + '<EOR>');
    await qsl.downloadLotw();
    expect(qsl.since('lotw')).toBe(today());
  });
  it('QRZ: registro sem fim não confirma, e a data não anda; nem com menos QSOs do que ele diz', async () => {
    const r = rec + '<APP_QRZLOG_STATUS:1>C<APP_QRZLOG_LOGID:1>9';
    const z = readReply(r, 'qrz');
    expect([z.total, z.cut, z.confs.length]).toEqual([0, true, 0]);
    const ask = async (count: number, adif: string) => {
      qsl.cfg.since = {};
      net.h = () => `RESULT=OK&COUNT=${count}&ADIF=${adif}`;
      await qsl.downloadQrz();
      return qsl.since('qrz');
    };
    expect(await ask(1, r)).toBe('');
    expect(await ask(2, r + '<EOR>')).toBe('');
    expect(await ask(1, r + '<EOR>')).toBe(today());
  });
});

describe('confirmação de outro lugar', () => {
  const c = (call: string, DXCC = '') => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'SSB', fields: (DXCC ? { DXCC } : {}) as Record<string, string> });
  const ok = (mine: string, conf: string, d = '') => !!matchConfirmation([Q(mine, { dxcc: 291 })], c(conf, d));
  it('EA8/K1ABC não confirma K1ABC; /P, /QRP e /4 confirmam', () => {
    expect([ok('K1ABC', 'EA8/K1ABC', '29'), ok('K1ABC', 'EA8/K1ABC'), ok('K1ABC', 'K1ABC/MM'), ok('K1ABC', 'K1ABC/KH6')]).toEqual([false, false, false, false]);
    expect([ok('K1ABC', 'K1ABC/P', '291'), ok('K1ABC/QRP', 'K1ABC'), ok('K1ABC', 'K1ABC/4')]).toEqual([true, true, true]);
  });
  it('pela base de países: prefixo do mesmo país serve', () => {
    const ent = (s: string) => ({ 'PY8/PR8EP': 108, PR8EP: 108, 'EA8/PR8EP': 29 })[s];
    const run = (conf: string) => applyConfirmations([Q('PR8EP', { id: 1 })], [c(conf)], 'eqsl', ent).changed.length;
    expect([run('PY8/PR8EP'), run('EA8/PR8EP')]).toEqual([1, 0]);
  });
});

it('status em minúscula vale igual na fila e no diploma', () => {
  const q = recordToQso(parseAdif(rec + '<LOTW_QSL_RCVD:1>y<EQSL_QSL_SENT:1>y<QRZCOM_QSO_UPLOAD_STATUS:1>y<EOR>').records[0])!;
  expect([lotwPending(q), isConfirmed(q), q.eqslSent, q.extra.QRZCOM_QSO_UPLOAD_STATUS]).toEqual([false, true, 'Y', 'Y']);
  const [b] = readRows([{ id: 1, data: JSON.stringify(Q('K1ABC', { lotwRcvd: 'y', qslRcvd: 'V' })) }], []);
  expect([b.lotwRcvd, b.qslRcvd]).toEqual(['Y', 'Y']);
});

describe('Wavelog', () => {
  it('maiúsculas no caminho são outro destino; no servidor, não', () => {
    const t = (u: string) => weblogTarget(u, '1');
    expect(t('https://example.test/Radio')).not.toBe(t('https://example.test/radio'));
    expect(t('https://Example.TEST/radio')).toBe(t('https://example.test/radio'));
    // a marca antiga continua valendo para o endereço que já estava configurado
    const [url, q] = ['https://example.test/Radio', Q('K1ABC', { extra: { APP_ZULULOG_WAVELOG: weblogOldTarget('https://example.test/Radio', '1') } })];
    Object.assign(qsl.cfg, { wavelogUrl: url, wavelogStation: '1', wavelogOld: { target: t(url), mark: weblogOldTarget(url, '1') } });
    expect(qsl.weblogSent(q)).toBe(true);
    qsl.cfg.wavelogUrl = 'https://example.test/RADIO';
    expect(qsl.weblogSent(q)).toBe(false);
  });
  it('erro do servidor não é "já estava lá"; a recusa por duplicado é', () => {
    expect(weblogReply(500, '{"status":"error","reason":"already processing the request"}')).toMatchObject({ res: 'erro' });
    expect(weblogReply(500, '{"reason":"Duplicate key"}').fatal).toBeUndefined();
    expect(weblogReply(400, '{"status":"abort","messages":["Duplicate for K1ABC"]}').res).toBe('dup');
  });
});

it('gráfico: nome igual ao rótulo de outro país não some com a barra', () => {
  const l = [Q('A1A', { dxcc: 412, country: 'Congo' }), Q('A2A', { dxcc: 414, country: 'Congo' }), Q('A3A', { dxcc: 108, country: 'Congo (DXCC 412)' })];
  expect([summary(l).countries, byCountry(l, 9, 'O').length]).toEqual([3, 3]);
});

describe('o log ganhou QSOs: a próxima busca é completa', () => {
  const done = async () => {
    net.h = () => lotw(0, '');
    await qsl.downloadLotw();
    expect(qsl.since('lotw')).toBe(today());
  };
  it('backup de volta; se a volta falha, nada muda', async () => {
    await done();
    qsl.cfg.since['lotw|PR8EP|D:/outro.db'] = '2026-12-01';
    net.inv = () => Promise.reject(new Error('estragado'));
    await app.restoreBackup('x.db');
    expect(qsl.since('lotw')).toBe(today());
    net.inv = () => 'antigo.db';
    await app.restoreBackup('x.db');
    expect(qsl.since('lotw')).toBe('');
    expect(JSON.parse(localStorage.getItem('zululog.qsl')!).since).toEqual({ 'lotw|PR8EP|D:/outro.db': '2026-12-01' });
  });
  it('QSO antigo da lixeira; o de hoje não precisa', async () => {
    await done();
    app.onLogBehind(today());
    expect(qsl.since('lotw')).toBe(today());
    await app.restoreQso(5);
    expect(qsl.since('lotw')).toBe('2014-12-31'); // desde a véspera dele
  });
  it('importação no meio de uma busca: a data não anda', async () => {
    net.h = () => (app.onLogBehind('2015-01-01'), lotw(0, ''));
    await qsl.downloadLotw();
    expect(qsl.since('lotw')).toBe('');
  });
});

describe('perfil trocado no meio', () => {
  const st = (call: string, grid: string) => ({ ...emptyStation, call, grid, city: 'cidade-' + call }) as Station;
  const adif = (own = '') => `<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:6>120010<BAND:3>20m<MODE:3>FT8${own ? `<STATION_CALLSIGN:${own.length}>${own}` : ''}<EOR>`;
  const got = () => app.log.map((q) => [q.stationCall, q.myGrid, q.extra.MY_CITY]);
  it('o QSO do WSJT-X fica com a estação de quando chegou', async () => {
    app.station = st('PR8EP', 'GI75');
    const active = vi.spyOn(lookup, 'active', 'get').mockReturnValue(true);
    lookup.cfg.fill = true;
    const ask = vi.spyOn(lookup, 'lookup').mockImplementation(async () => ((app.station = st('PY2XYZ', 'GG66')), undefined));
    await inner.logFromWsjtx(adif(), null);
    expect(got()).toEqual([['PR8EP', 'GI75', 'cidade-PR8EP']]);
    // na fila, também
    app.log = [];
    app.station = st('PR8EP', 'GI75');
    inner.queueWsjtx(adif(), null);
    app.station = st('PY2XYZ', 'GG66');
    await inner.wsjtxChain;
    expect(got()).toEqual([['PR8EP', 'GI75', 'cidade-PR8EP']]);
    active.mockRestore();
    ask.mockRestore();
  });
  it('QSO que diz outro indicativo leva o perfil dele, ou nada', async () => {
    app.station = st('PR8EP', 'GI75');
    await inner.logFromWsjtx(adif('PY2XYZ'), null);
    expect(got()).toEqual([['PY2XYZ', undefined, undefined]]);
    app.log = [];
    const before = app.profiles;
    app.profiles = { ...before, list: [...before.list, { id: 'z', name: 'SP', station: st('PY2XYZ', 'GG66'), lotwLocation: '' }] };
    await inner.logFromWsjtx(adif('PY2XYZ'), null);
    expect(got()).toEqual([['PY2XYZ', 'GG66', 'cidade-PY2XYZ']]);
    app.log = [];
    await inner.logFromWsjtx(adif('PR8EP/P'), null);
    expect(got()).toEqual([['PR8EP/P', undefined, undefined]]); // portátil: em outro lugar
    app.profiles = before;
  });
  it('impressão e relatório de outro indicativo não levam o QTH do perfil ativo', () => {
    const [me, other] = [st('PR8EP', 'GI75'), st('PY2XYZ', 'GG66')];
    expect([stationFor(me, '', []).grid, stationFor(me, 'PY2XYZ', []).grid, stationFor(me, 'PY2XYZ', [me, other]).grid]).toEqual(['GI75', '', 'GG66']);
  });
});
