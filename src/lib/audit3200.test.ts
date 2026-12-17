/** 0.32.0: uma regra só para "é o mesmo contato?" e uma só para "a resposta está inteira?", com os 19 achados da auditoria da 0.31.22. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Entity, Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const net = vi.hoisted(() => ({ h: (_u: string, _n: number): string => '', n: 0, file: { name: 'x.adi', text: '' }, raw: null as any, tauri: true }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async (u: string) => new Response(net.h(u, net.n++)) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async () => '' }));
vi.mock('./fileio', async (o) => ({ ...(await o<object>()), pickTextFile: async () => net.file }));
vi.mock('@tauri-apps/plugin-sql', () => ({
  default: {
    load: async () => {
      const mod = 'node:sqlite';
      const { DatabaseSync } = (await import(/* @vite-ignore */ mod)) as any;
      const d = new DatabaseSync(':memory:');
      const bind = (sql: string, b: unknown[] = []) => [sql.replace(/\$(\d+)/g, '?$1'), b] as const;
      net.raw = d;
      return {
        execute: async (q: string, b?: unknown[]) => {
          const [s, p] = bind(q, b);
          const r = d.prepare(s).run(...p);
          return { lastInsertId: Number(r.lastInsertRowid) };
        },
        select: async (q: string, b?: unknown[]) => {
          const [s, p] = bind(q, b);
          return d.prepare(s).all(...p);
        },
        close: async () => undefined,
      };
    },
  },
}));

import cty from '../data/cty.csv?raw';
import { importPlan, parseAdif, recordToQso } from './adif';
import { app } from './app.svelte';
import { CtyDb } from './dxcc';
import { entityKeys } from './entity';
import { parseCsv } from './importers';
import { checkLog } from './logcheck';
import { lotwSettle } from './lotw';
import { parseNumber, parsePower } from './numbers';
import { hrdlogReply, qrzlogInsertOk, qrzlogNothing, weblogReply } from './online';
import { acceptCountry, applyConfirmations, matchConfirmation, parseConfirmations, type Confirmation } from './qsl';
import { qsl } from './qslsync.svelte';
import { readReply } from './reply';
import { emptyStation } from './settings';
import { openStore, readRows, type LogStore } from './store';

const db = CtyDb.parse(cty);
const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'FT8', extra: {}, ...x });
const C = (x: Partial<Confirmation> = {}): Confirmation => ({ call: 'K1ABC', start: '2026-12-10T12:00:00Z', band: '20m', mode: 'FT8', fields: {}, ...x });
const inner = app as any;
const today = () => new Date().toISOString().slice(0, 10);
const sqlite = async () => {
  (globalThis as any).window = { __TAURI_INTERNALS__: {} };
  return openStore();
};
let store: LogStore;
beforeEach(async () => {
  store = await sqlite();
  inner.store = store;
  store.backupTo = undefined;
  app.dbOpen = true;
  app.cty = db;
  app.log = [];
  net.n = 0;
  net.h = () => '';
  Object.assign(qsl.cfg, { since: {}, lotwUser: 'PR8EP', lotwPassword: 'x', eqslUser: 'PR8EP', eqslPassword: 'x', qrzlogKey: 'A-B' });
});
/** Todas as ordens de uma lista. */
const orders = <T,>(l: T[]): T[][] => (l.length < 2 ? [l] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));

