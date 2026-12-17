import { describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
// SQLite de verdade (o do Node) no lugar do plugin do Tauri
interface Raw { exec(s: string): void; prepare(s: string): { run(...p: unknown[]): { lastInsertRowid: number | bigint }; all(...p: unknown[]): unknown[] } }
const sql = vi.hoisted(() => ({ raw: null as unknown, fail: null as RegExp | null, seed: '' }));
vi.mock('@tauri-apps/plugin-sql', () => ({
  default: {
    load: async () => {
      const mod = 'node:sqlite';
      const { DatabaseSync } = (await import(/* @vite-ignore */ mod)) as { DatabaseSync: new (p: string) => Raw };
      const d = new DatabaseSync(':memory:');
      sql.raw = d;
      if (sql.seed) d.exec(sql.seed);
      const go = (q: string) => {
        if (sql.fail?.test(q)) throw new Error('disco cheio');
        return d.prepare(q.replace(/\$(\d)/g, '?$1'));
      };
      return {
        execute: async (q: string, b: unknown[] = []) => ({ lastInsertId: Number(go(q).run(...b).lastInsertRowid) }),
        select: async (q: string, b: unknown[] = []) => go(q).all(...b),
        close: async () => undefined,
      };
    },
  },
}));

const net = vi.hoisted(() => ({ reply: (): Promise<Response> => Promise.reject(new Error('sem rede')) }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: () => net.reply() }));

import { DupIndex, importPlan, parseAdif, recordToQso } from './adif';
import cty from '../data/cty.csv?raw';
import { app } from './app.svelte';
import { CtyDb } from './dxcc';
import { modeGroup } from './bands';
import { parseCabrillo, parseCsv } from './importers';
import { dupGroups } from './logcheck';
import { lotwAdif, lotwSettle, outsideCert } from './lotw';
import { applyConfirmations, matchConfirmation, modesAgree, parseConfirmations, type Confirmation } from './qsl';
import { qsl } from './qslsync.svelte';
import { openStore } from './store';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'FT8', extra: {}, ...x });
const C = (x: Partial<Confirmation> = {}): Confirmation => ({ call: 'K1ABC', start: '2026-12-10T12:00:00Z', band: '20m', mode: 'JT65', fields: {}, ...x });

