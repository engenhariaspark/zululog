/** 0.31.22: os 14 achados da auditoria da 0.31.21 e as variações de cada um. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso, Station } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const net = vi.hoisted(() => ({ h: (_u: string): string => '', file: { name: '', text: '' } }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async (u: string) => new Response(net.h(u)) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => '' }));
vi.mock('./store', async (o) => ({ ...(await o<object>()), isTauri: () => true }));
vi.mock('./fileio', async (o) => ({ ...(await o<object>()), pickTextFile: async () => net.file }));

import cty from '../data/cty.csv?raw';
import { importPlan, parseAdif, recordToQso } from './adif';
import { app } from './app.svelte';
import { CtyDb } from './dxcc';
import { entityKeys } from './entity';
import { parseCsv } from './importers';
import { checkLog, stillDups } from './logcheck';
import { byCountry, summary } from './logstats';
import { parseNumber, parsePower } from './numbers';
import { qrzlogConfirmedAdif, weblogReply } from './online';
import { applyConfirmations, lotwCount, matchConfirmation, type Confirmation } from './qsl';
import { qsl } from './qslsync.svelte';
import { sameContact } from './qsodiff';
import { satKey } from './satname';
import { emptyStation } from './settings';
import { totals } from './worked';

const db = CtyDb.parse(cty);
const ent = (c: string) => db.lookup(c)?.dxcc;
const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...x });
const sat = (s: string, prop = 'SAT') => ({ extra: { PROP_MODE: prop, ...(s ? { SAT_NAME: s } : {}) } });
const inner = app as any;
const today = () => new Date().toISOString().slice(0, 10);
let n = 100;
beforeEach(() => {
  inner.store = {
    add: async (q: Qso) => ({ ...q, id: ++n }), update: async () => undefined, updateMany: async () => undefined, removeMany: async () => undefined,
    addMany: async (l: Qso[]) => [...app.log, ...l.map((q) => ({ ...q, id: ++n }))], all: async () => app.log,
  };
  app.dbOpen = true;
  app.cty = db;
  app.log = [];
  Object.assign(qsl.cfg, { since: {}, lotwUser: 'PR8EP', lotwPassword: 'x', eqslUser: 'PR8EP', eqslPassword: 'x', qrzlogKey: 'A-B' });
});
afterEach(() => void (net.h = () => ''));

describe('01 e 14: repetidos', () => {
  const at = (id: number, m: string, x: Partial<Qso> = {}) => Q('K1ABC', { id, start: `2026-12-10T12:${m}:00Z`, ...x });
  const del = (l: Qso[]) => checkLog(l, { now: new Date('2026-12-17') }).filter((i) => i.kind === 'dup' && !i.keep).map((i) => i.qso.id);
  const S = (stationCall: string) => ({ stationCall });
  it('campo vazio não é ponte entre dois contatos diferentes, em qualquer ordem', () => {
    for (const [none, a, b] of [[{}, S('PR8EP'), S('PY2XYZ')], [{}, sat('AO-91'), sat('SO-50')], [{ mode: 'JT65' }, { mode: 'JT65', submode: 'JT65A' }, { mode: 'JT65', submode: 'JT65B' }], [{}, sat('', 'TR'), sat('', 'EME')]] as Partial<Qso>[][])
      for (const o of [[none, a, b], [a, none, b], [a, b, none]]) for (const m of [['00', '01', '02'], ['00', '00', '00']]) expect(del(o.map((x, i) => at(i + 1, m[i], x)))).toEqual([]);
  });
  it('cópia de verdade continua saindo, mesmo com outro contato por perto', () => {
    expect(del([at(1, '00', S('PR8EP')), at(2, '01', S('PY2XYZ')), at(3, '02', S('PY2XYZ')), at(4, '03', S('PR8EP'))])).toEqual([3, 4]);
    expect(del([at(1, '00'), at(2, '01'), at(3, '02')])).toEqual([2, 3]);
    expect(del([at(1, '00'), at(2, '01', S('PR8EP'))])).toEqual([1]);
    // o conflito fora da janela de tempo não segura ninguém
    expect(del([at(1, '00'), at(2, '01', S('PR8EP')), at(3, '30', S('PY2XYZ'))])).toEqual([1]);
  });
  it('sorteio de muitos: nunca apaga o que não combina com algum que fica', () => {
    let seed = 7;
    const r = (k: number) => (seed = (seed * 48271) % 2147483647) % k;
    for (let t = 0; t < 400; t++) {
      const l = Array.from({ length: 3 + r(5) }, (_, i) => at(i + 1, String(r(15)).padStart(2, '0'), { ...S(['', 'PR8EP', 'PY2XYZ'][r(3)]), ...([{}, sat('AO-91'), sat('SO-50')][r(3)] as object) }));
      const gone = new Set(del(l));
      for (const q of l.filter((x) => gone.has(x.id)))
        expect(l.some((k) => !gone.has(k.id) && (!q.stationCall || !k.stationCall || q.stationCall === k.stationCall) && (!q.extra.SAT_NAME || !k.extra.SAT_NAME || q.extra.SAT_NAME === k.extra.SAT_NAME))).toBe(true);
    }
  });
  it('confirmado ou alterado com a pergunta aberta não é apagado', async () => {
    const [a, b, c] = [at(1, '00'), at(2, '01'), at(3, '02')];
    app.log = [a, { ...b, lotwRcvd: 'Y' }, c];
    expect([...stillDups(app.log, [b, c], 600_000)]).toEqual([3]);
    await app.deleteMany([b, c], (log) => stillDups(log, [b, c], 600_000));
    expect(app.log.map((q) => q.id)).toEqual([1, 2]);
    app.log = [a, { ...b, stationCall: 'PY2XYZ' }];
    await app.deleteMany([b], (log) => stillDups(log, [b], 600_000));
    expect(app.log).toHaveLength(2);
    // escolhido um a um no Gerenciador: vale a ordem do operador
    await app.deleteMany([b]);
    expect(app.log).toHaveLength(1);
  });
});

describe('02 e 10: importação', () => {
  const at = (s: string, x: Partial<Qso>) => Q('K1ABC', { start: `2026-12-10T12:00:${s}Z`, ...x });
  const fresh = (a: Qso, b: Qso) => importPlan([a], [b]).fresh.length;
  it('propagação ou satélite diferentes são dois; outro nome do mesmo satélite, um', () => {
    expect([fresh(at('10', sat('', 'TR')), at('45', sat('', 'EME'))), fresh(at('10', sat('AO-91')), at('10', sat('SO-50'))), fresh(at('10', sat('AO-91')), at('10', sat('', 'TR')))]).toEqual([1, 1, 1]);
    expect([fresh(at('10', sat('AO-91')), at('45', sat('RADFXSAT'))), fresh(at('10', sat('ISS')), at('00', sat('ARISS'))), fresh(at('10', sat('', 'TR')), at('45', {}))]).toEqual([0, 0, 0]);
    expect([satKey('ao 91'), satKey('Fox-1B'), satKey("Es'hail-2"), satKey('NOVO-1'), satKey(undefined)]).toEqual(['AO91', 'AO91', 'QO100', 'NOVO1', '']);
    expect(sameContact(Q('A', sat('ISS')), Q('A', sat('ARISS')))).toBe(true);
    // o LoTW chama a Estação Espacial de ARISS
    const c: Confirmation = { call: 'K1ABC', start: '2026-12-10T12:00:00Z', band: '20m', mode: 'SSB', fields: {}, sat: satKey('ARISS') };
    expect(matchConfirmation([Q('K1ABC', { id: 1, ...sat('ISS') })], c)).toMatchObject({ id: 1 });
  });
  it('empate: não mexe em nenhum, e avisa quais', async () => {
    const two = [Q('K1ABC', { id: 1 }), Q('K1ABC', { id: 2 })];
    const inc = Q('K1ABC', { stationCall: 'PR8EP', ...sat('AO-91') });
    expect(importPlan(two, [inc])).toMatchObject({ fresh: [], sat: [], dups: 1, ambiguous: [inc] });
    expect(importPlan(two, [Q('K1ABC')]).ambiguous).toEqual([]);
    app.log = two;
    net.file = { name: 'x.adi', text: '<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:3>SSB<SAT_NAME:5>AO-91<EOR>' };
    const say = vi.spyOn(app, 'notify');
    await app.importAdif();
    expect(say.mock.calls[0][0]).toContain('K1ABC 2026-12-10 12:00 AO-91');
    expect(app.log).toEqual(two);
    say.mockRestore();
  });
});

const rec = '<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:3>SSB<QSL_RCVD:1>Y';
const lotw = (k: number, body: string, end = '<APP_LoTW_EOF>\n') => `x<APP_LoTW_NUMREC:1>${k}<EOH>${body}${end}`;
describe('03 e 04: respostas cortadas', () => {
  it('pedaço de marca no fim é corte; texto com "<" dentro de um campo não é', () => {
    for (const t of ['<', '<CAL', '<CALL:', '<CALL:5', '<APP_LoTW_EO', '<CAL\n']) expect([t, parseAdif(rec + '<EOR>' + t, true).cut]).toEqual([t, true]);
    for (const t of ['', '\n \n', '<APP_LoTW_EOF>\n']) expect(parseAdif(rec + '<COMMENT:5>a <b<EOR>' + t, true).cut).toBe(false);
    expect(qrzlogConfirmedAdif(rec + '<EOR><CAL').cut).toBe(true);
    // num arquivo do operador, o que chegou inteiro entra
    expect(parseAdif(rec + '<EOR><CAL').records).toHaveLength(1);
  });
  it('LoTW: sem banda ou modo não conta, e a data não anda', async () => {
    const no = rec.replace('<BAND:3>20M<MODE:3>SSB', '');
    expect([lotwCount(lotw(1, no + '<EOR>')), lotwCount(lotw(1, no + '<MODE:3>SSB<EOR>')), lotwCount(lotw(1, no + '<FREQ:6>14.200<MODE:3>SSB<EOR>'))]).toEqual([{ want: 1, got: 0 }, { want: 1, got: 0 }, { want: 1, got: 1 }]);
    const go = async (t: string) => ((qsl.cfg.since = {}), (net.h = () => t), await qsl.downloadLotw(), qsl.since('lotw'));
    expect(await go(lotw(1, no + '<EOR>'))).toBe('');
    expect(await go(lotw(1, rec + '<COMMENT:14><APP_LoTW_EOF><EOR>', ''))).toBe('');
    expect(await go(lotw(1, rec + '<EOR>'))).toBe(today());
  });
});

describe('05: país diferente', () => {
  const c = (call: string, DXCC: string): Confirmation => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'SSB', fields: { DXCC, STATE: 'AK' } });
  const us = Q('K1ABC', { id: 1, dxcc: 291, country: 'United States', cqz: 5, extra: { STATE: 'CT' } });
  it('não confirma a entidade do log, e mostra qual QSO é', () => {
    for (const [call, e] of [['K1ABC', ent], ['K1ABC/P', () => 291], ['K1ABC', undefined]] as const) {
      const r = applyConfirmations([us], [c(call, '6')], 'lotw', e);
      expect([r.changed, r.missing[0].otherDxcc]).toEqual([[], { id: 1, dxcc: 291, country: 'United States' }]);
    }
    expect(applyConfirmations([us], [c('K1ABC', '291')], 'lotw', ent).changed[0]).toMatchObject({ lotwRcvd: 'Y', dxcc: 291 });
    expect(applyConfirmations([us, { ...us, id: 2, dxcc: 6 }], [c('K1ABC', '6')], 'lotw', ent).changed.map((q) => q.id)).toEqual([2]);
  });
  it('o operador aceita: corrige o país e confirma, sem mexer na data da busca', async () => {
    app.log = [us];
    net.h = () => lotw(1, rec + '<DXCC:1>6<STATE:2>AK<EOR>');
    await qsl.downloadLotw();
    const [m] = qsl.report!.missing;
    expect([app.log[0].lotwRcvd, m.otherDxcc?.id]).toEqual([undefined, 1]);
    await qsl.acceptEntity(m);
    expect(app.log[0]).toMatchObject({ dxcc: 6, country: 'Alaska', lotwRcvd: 'Y', extra: { STATE: 'AK' } });
    expect([app.log[0].cqz, qsl.report!.missing, qsl.since('lotw')]).toEqual([undefined, [], today()]);
  });
});

it('06: só a frase sobre o QSO, no código certo, prova que ele já está lá', () => {
  const r = (s: number, reason: string) => weblogReply(s, JSON.stringify({ status: 'error', reason }));
  expect([r(404, 'endpoint already retired'), r(429, 'already rate limited'), r(410, 'duplicate')].map((x) => [x.res, x.fatal])).toEqual([['erro', true], ['erro', true], ['erro', true]]);
  for (const [s, t] of [[408, 'duplicate QSO'], [400, 'already processing the request'], [409, 'duplicate request'], [200, 'already queued'], [500, 'duplicate QSO']] as const) expect(r(s, t).res).toBe('erro');
  for (const [s, t] of [[400, 'duplicate QSO'], [200, 'Duplicate for PY2X'], [409, 'QSO already exists'], [422, 'already in the logbook']] as const) expect(r(s, t).res).toBe('dup');
});

describe('07 e 08: números do CSV', () => {
  const csv = (h: string, ...v: string[]) => parseCsv(`CALL;QSO_DATE;TIME_ON;MODE;${h}\n` + v.map((x) => `K1ABC;20261210;1200;SSB;${x}`).join('\n'));
  const one = (h: string, v: string) => recordToQso(csv(h, v).records[0])!;
  it('milhar, decimal e unidade', () => {
    expect(['1.500,5', '1,500.5', '14.074.000', '1,500,000', '0,5', '14.074', '1.2.3', 'abc', '-5', ''].map(parseNumber)).toEqual([1500.5, 1500.5, 14074000, 1500000, 0.5, 14.074, undefined, undefined, undefined, undefined]);
    expect(['1.500,5 W', '1,500.5 W', '1 kW', '1,5kW', '500 mW', '37 dBm', '-10 dBm', '100 watts', '1,500', '5'].map(parsePower)).toEqual([1500.5, 1500.5, 1000, 1500, 0.5, 5.01187234, 0.0001, 100, 1500, 5]);
    expect([one('BAND;TX_PWR', '20m;1.500,5 W').txPwr, one('BAND;TX_PWR', '20m;1 kW').txPwr, recordToQso(parseAdif(rec + '<TX_PWR:5>100 W<EOR>').records[0])!.txPwr]).toEqual([1500.5, 1000, 100]);
    const odd = one('BAND;TX_PWR', '20m;QRP');
    expect([odd.txPwr, odd.extra.APP_ZULULOG_TX_PWR]).toEqual([undefined, 'QRP']);
    expect([one('FREQ', '14,074.5').freq, one('FREQ', '14.074.500').freq]).toEqual([14.0745, 14.0745]);
  });
  it('recepção: a unidade, a banda e as outras linhas decidem; na dúvida, MHz com aviso', () => {
    const rx = (h: string, ...v: string[]) => { const r = csv(h, ...v); return [r.records.map((x) => [Number(x.FREQ_RX), x.BAND_RX]), r.unsureFreqs.length]; };
    expect(rx('BAND;FREQ_RX', '2m;10136.27')).toEqual([[[10136.27, '3cm']], 1]);
    expect(rx('BAND;FREQ_RX', '3cm;10136.27')).toEqual([[[10136.27, '3cm']], 0]);
    expect(rx('BAND;FREQ_RX', '30m;10136.27')).toEqual([[[10.13627, '30m']], 0]);
    expect(rx('BAND;FREQ_RX_MHZ', '30m;10136.27')).toEqual([[[10136.27, '3cm']], 0]);
    expect(rx('BAND;FREQ_RX_KHZ', '2m;10136.27')).toEqual([[[10.13627, '30m']], 0]);
    expect(rx('BAND;FREQ_RX', '20m;14200', '2m;10136')).toEqual([[[14.2, '20m'], [10.136, '30m']], 0]);
    expect(rx('BAND;FREQ_RX;BAND_RX', '2m;145.95;70cm')).toEqual([[[145.95, '70cm']], 1]);
  });
  it('transmissão sem banda: continua kHz, agora com aviso', () => {
    const f = (...v: string[]) => { const r = csv('FREQ', ...v); return [r.records.map((x) => Number(x.FREQ)), r.unsureFreqs.length]; };
    expect(f('10136')).toEqual([[10.136], 1]);
    expect(f('14074', '10136')).toEqual([[14.074, 10.136], 0]);
    expect(f('145.95', '10136.27')).toEqual([[145.95, 10136.27], 0]);
  });
});

it('09: nome de dois países sem número não vai para nenhum, em qualquer ordem', () => {
  const [a, b, c] = [Q('A1A', { dxcc: 412, country: 'Congo' }), Q('B1B', { dxcc: 414, country: 'Congo' }), Q('C1C', { country: 'Congo' })];
  for (const l of [[a, b, c], [b, a, c], [c, a, b], [a, b, a, c]]) {
    expect(entityKeys(l)(c)).toBe('');
    expect([totals(l).dxccWorked, summary(l).countries]).toEqual([2, 2]);
    expect(byCountry(l, 9, 'O').reduce((s, x) => s + x.value, 0)).toBe(l.length);
  }
  expect(entityKeys([a, c])(c)).toBe('412');
});

describe('11: a busca volta para alcançar o QSO que entrou ou mudou', () => {
  const key = () => (qsl as any).sinceKey('lotw') as string;
  const set = () => void (qsl.cfg.since = { [key()]: today() });
  const old = Q('K1ABC', { id: 1, start: '2015-05-05T10:00:00Z', dxcc: 291 });
  it('novo antigo, contato mudado e satélite importado voltam; comentário, marca e QSO de hoje não', async () => {
    const after = async (f: () => unknown) => { app.log = [old]; set(); await f(); return qsl.since('lotw'); };
    const eve = '2015-05-04';
    expect(await after(() => app.addQso(Q('K2A', { start: old.start })))).toBe(eve);
    expect(await after(() => app.addQsoIfNew(Q('K2A', { start: old.start })))).toBe(eve);
    expect(await after(() => app.addQso(Q('K2A', { start: new Date().toISOString() })))).toBe(today());
    expect(await after(() => app.updateQso({ ...old, mode: 'CW' }, old))).toBe(eve);
    expect(await after(() => app.updateQso({ ...old, dxcc: 6 }, old))).toBe(eve);
    expect(await after(() => app.updateQso({ ...old, comment: 'oi' }, old))).toBe(today());
    expect(await after(() => app.changeMany([old], (q) => ({ ...q, band: '40m' })))).toBe(eve);
    expect(await after(() => app.changeMany([old], (q) => ({ ...q, lotwSent: 'Y' })))).toBe(today());
    net.file = { name: 'x.adi', text: '<CALL:5>K1ABC<QSO_DATE:8>20150505<TIME_ON:4>1000<BAND:3>20M<MODE:3>SSB<SAT_NAME:5>AO-91<EOR>' };
    expect(await after(() => app.importAdif())).toBe(eve);
  });
  it('QSO antigo gravado durante a busca: a data não anda; o de agora não atrapalha', async () => {
    net.h = () => (void app.onLogBehind('2015-05-05'), lotw(0, ''));
    await qsl.downloadLotw();
    expect(qsl.since('lotw')).toBe('');
    net.h = () => (void app.onLogBehind(today()), lotw(0, ''));
    await qsl.downloadLotw();
    expect(qsl.since('lotw')).toBe(today());
  });
  it('a própria busca, que completa o país do QSO, não se desfaz', async () => {
    app.log = [{ ...old, start: '2026-12-10T12:00:00Z', dxcc: undefined }];
    net.h = () => lotw(1, rec + '<DXCC:3>291<EOR>');
    await qsl.downloadLotw();
    expect([app.log[0].dxcc, qsl.since('lotw')]).toEqual([291, today()]);
  });
});

describe('12 e 13: QSO de outro programa', () => {
  const st = (call: string, grid = 'GI75') => ({ ...emptyStation, call, grid, name: 'Ed', city: 'Bacabal', dxcc: '108', txPwr: 50 }) as Station;
  const msg = (sec: string, x: string) => `<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:6>1200${sec}<BAND:2>2m<MODE:2>FM${x}<EOR>`;
  const S = (s: string) => `<PROP_MODE:3>SAT<SAT_NAME:5>${s}`;
  const send = (a: string) => inner.logFromWsjtx(a, null);
  it('o complemento vai para o QSO certo, ou para nenhum', async () => {
    app.station = st('PR8EP');
    await send(msg('10', S('AO-91')));
    await send(msg('40', S('SO-50')));
    await send(msg('10', S('AO-91') + '<COMMENT:2>oi'));
    expect(app.log.map((q) => [q.extra.SAT_NAME, q.comment])).toEqual([['AO-91', 'oi'], ['SO-50', undefined]]);
    await send(msg('25', '<NAME:3>Bob')); // não diz o satélite e serve aos dois
    expect(app.log.map((q) => q.name)).toEqual([undefined, undefined]);
    await send(msg('40', '<NAME:3>Bob'));
    expect(app.log.map((q) => q.name)).toEqual([undefined, 'Bob']);
  });
  it('fora de casa não herda o lugar; /QRP herda, menos a potência', async () => {
    const own = async (call: string, x = '') => {
      app.log = [];
      app.station = st('PR8EP');
      await send(msg('10', `<STATION_CALLSIGN:${call.length}>${call}${x}`));
      const [q] = app.log;
      return [q.stationCall, q.myGrid, q.extra.MY_CITY, q.extra.MY_DXCC, q.extra.MY_NAME, q.txPwr];
    };
    for (const c of ['EA8/PR8EP', 'PR8EP/MM', 'PR8EP/P', 'PR8EP/7']) expect(await own(c)).toEqual([c, undefined, undefined, undefined, 'Ed', undefined]);
    expect(await own('PR8EP/QRP')).toEqual(['PR8EP/QRP', 'GI75', 'Bacabal', '108', 'Ed', undefined]);
    expect(await own('PR8EP')).toEqual(['PR8EP', 'GI75', 'Bacabal', '108', 'Ed', 50]);
    expect(await own('EA8/PR8EP', '<MY_GRIDSQUARE:4>IL18')).toEqual(['EA8/PR8EP', 'IL18', undefined, undefined, 'Ed', undefined]);
    const before = app.profiles;
    app.profiles = { ...before, list: [...before.list, { id: 'z', name: 'x', station: st('EA8/PR8EP', 'IL18'), lotwLocation: '' }] };
    expect((await own('EA8/PR8EP'))[1]).toBe('IL18');
    app.profiles = before;
  });
});