describe('mesmo contato: confirmações', () => {
  const A = Q('K1ABC', { id: 1, mode: 'JT65', submode: 'JT65A' });
  const B = Q('K1ABC', { id: 2, mode: 'JT65', submode: 'JT65B' });
  const G = Q('K1ABC', { id: 3, mode: 'JT65' });
  it('01: genérica entre dois contatos da mesma hora não escolhe; submodo exato escolhe o certo', () => {
    for (const l of orders([A, B, G])) {
      expect(matchConfirmation(l, C({ mode: 'JT65' }))).toBe('ambiguous');
      expect(matchConfirmation(l, C({ mode: 'JT65', submode: 'JT65B' }))).toBe(B);
      expect(matchConfirmation(l, C({ mode: 'JT65B' }))).toBe(B);
    }
    const [f8, f4] = [Q('K1ABC'), Q('K1ABC', { mode: 'FT4' })];
    const [us, ic] = [Q('K1ABC', { dxcc: 291 }), Q('K1ABC', { dxcc: 29 })];
    for (const l of orders([f8, f4])) {
      expect(matchConfirmation(l, C({ mode: 'DATA' }))).toBe('ambiguous');
      expect(matchConfirmation(l, C({ mode: 'FT4' }))).toBe(f4);
    }
    for (const l of orders([us, ic])) {
      expect(matchConfirmation(l, C())).toBe('ambiguous');
      expect(matchConfirmation(l, C({ fields: { DXCC: '29' } }))).toBe(ic);
    }
    // a confirmação sem segundos serve para os dois do minuto
    expect(matchConfirmation([f8, { ...f4, start: '2026-12-10T12:00:30Z' }], C({ mode: 'DATA' }))).toBe('ambiguous');
  });
  it('01: o mesmo QSO gravado duas vezes não é dúvida', () => {
    for (const l of orders([Q('K1ABC', { dxcc: 291 }), Q('K1ABC')])) expect(matchConfirmation(l, C({ fields: { DXCC: '291' } }))).toBe(l.find((q) => q.dxcc));
  });
  it('02: TR não confirma EME, satélite nem repetidora; sem dizer, continua tolerante', () => {
    const P = (p: string) => Q('K1ABC', { extra: { PROP_MODE: p } });
    const of = (p: string) => parseConfirmations(`<EOH><CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:3>FT8${p && `<PROP_MODE:${p.length}>${p}`}<QSL_RCVD:1>Y<EOR>`, 'lotw')[0];
    for (const p of ['EME', 'SAT', 'RPT']) expect(matchConfirmation([P(p)], of('TR'))).toBeUndefined();
    expect(matchConfirmation([P('TR')], of('EME'))).toBeUndefined();
    for (const p of ['EME', 'SAT', 'TR']) expect(matchConfirmation([P(p)], of(''))).toBeTruthy();
    // cada operador anota a sua opinião da propagação terrestre
    expect(matchConfirmation([P('ES')], of('F2'))).toBeTruthy();
    for (const l of orders([P('EME'), P('TR')])) {
      expect(matchConfirmation(l, of('EME'))).toMatchObject({ extra: { PROP_MODE: 'EME' } });
      expect(matchConfirmation(l, of(''))).toBe('ambiguous');
    }
  });
  it('03: duas que se contradizem não misturam dados, em qualquer ordem', () => {
    const q = Q('K1ABC', { id: 1 });
    const us = C({ fields: { DXCC: '291', STATE: 'MA', GRIDSQUARE: 'FN42' } });
    const ic = C({ fields: { DXCC: '29', GRIDSQUARE: 'IL18' } });
    for (const l of orders([us, ic])) {
      const r = applyConfirmations([q], l, 'lotw');
      expect([r.changed, r.missing.map((x) => x.conflict)]).toEqual([[], [true, true]]);
    }
    // o país do QSO decide, e só a certa vale
    const r = applyConfirmations([{ ...q, dxcc: 291 }], [ic, us], 'lotw');
    expect(r.changed[0]).toMatchObject({ lotwRcvd: 'Y', grid: 'FN42', extra: { STATE: 'MA' } });
    expect(r.missing).toHaveLength(1);
  });
  it('03: duas compatíveis continuam valendo, com o mesmo resultado em qualquer ordem', () => {
    const l = [C({ date: '20261211', fields: { DXCC: '291', GRIDSQUARE: 'FN42' } }), C({ date: '20261212', fields: { DXCC: '291', STATE: 'MA', GRIDSQUARE: 'FN42ab' } })];
    const out = orders(l).map((x) => applyConfirmations([Q('K1ABC')], x, 'lotw').changed[0]);
    expect(out[0]).toEqual(out[1]);
    expect(out[0]).toMatchObject({ grid: 'FN42ab', dxcc: 291, extra: { STATE: 'MA', LOTW_QSLRDATE: '20261212' } });
    // dois estados: confirma, e não escolhe o lugar
    const two = applyConfirmations([Q('K1ABC')], [C({ fields: { STATE: 'MA', CNTY: 'MA,Essex' } }), C({ fields: { STATE: 'NY', GRIDSQUARE: 'FN30' } })], 'lotw').changed[0];
    expect([two.lotwRcvd, two.grid, two.extra.STATE, two.extra.CNTY]).toEqual(['Y', undefined, undefined, undefined]);
  });
});

