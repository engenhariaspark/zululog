/** 0.31.20: os achados da auditoria da 0.31.19. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cty from '../data/cty.csv?raw';
import type { Qso, Station } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const net = vi.hoisted(() => ({ h: (_u: string): string => '' , asked: 0 }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async (u: string) => (net.asked++, new Response(net.h(u))) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => undefined }));
vi.mock('./store', async (o) => ({ ...(await o<object>()), isTauri: () => true }));

import { importPlan } from './adif';
import { app } from './app.svelte';
import { CtyDb } from './dxcc';
import { parseLazy } from './lazylog';
import { byCountry, summary } from './logstats';
import { net as round } from './netctl.svelte';
import { clublogPending, clublogSent } from './online';
import { qsl } from './qslsync.svelte';
import { emptyStation } from './settings';
import { readRows } from './store';
import { buildWebPage, webOptions } from './webpage';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:10Z', band: '20m', mode: 'SSB', extra: {}, ...x });
const inner = app as unknown as { store: unknown };
const today = () => new Date().toISOString().slice(0, 10);

beforeEach(() => {
  let n = 100;
  inner.store = { add: async (q: Qso) => ({ ...q, id: ++n }), update: async () => undefined, updateMany: async () => undefined };
  app.dbOpen = true;
  app.log = [];
  app.station.call = 'PR8EP';
  net.asked = 0;
  qsl.log = [];
  qsl.cfg.since = {};
  Object.assign(qsl.cfg, { lotwUser: 'PR8EP', lotwPassword: 'x', eqslUser: 'PR8EP', eqslPassword: 'x', eqslNick: '', qrzlogKey: 'A-B' });
});
afterEach(() => {
  net.h = () => '';
});

it('linha do banco sem campos, ou com o tipo errado, não derruba os serviços', () => {
  const row = (id: number, x: object) => ({ id, data: JSON.stringify({ call: 'K1ABC', start: '2026-12-10T12:00:00Z', ...x }) });
  const skipped: number[] = [];
  const qs = readRows([row(1, {}), row(2, { band: '20m', mode: 'CW', extra: null, freq: '14.02', rstSent: 599, name: {}, txPwr: 'x' }), row(3, { extra: { SRX: 7, A: null, B: 'ok' } }), row(4, { extra: ['x'] })], skipped);
  expect(skipped).toEqual([]);
  expect(qs.map(clublogSent)).toEqual([false, false, false, false]);
  expect(qs.every(clublogPending)).toBe(true);
  expect(qs[0]).toMatchObject({ id: 1, band: '', mode: '', extra: {} });
  expect(qs[1]).toMatchObject({ freq: 14.02, rstSent: '599', extra: {} });
  expect([qs[1].name, qs[1].txPwr]).toEqual([undefined, undefined]);
  expect(qs[2].extra).toEqual({ SRX: '7', B: 'ok' });
  expect(qs[3].extra).toEqual({});
});

describe('3 cm não vira 30 m', () => {
  const run = async (call = 'K1ABC') => {
    round.add(call);
    await round.logAll();
    return app.log.map((q) => [q.freq, q.band]).at(-1);
  };
  beforeEach(() => {
    round.clear();
    Object.assign(round.info, { freq: '', band: undefined });
    Object.assign(app.draft, { freq: '10136.27', band: '3cm' });
  });
  it('rodada, também com a frequência que ficou da anterior', async () => {
    expect(await run()).toEqual([10136.27, '3cm']);
    round.persist();
    expect(round.info.freq).toBe('10136.27');
    round.clear();
    Object.assign(app.draft, { freq: '14.2', band: '20m' });
    round.persist();
    expect(await run()).toEqual([10136.27, '3cm']);
  });
  it('rodada: digitar outra frequência troca a banda', async () => {
    round.start();
    round.info.freq = '7090';
    round.persist();
    expect(round.info.freq).toBe('7.09');
    expect(await run()).toEqual([7.09, '40m']);
    Object.assign(app.draft, { freq: '', band: '20m' });
    round.info.freq = '10136';
    round.persist();
    expect(await run('W1AW')).toEqual([10.136, '30m']);
  });
  it('LazyLog', () => {
    const go = (text: string, band = '20m') => parseLazy(text, { date: '2026-12-10', band, mode: 'CW' }).qsos.map((q) => [q.freq, q.band])[0];
    expect(go('3cm\n10136.27 1200 k1abc')).toEqual([10136.27, '3cm']);
    expect(go('10136.27 1200 k1abc', '3cm')).toEqual([10136.27, '3cm']);
    expect(go('10136.0 1200 k1abc')).toEqual([10.136, '30m']);
    expect(go('2mm\n145000.0 1200 k1abc')).toEqual([145000, '2mm']);
    expect(go('10368.1 1200 k1abc')).toEqual([10368.1, '3cm']);
  });
});

describe('data da última busca', () => {
  const rec = '<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:3>SSB<QSL_RCVD:1>Y<EOR>\n';
  const lotw = (n: number, recs: string) => `x<APP_LoTW_NUMREC:${String(n).length}>${n}\n<EOH>\n${recs}<APP_LoTW_EOF>\n`;
  it('sem o log aberto, nenhuma busca baixa nada nem anda', async () => {
    inner.store = undefined;
    app.dbOpen = false;
    net.h = () => lotw(1, rec);
    await qsl.downloadLotw();
    await qsl.downloadEqsl();
    await qsl.downloadQrz();
    expect([net.asked, Object.keys(qsl.cfg.since).length, qsl.busy]).toEqual([0, 0, '']);
    expect(qsl.log.map((l) => l.kind)).toEqual(['erro', 'erro', 'erro']);
    // mesmo que o programa ainda não saiba que não abriu
    app.dbOpen = true;
    await qsl.downloadLotw();
    expect([qsl.since('lotw'), qsl.log[0].kind]).toEqual(['', 'erro']);
  });
  it('LoTW com menos registros do que ele diz: vale o que chegou, a data não anda', async () => {
    app.log = [Q('K1ABC', { id: 1, start: '2026-12-10T12:00:00Z' })];
    net.h = () => lotw(2, rec);
    await qsl.downloadLotw();
    expect([qsl.since('lotw'), qsl.log[0].kind, app.log[0].lotwRcvd]).toEqual(['', 'erro', 'Y']);
    net.h = () => lotw(1, rec);
    await qsl.downloadLotw();
    expect([qsl.since('lotw'), qsl.log[0].kind]).toEqual([today(), 'ok']);
  });
  it('QRZ: duas chaves com o mesmo final não dividem a data', () => {
    const k = qsl as unknown as { setSince(k: string, d: string): void; sinceKey(s: string): string };
    qsl.cfg.qrzlogKey = '1111-ABCDEF';
    k.setSince(k.sinceKey('qrz'), '2026-12-01');
    expect(qsl.since('qrz')).toBe('2026-12-01');
    expect(k.sinceKey('qrz')).not.toContain('ABCDEF');
    qsl.cfg.qrzlogKey = '2222-ABCDEF';
    expect(qsl.since('qrz')).toBe('');
  });
});

it('página de outra estação: o QTH é o do perfil dela, ou nenhum', () => {
  const me: Station = { ...emptyStation, call: 'PR8EP', name: 'Ed', qth: 'Bacabal', grid: 'GI75su' };
  const other: Station = { ...emptyStation, call: 'py2xyz', name: 'Ed', qth: 'Campinas', grid: 'GG67' };
  const head = (station: string, list: Station[] = []) => /<header>.*<\/header>/.exec(buildWebPage([Q('K1ABC', { stationCall: 'PY2XYZ' })], me, { ...webOptions(null, 'pt'), station }, new Date(), [], list))![0];
  expect(head('PY2XYZ')).toBe('<header><h1>PY2XYZ</h1><p></p></header>');
  expect(head('PY2XYZ', [me, other])).toContain('Ed · Campinas · GG67');
  expect(head('PY2XYZ', [other, { ...other, qth: 'Santos', grid: 'GG66' }])).toContain('<p>Ed</p>');
  expect(head('')).toContain('Bacabal · GI75su');
});

it('importar: o repetido que informa o satélite completa o QSO do log', () => {
  const fm = (x: Partial<Qso> = {}) => Q('K1ABC', { band: '2m', mode: 'FM', ...x });
  const sat = fm({ extra: { PROP_MODE: 'SAT', SAT_NAME: 'AO-91' } });
  const p = importPlan([fm({ id: 7, extra: { NOTES: 'oi' } })], [sat, sat]);
  expect([p.fresh.length, p.dups, p.sat]).toEqual([0, 2, [fm({ id: 7, extra: { NOTES: 'oi', PROP_MODE: 'SAT', SAT_NAME: 'AO-91' } })]]);
  // o que já tem não muda; repetido comum também não
  expect(importPlan([{ ...sat, id: 7 }], [sat, fm()])).toMatchObject({ fresh: [], sat: [], dups: 2 });
  // repetido dentro do próprio arquivo
  const f = importPlan([], [fm(), sat]);
  expect([f.fresh.map((q) => q.extra.SAT_NAME), f.sat.length, f.dups]).toEqual([['AO-91'], 0, 1]);
  // só "DATA", ganha o modo e o satélite, uma vez só
  const d = importPlan([fm({ id: 7, mode: 'DATA' })], [fm({ mode: 'FT4', extra: sat.extra }), fm({ mode: 'FT4', extra: sat.extra })]);
  expect([d.named.map((q) => [q.id, q.mode, q.extra.SAT_NAME]), d.sat.length]).toEqual([[[7, 'FT4', 'AO-91']], 0]);
});

it('gráfico: os dois Congos são duas barras', () => {
  const log = [Q('TN1A', { dxcc: 412, country: 'Congo' }), Q('TN2A', { dxcc: 412, country: 'Congo' }), Q('9Q1A', { dxcc: 414, country: 'Congo' }), Q('PY2A', { dxcc: 108, country: 'Brazil' })];
  expect(byCountry(log, 9, 'Outros').map((b) => [b.label, b.value])).toEqual([['Congo (DXCC 412)', 2], ['Brazil', 1], ['Congo (DXCC 414)', 1]]);
  expect(summary(log).countries).toBe(3);
});

it('KG4 com sufixo desconhecido segue a regra das duas letras', () => {
  const db = CtyDb.parse(cty);
  expect(['KG4ABC/QQQQ', 'KG4AA/QQQQ', 'KG4ABC'].map((c) => db.lookup(c)?.dxcc)).toEqual([291, 105, 291]);
});