describe('envio ao LoTW', () => {
  const q = Q('K1ABC', { stationCall: 'PR8EP', myGrid: 'GI75su', freq: 14.074, name: 'João', extra: { MY_ITU_ZONE: '13', MY_CQ_ZONE: '11', MY_DXCC: '108', MY_COUNTRY: 'Brazil', PROP_MODE: 'SAT', SAT_NAME: 'SO-50' } });
  it('não manda os campos da estação, que o TQSL compara com o Station Location', () => {
    const r = parseAdif(lotwAdif([q])).records;
    expect(r).toHaveLength(1);
    expect(Object.keys(r[0]).filter((k) => k.startsWith('MY_'))).toEqual([]);
    expect(r[0]).toMatchObject({ CALL: 'K1ABC', QSO_DATE: '20261210', TIME_ON: '120000', BAND: '20m', MODE: 'FT8', STATION_CALLSIGN: 'PR8EP', SAT_NAME: 'SO-50' });
  });
  const part = [Q('K1ABC'), Q('W1AW'), Q('N1AA')];
  const err = (c: string, why: string) => `${why} on line 5\nCALL: ${c}\nQSO_DATE: 20261210\nTIME_ON: 120000\nBAND: 20m\nMODE: FT8\n`;
  it('só marca os que o TQSL aceitou', () => {
    expect(lotwSettle(part, 0, '').sent).toHaveLength(3);
    const r = lotwSettle(part, 9, err('W1AW', 'Error: Station Location mismatch') + 'Final Status: Some QSOs were duplicates or out of date range(9)\n');
    expect(r.sent.map((x) => x.call)).toEqual(['K1ABC', 'N1AA']);
    expect(r.rejected).toEqual([{ q: part[1], why: 'Station Location mismatch on line 5' }]);
  });
  it('todos recusados: nenhum fica como enviado', () => {
    const r = lotwSettle(part, 8, ['K1ABC', 'W1AW', 'N1AA'].map((c) => err(c, 'Station Location mismatch')).join('') + 'Final Status: No QSOs(8)');
    expect(r.sent).toEqual([]);
    expect(r.rejected).toHaveLength(3);
  });
  it('repetidos contam como enviados; fora da data sem dizer quem, não marca', () => {
    expect(lotwSettle(part, 8, 'Final Status: No QSOs(8)').sent).toHaveLength(3);
    expect(lotwSettle(part, 8, err('W1AW', 'Duplicate QSO') + 'x').sent).toHaveLength(3);
    for (const s of ['a.adi: 2 QSO records were outside the selected date range', 'a.adi: 2 Os registros dos QSOs estavam fora do intervalo das datas selecionadas'])
      expect(lotwSettle(part, 9, s)).toMatchObject({ sent: [], unsure: part });
    expect(lotwSettle(part, 9, '').unsure).toHaveLength(3);
    expect(lotwSettle(part, 4, 'x').sent).toEqual([]);
  });
  it('datas do certificado', () => {
    const certs = [{ call: 'PR8EP', from: '2020-01-01', to: '2026-12-09' }];
    expect(outsideCert(Q('K1ABC'), certs, 'PR8EP')).toBe(true);
    expect(outsideCert(Q('K1ABC', { start: '2026-12-09T23:59:00Z' }), certs, 'PR8EP')).toBe(false);
    expect(outsideCert(Q('K1ABC', { stationCall: 'PR8EP/P' }), certs, 'PR8EP')).toBe(false);
  });
  it('a primeira busca começa no primeiro QSO do log, não em 1945', () => {
    app.log = [Q('A', { start: '2024-05-06T10:00:00Z' }), Q('B')];
    expect(qsl.lotwFirstDay()).toBe('2024-05-06');
    app.log = [Q('A', { start: '1988-05-06T10:00:00Z' })];
    expect(qsl.lotwFirstDay()).toBe('2003-01-01');
  });
  it('30 mil confirmações cruzam depressa', () => {
    const log = Array.from({ length: 30000 }, (_, i) => Q('K' + (i % 7000), { id: i + 1, start: new Date(1.6e12 + i * 3.6e6).toISOString().slice(0, 19) + 'Z' }));
    const t0 = Date.now();
    const confs = parseConfirmations('x<eoh>' + log.map((x) => `<CALL:${x.call.length}>${x.call}<BAND:3>20M<MODE:3>FT8<QSO_DATE:8>${x.start.slice(0, 10).replace(/-/g, '')}<TIME_ON:6>${x.start.slice(11, 19).replace(/:/g, '')}<QSL_RCVD:1>Y<EOR>`).join('\n'), 'lotw');
    expect(applyConfirmations(log, confs, 'lotw').changed).toHaveLength(30000);
    expect(Date.now() - t0).toBeLessThan(10000);
  });
});