describe('mesmo contato: importação, repetidos e complemento', () => {
  const data = Q('K1ABC', { id: 1, mode: 'DATA', lotwRcvd: 'Y' });
  it('07: DATA confirmado com FT8 e FT4 no arquivo não depende da ordem', () => {
    for (const l of orders([Q('K1ABC'), Q('K1ABC', { mode: 'FT4' })])) {
      const r = importPlan([data], l);
      expect([r.fresh, r.named, r.ambiguous.map((q) => q.mode).sort()]).toEqual([[], [], ['FT4', 'FT8']]);
    }
    expect(importPlan([data], [Q('K1ABC'), Q('K1ABC')]).named).toMatchObject([{ id: 1, mode: 'FT8', lotwRcvd: 'Y' }]);
    // o FT4 já está no log: sobra um só para o DATA
    for (const l of orders([Q('K1ABC'), Q('K1ABC', { mode: 'FT4' })])) expect(importPlan([data, Q('K1ABC', { id: 2, mode: 'FT4' })], l).named).toMatchObject([{ id: 1, mode: 'FT8' }]);
  });
  it('repetidos com países diferentes ficam para o operador', () => {
    const l = [Q('K1ABC', { id: 1, dxcc: 291, country: 'a' }), Q('K1ABC', { id: 2, dxcc: 29, country: 'a' })];
    expect(checkLog(l, { now: new Date('2026-12-17') }).filter((i) => i.kind === 'dup').map((i) => i.keep)).toEqual([true, true]);
    // já na importação, corrigir o país no log não duplica o QSO
    expect(importPlan([l[0]], [l[1]])).toMatchObject({ fresh: [], dups: 1 });
  });
  const first = { dxCall: 'W1AW', timeOn: '2026-12-10T12:00:00Z', txFreqHz: 14074000, mode: 'FT8', myCall: 'PR8EP' };
  const second = '<CALL:4>W1AW<QSO_DATE:8>20261210<TIME_ON:6>120000<BAND:3>20M<MODE:3>FT8<GRIDSQUARE:4>FN31<EOR>';
  it('18: o complemento só entra se o QSO ainda é o mesmo', async () => {
    const run = async (edit: object) => {
      app.log = [];
      inner.fromOther.clear();
      await inner.logFromWsjtx(null, first, 'x', { ...emptyStation, call: 'PR8EP' });
      app.log = app.log.map((q) => ({ ...q, ...edit }));
      await inner.logFromWsjtx(second, null, 'x', { ...emptyStation, call: 'PR8EP' });
      return app.log[0].grid;
    };
    expect(await run({})).toBe('FN31');
    expect(await run({ comment: 'oi' })).toBe('FN31');
    for (const e of [{ extra: { PROP_MODE: 'SAT', SAT_NAME: 'SO-50' } }, { start: '2026-12-10T12:00:20Z' }, { extra: { PROP_MODE: 'EME' } }, { stationCall: undefined }]) expect(await run(e)).toBeUndefined();
  });
  it('19: perfil sem indicativo não empresta grid nem potência', async () => {
    const run = async (st: object) => {
      app.log = [];
      await inner.logFromWsjtx(null, first, 'x', { ...emptyStation, grid: 'GI75', txPwr: 100, ...st });
      return [app.log[0].myGrid, app.log[0].txPwr];
    };
    expect(await run({ call: '' })).toEqual([undefined, undefined]);
    expect(await run({ call: 'PR8EP' })).toEqual(['GI75', 100]);
  });
});

describe('resposta inteira', () => {
  const rec = '<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:3>FT8<QSL_RCVD:1>Y';
  const lotw = (n: number | string, b: string, head = '') => `LoTW\n${head}<APP_LoTW_NUMREC:${String(n).length}>${n}\n<eoh>\n${b}\n<APP_LoTW_EOF>\n`;
  const get = async (s: 'Lotw' | 'Qrz', text: string | ((n: number) => string)) => {
    qsl.cfg.since = {};
    net.n = 0;
    net.h = (_u, n) => (typeof text === 'string' ? text : text(n));
    await (qsl as any)[`download${s}`]();
    return [qsl.since(s === 'Lotw' ? 'lotw' : 'qrz'), qsl.log[0].kind];
  };
  const ok = () => [today(), 'ok'];
  const no = ['', 'erro'];
  it('04: campo com o tamanho errado não deixa a data andar, e o que deu para ler entra', async () => {
    app.log = await store.addMany([Q('K1ABC', { mode: 'FM' })]);
    expect(await get('Lotw', lotw(1, rec.replace('<MODE:3>FT8', '<MODE:9>FM') + '<EOR>'))).toEqual(no);
    expect(app.log[0].lotwRcvd).toBe('Y');
    for (const b of [rec.replace('<CALL:5>', '<CALL:4>'), rec.replace('<CALL:5>', '<CALL:26>'), rec.replace('<MODE:3>', '<MODE:1>')]) expect(await get('Lotw', lotw(1, b + '<EOR>'))).toEqual(no);
    // indicativo curto demais seria de outra estação: não entra
    expect(readReply(rec.replace('<CALL:5>', '<CALL:4>') + '<EOR>', 'lotw').confs).toEqual([]);
  });
  it('04: comentário do LoTW depois do valor, acento e &amp; no texto não são defeito', async () => {
    for (const x of ['<STATE:2>MA // Massachusetts\n', '<NAME:5>João\n', '<NAME:4>João\n', '<COMMENT:9>a & b\n', '<SIG_INFO:9>a & b\n', '<COUNTRY:24>UNITED STATES OF AMERICA\n<CNTY:8>MA,Essex // Essex\n'])
      expect(await get('Lotw', lotw(1, rec + x + '<EOR>'))).toEqual(ok());
  });
  it('05: QRZ com registro confirmado estragado não deixa a data andar, e lê as outras páginas', async () => {
    const page = (b: string, c = 1) => `RESULT=OK&COUNT=${c}&ADIF=<APP_QRZLOG_LOGID:1>7${b}<EOR>`;
    const C1 = rec + '<APP_QRZLOG_STATUS:1>C';
    expect(await get('Qrz', page(C1))).toEqual(ok());
    for (const f of ['<CALL:5>K1ABC', '<QSO_DATE:8>20261210', '<BAND:3>20M', '<MODE:3>FT8']) expect(await get('Qrz', page(C1.replace(f, '')))).toEqual(no);
    // sem confirmação não importa aqui
    expect(await get('Qrz', page(rec.replace('<MODE:3>FT8', '') + '<APP_QRZLOG_STATUS:1>N'))).toEqual(ok());
  });
  it('06: a contagem vem do cabeçalho, não de um comentário', async () => {
    const c = '<COMMENT:21><APP_LoTW_NUMREC:1>9 ';
    expect(readReply(lotw(1, rec + c + '<EOR>'), 'lotw').want).toBe(1);
    expect(await get('Lotw', lotw(1, rec + c + '<EOR>'))).toEqual(ok());
    // arquivo que começa direto numa marca
    expect(readReply(`<PROGRAMID:4>LoTW<APP_LoTW_NUMREC:1>2<eoh>${rec}<EOR><APP_LoTW_EOF>`, 'lotw')).toMatchObject({ want: 2, good: 1, whole: false });
  });
  it('15: mais registros do que o LoTW disse também não fecha', async () => {
    expect(await get('Lotw', lotw(1, `${rec}<EOR>${rec.replace('1200', '1300')}<EOR>`))).toEqual(no);
    expect(await get('Lotw', lotw('x', rec + '<EOR>'))).toEqual(no);
    expect(await get('Lotw', lotw(0, ''))).toEqual(ok());
  });
  it('16: QRZ com COUNT=0 e chave recusada é erro', async () => {
    for (const r of ['invalid api key', 'subscription required', 'user not authorized', 'internal error', 'no access, api key expired']) expect(await get('Qrz', `RESULT=FAIL&COUNT=0&REASON=${r}`)).toEqual(no);
    for (const r of ['&COUNT=0', '&REASON=no log entries found', '&COUNT=0&REASON=No matching records']) expect(await get('Qrz', 'RESULT=FAIL' + r)).toEqual(ok());
    expect(qrzlogNothing({ RESULT: 'FAIL', COUNT: '3' })).toBe(false);
  });
  it('09: "não é duplicado" não é duplicado', () => {
    for (const s of ['not a duplicate', 'QSO is not duplicate', 'No duplicate found', 'not considered a duplicate']) {
      expect(weblogReply(422, JSON.stringify({ reason: s })).res).toBe('erro');
      expect(qrzlogInsertOk({ RESULT: 'FAIL', REASON: s })).toBe('erro');
      expect(hrdlogReply(`<error>${s}</error>`).res).toBe('erro');
    }
    for (const s of ['Duplicate: QSO not inserted', 'duplicate QSO']) {
      expect(weblogReply(422, JSON.stringify({ reason: s })).res).toBe('dup');
      expect(qrzlogInsertOk({ RESULT: 'FAIL', REASON: s })).toBe('dup');
    }
  });
  it('10: JSON que não é a resposta não derruba o envio', () => {
    for (const s of ['null', '[]', '5', '"x"', 'true', '{"reason":5,"messages":{"a":1},"status":null}', '{"messages":[null,{}]}']) expect(weblogReply(200, s).res).toBe('erro');
    expect(weblogReply(201, '{"status":"created"}').res).toBe('ok');
  });
  it('11: erro desconhecido do TQSL não marca ninguém', () => {
    const part = [Q('K1ABC'), Q('W1AW')];
    const end = '\nFinal Status: No QSOs(8)\n';
    for (const s of ['Error: unexpected failure while signing', '12:00:00: Erro: algo estranho', 'Unable to open the station data'])
      for (const c of [8, 9]) expect(lotwSettle(part, c, s + end)).toEqual({ sent: [], rejected: [], unsure: part });
    expect(lotwSettle(part, 8, 'Signing using Callsign PR8EP, DXCC Entity BRAZIL\nx.adi: 2 QSO records read\nx.adi: 2 QSO records were duplicates\nNo records output' + end).sent).toEqual(part);
  });
});