describe('repetidos', () => {
  it('indicativos próprios diferentes são dois QSOs', () => {
    const i = new DupIndex([Q('K1ABC', { stationCall: 'PR8EP' })]);
    expect(i.find(Q('K1ABC', { stationCall: 'PR8EP/P' }))).toBeUndefined();
    expect(i.find(Q('K1ABC', { stationCall: 'pr8ep' }))).toBeTruthy();
    expect(i.find(Q('K1ABC'))).toBeTruthy();
  });
  it('DATA e depois FT8: completa o modo, sem duplicar e sem perder a anotação', () => {
    const old = Q('K1ABC', { id: 7, mode: 'DATA', comment: 'nota' });
    const p = importPlan([old], [Q('K1ABC')]);
    expect(p.fresh).toEqual([]);
    expect(p.named).toEqual([{ ...old, mode: 'FT8', submode: undefined }]);
    // no mesmo arquivo
    expect(importPlan([], [Q('K1ABC', { mode: 'DATA' }), Q('K1ABC')]).fresh.map((x) => x.mode)).toEqual(['FT8']);
    // dois DATA possíveis: não adivinha
    expect(importPlan([{ ...old, stationCall: 'A' }, { ...old, id: 8, stationCall: 'B' }], [Q('K1ABC')]).fresh).toHaveLength(1);
    expect(importPlan([Q('K1ABC')], [Q('K1ABC', { mode: 'DATA' })]).dups).toBe(1);
  });
  it('o filtro do Gerenciador deixa o primeiro de fora', () => {
    const log = [Q('K1ABC', { id: 1 }), Q('K1ABC', { id: 2, start: '2026-12-10T12:03:00Z' })];
    expect([...dupGroups(log, 600_000)].filter(([, d]) => !d.keep).map(([q]) => q.id)).toEqual([2]);
  });
});

describe('modos', () => {
  it('JT65A não confirma JT65B', () => {
    const a = Q('K1ABC', { mode: 'JT65', submode: 'JT65A' });
    expect(matchConfirmation([a], C({ submode: 'JT65B' }))).toBeUndefined();
    expect(matchConfirmation([a], C({ submode: 'JT65A' }))).toBe(a);
    expect(matchConfirmation([a], C())).toBe(a);
    expect(matchConfirmation([a], C({ mode: 'JT65B' }))).toBeUndefined();
    expect(matchConfirmation([a], C({ mode: 'DATA' }))).toBe(a);
    expect(applyConfirmations([a], [C({ submode: 'JT65B' })], 'lotw').missing[0].otherMode).toBe('JT65A');
    expect(matchConfirmation([Q('K1ABC', { mode: 'SSB', submode: 'USB' })], C({ mode: 'SSB', submode: 'LSB' }))).toBeTruthy();
  });
  it('voz digital é fonia', () => {
    for (const m of ['C4FM', 'DMR', 'DSTAR', 'D-STAR', 'PHONE']) expect(modeGroup(m)).toBe('PHONE');
    expect(modesAgree('DIGITALVOICE', 'C4FM')).toBe(true);
    expect(modesAgree('DMR', 'C4FM')).toBe(false);
    expect(modeGroup('FT8')).toBe('DIGI');
  });
});

describe('importação', () => {
  const R = '<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:4>1200<BAND:3>20M<MODE:2>CW<EOR>';
  it('ADIF com texto no começo e sem EOH', () => {
    const f = parseAdif('meu log\n<ADIF_VER:5>3.1.4\n' + R + R.replace('K1ABC', 'W1AWX'));
    expect(f.records.map((r) => r.CALL)).toEqual(['K1ABC', 'W1AWX']);
    expect(f.records[0].ADIF_VER).toBeUndefined();
    expect(parseAdif('meu log\n' + R.replace('<EOR>', '')).records).toHaveLength(1);
    expect(parseAdif('x<ADIF_VER:5>3.1.4<EOH>' + R).records).toHaveLength(1);
  });
  it('zero em país e zona é "não sei"', () => {
    const q = recordToQso({ CALL: 'K1ABC', QSO_DATE: '20261210', TIME_ON: '1200', DXCC: '0', CQZ: '0', ITUZ: '8' })!;
    expect([q.dxcc, q.cqz, q.ituz]).toEqual([undefined, undefined, 8]);
  });
  it('CSV com "sep=;" na primeira linha', () => {
    for (const s of ['sep=;', '"sep=;"']) expect(parseCsv(`${s}\r\nCall;Data;Hora;Banda;Modo\r\nK1ABC;10/12/2026;12:00;20m;CW\r\n`).records).toHaveLength(1);
  });
  it('Cabrillo sem RST: o número de série não vira reportagem', () => {
    const l = (a: string, b: string) => `QSO: 14025 CW 2026-12-10 1200 PR8EP ${a} K1ABC ${b}`;
    const r = parseCabrillo([l('123', '455'), l('124', '599')].join('\n')).records;
    expect(r[0]).toMatchObject({ STX: '123', SRX: '455' });
    expect(r[0].RST_SENT).toBeUndefined();
    const c = parseCabrillo([l('599 001', '599 11'), l('599 002', '589 12')].join('\n')).records;
    expect(c[1]).toMatchObject({ RST_SENT: '599', RST_RCVD: '589', STX: '2', SRX: '12' });
  });
});