describe('gravação, país e números', () => {
  it('08: a unidade da coluna RX manda, e a briga com a banda do QSO é avisada', () => {
    const csv = (rows: string) => parseCsv('call,date,time,band,mode,freq_rx\n' + rows);
    const r = csv('A1A,2026-12-10,1200,3cm,SSB,10136\nB1B,2026-12-10,1200,20m,SSB,14200');
    expect([r.records[0].FREQ_RX, r.unsureFreqs.length]).toEqual(['10.136', 1]);
    const s = csv('A1A,2026-12-10,1200,30m,CW,10136\nB1B,2026-12-10,1200,20m,SSB,14200');
    expect([s.records[0].FREQ_RX, s.unsureFreqs]).toEqual(['10.136', []]);
    expect(csv('A1A,2026-12-10,1200,3cm,SSB,10136').records[0].FREQ_RX).toBe('10136');
  });
  it('12: nome de país repetido na própria base não escolhe', () => {
    const E = (name: string, dxcc: number) => ({ name, dxcc }) as Entity;
    for (const l of orders([E('Congo', 411), E('Congo', 414)])) expect(entityKeys([], l)({ country: 'Congo' })).toBe('');
    expect(entityKeys([], [E('Brazil', 108), E('Brazil', 108)])({ country: 'brazil' })).toBe('108');
    const names = db.entities.filter((e) => e.dxcc && !e.waeOnly).map((e) => e.name.toUpperCase());
    expect(new Set(names).size).toBe(names.length);
  });
  it('13: infinito não é potência nem frequência', () => {
    expect([parsePower('4000 dBm'), parsePower('9'.repeat(400)), parseNumber('9'.repeat(400)), parsePower('37 dBm')?.toFixed(2)]).toEqual([undefined, undefined, undefined, '5.01']);
    const q = recordToQso(parseAdif('<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:2>CW<TX_PWR:8>4000 dBm<FREQ:5>1e309<EOR>').records[0])!;
    expect([q.txPwr, q.freq, q.extra.APP_ZULULOG_TX_PWR]).toEqual([undefined, undefined, '4000 dBm']);
    const [z] = readRows([{ id: 1, data: '{"call":"K1ABC","start":"2026-12-10T12:00:00Z","band":"20m","mode":"CW","txPwr":1e309,"freq":1e309,"cqz":"1e309"}' }], []);
    expect([z.txPwr, z.freq, z.cqz]).toEqual([undefined, undefined, undefined]);
  });
  it('14: aceitar o país do serviço', () => {
    const q = Q('K1ABC', { id: 1, dxcc: 291, country: 'United States', cont: 'NA', cqz: 5, ituz: 8, grid: 'FN42', extra: { STATE: 'MA', CNTY: 'MA,Essex', IOTA: 'NA-001', X: '1' } });
    const c = C({ fields: { DXCC: '29', GRIDSQUARE: 'IL18', CQZ: '33' }, otherDxcc: { id: 1, dxcc: 291 } });
    const go = (a: Qso, b = c) => acceptCountry(a, b, 'lotw', db.entities);
    const out = go(q)!;
    expect(out).toMatchObject({ dxcc: 29, cont: 'AF', cqz: 33, grid: 'IL18', lotwRcvd: 'Y' });
    expect([out.ituz, out.extra.STATE, out.extra.CNTY, out.extra.IOTA, out.extra.X]).toEqual([undefined, undefined, undefined, undefined, '1']);
    // já confirmado: ainda assim corrige
    expect(go({ ...q, lotwRcvd: 'Y', lotwSent: 'Y' })?.dxcc).toBe(29);
    // relatório antigo: o QSO mudou de país, de hora, de modo, ou é outro
    for (const e of [{ dxcc: 1 }, { dxcc: undefined }, { start: '2026-12-10T15:00:00Z' }, { mode: 'CW' }, { id: 2 }, { call: 'W1AW' }]) expect(go({ ...q, ...e })).toBeUndefined();
    // sem grid na confirmação: fica só o que cabe no país novo
    const bare = { ...c, fields: { DXCC: '29' } };
    expect([go(q, bare)?.grid, go({ ...q, grid: 'IL18' }, bare)?.grid]).toEqual([undefined, 'IL18']);
  });
  it('17: a importação entra inteira ou não entra', async () => {
    app.log = await store.addMany([Q('K1ABC', { mode: 'DATA' })]);
    const before = JSON.stringify(app.log);
    net.file.text = '<EOH>' + ['K1ABC', 'W1AW'].map((c) => `<CALL:${c.length}>${c}<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:3>FT8<EOR>`).join('');
    net.raw.exec("CREATE TRIGGER falha BEFORE INSERT ON qso WHEN NEW.call = 'W1AW' BEGIN SELECT RAISE(ABORT, 'disco'); END");
    await app.importAdif();
    expect([JSON.stringify(await store.all()), await store.history(app.log[0].id!)]).toEqual([before, []]);
    expect(app.toast?.kind).toBe('erro');
    net.raw.exec('DROP TRIGGER falha');
    await app.importAdif();
    expect(app.log.map((q) => [q.call, q.mode]).sort()).toEqual([['K1ABC', 'FT8'], ['W1AW', 'FT8']]);
    expect(await store.history(app.log.find((q) => q.call === 'K1ABC')!.id!)).toMatchObject([{ qso: { mode: 'DATA' } }]);
  });
  it('17: erro ao reler depois de gravar ainda recua a data da busca', async () => {
    const back = vi.spyOn(app, 'onLogBehind');
    net.file.text = '<EOH><CALL:4>W1AW<QSO_DATE:8>20261201<TIME_ON:4>1200<BAND:3>20M<MODE:3>FT8<EOR>';
    inner.store = { all: () => store.all(), importMany: async (a: Qso[], b: Qso[]) => (await store.importMany(a, b), Promise.reject(new Error('x'))) };
    await app.importAdif();
    expect(back).toHaveBeenCalledWith('2026-12-01');
    expect(app.log).toHaveLength(1);
    back.mockRestore();
  });
});