describe('download do LoTW', () => {
  const start = () => {
    qsl.cfg.lotwUser = 'x';
    qsl.cfg.lotwPassword = 'y';
    qsl.cfg.since = {};
    qsl.log = [];
  };
  it('site parado: avisa e libera o botão', async () => {
    start();
    vi.useFakeTimers();
    net.reply = () => new Promise(() => {});
    const p = qsl.downloadLotw();
    await vi.advanceTimersByTimeAsync(400_000);
    await p;
    vi.useRealTimers();
    expect(qsl.busy).toBe('');
    expect(qsl.log[0]).toMatchObject({ kind: 'erro' });
    expect(qsl.since('lotw')).toBe('');
  });
  it('dá para cancelar', async () => {
    start();
    net.reply = () => new Promise(() => {});
    const p = qsl.downloadLotw();
    await new Promise((r) => setTimeout(r, 20));
    qsl.cancelDownload?.();
    await p;
    expect(qsl.log[0].text).toContain('cancelado');
  });
  it('arquivo pela metade não conta como busca feita', async () => {
    start();
    net.reply = async () => new Response('x<APP_LoTW_NUMREC:1>2<eoh><CALL:5>K1ABC');
    await qsl.downloadLotw();
    expect(qsl.log[0].kind).toBe('erro');
    expect(qsl.since('lotw')).toBe('');
    (app as unknown as { store: unknown }).store = {}; // só com o log aberto a busca vale
    net.reply = async () => new Response('x<APP_LoTW_NUMREC:1>0<eoh><APP_LoTW_EOF>');
    await qsl.downloadLotw();
    expect(qsl.log[0].kind).toBe('ok');
    expect(qsl.since('lotw')).not.toBe('');
  });
});

describe('país e edição', () => {
  app.cty = CtyDb.parse(cty);
  const fill = (q: Qso) => (app as unknown as { fillEntity(q: Qso): Qso }).fillEntity(q);
  it('país anotado diferente do indicativo', () => {
    const q = fill(Q('KH6ABC', { dxcc: 291 }));
    expect(q.country).toMatch(/United States/);
    expect(q.cont).toBe('NA');
    expect(q.cqz).toBeUndefined();
  });
  it('completa continente e zonas de quem só tem o país', () => {
    const q = fill(Q('JA1ABC', { dxcc: 339, country: 'Japan' }));
    expect([q.cont, q.cqz, q.ituz]).toEqual(['AS', 25, 45]);
  });
  it('editar um QSO já excluído avisa', async () => {
    Object.assign(globalThis, { window: { __TAURI_INTERNALS__: {} } });
    const store = await openStore();
    (app as unknown as { store: unknown }).store = store;
    app.log = await store.addMany([Q('K1ABC')]);
    const a = app.log[0];
    await app.deleteQso(a);
    await expect(app.updateQso({ ...a, name: 'X' }, a)).rejects.toThrow();
  });
  it('comentário travado não some quando o WSJT-X muda de estação', () => {
    const w = app as unknown as { wsjtxDx(c: string, g: string): void };
    app.draft.call = '';
    app.draft.comment = 'POTA';
    app.locks.comment = true;
    w.wsjtxDx('W1AW', 'FN31');
    expect(app.draft.comment).toBe('POTA');
    app.locks.comment = false;
    w.wsjtxDx('K1ABC', '');
    expect(app.draft.comment).toBe('');
  });
});
