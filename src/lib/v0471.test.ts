// @ts-nocheck: os testes entram em campos privados
/** 0.47.1: correções da auditoria independente da 0.47.0. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  const s = { ls: m, reload: 0, answer: false, asked: [] as string[], inv: async (_c, _a): Promise<any> => undefined, check: async (): Promise<any> => null };
  Object.assign(globalThis, {
    localStorage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) },
    location: { reload: () => void s.reload++ },
  });
  return s;
});
vi.mock('./native', () => ({ invoke: (c, a) => h.inv(c, a), listen: async () => () => {} }));
vi.mock('./ask.svelte', async (o) => ({ ...(await o()), ask: async (t) => (h.asked.push(t), h.answer) }));
vi.mock('./store', async (o) => ({ ...(await o()), isTauri: () => true }));
vi.mock('./nethttp', async (o) => ({ ...(await o()), httpGo: async () => { throw new Error('sem rede'); } }));
vi.mock('@tauri-apps/plugin-updater', () => ({ check: () => h.check() }));
vi.mock('@tauri-apps/plugin-process', () => ({ relaunch: async () => {} }));
import { app } from './app.svelte';
import { emptyStation } from './settings';
import { updater } from './update.svelte';
import { vault } from './vault';

const Q = (x = {}) => ({ call: 'K1ABC', start: '2026-12-24T12:00:05Z', band: '20m', mode: 'CW', extra: {}, ...x });
const S = (call, grid) => ({ ...emptyStation, call, grid });
const HOME = S('PR8EP', 'GI75su');
const PORT = S('PR8EP/P', 'GG87aa');
const tick = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const type = (c) => { app.setCall(c); app.byHand = c; };
let n = 0;
beforeEach(() => {
  vi.restoreAllMocks();
  h.ls.clear();
  Object.assign(h, { reload: 0, answer: false, asked: [], inv: async () => undefined, check: async () => null });
  app.store = { add: async (q) => ({ ...q, id: ++n }), update: async () => undefined, updateMany: async () => undefined };
  Object.assign(app, { dbOpen: true, log: [], parked: [], station: { ...HOME }, logFile: '' });
  app.profiles = { active: 'a', list: [{ id: 'a', name: 'Casa', station: HOME, lotwLocation: '' }, { id: 'b', name: 'Portátil', station: PORT, lotwLocation: '' }] };
  app.clearDraft();
  app.setCall('');
  Object.assign(updater, { progress: null, pending: null, latest: null, skipped: '', error: '' });
});

import cty from '../data/cty.csv?raw';
import { importPlan } from './adif';
import { CtyDb } from './dxcc';
import * as files from './fileio';
import { lookup } from './net.svelte';
import * as net from './nethttp';
import { fillFromCall, iaruRegion, stationEntity } from './station';

const defer = () => { let go; const p = new Promise((r) => (go = r)); return { p, go }; };
const ft8 = (x = {}) => Object.entries({ CALL: 'K1ABC', QSO_DATE: '20261224', TIME_ON: '120005', BAND: '20M', MODE: 'FT8', ...x }).map(([k, v]) => `<${k}:${v.length}>${v}`).join('') + '<EOR>';

describe('QSO de outro programa e a saída', () => {
  it('esperando a ficha do QRZ conta como não gravado, uma vez só; gravado, deixa de contar', async () => {
    const d = defer();
    const cfg = lookup.cfg;
    lookup.cfg = { ...cfg, fill: true };
    vi.spyOn(lookup, 'active', 'get').mockReturnValue(true);
    vi.spyOn(lookup, 'quiet').mockReturnValue(d.p);
    app.queueExternal('N1MM', ft8());
    app.queueExternal('N1MM', ft8());
    await tick();
    expect([app.log.length, app.unsaved]).toEqual([0, ['K1ABC']]);
    d.go(undefined);
    await app.settled();
    expect([app.log.length, app.unsaved]).toEqual([1, []]);
    lookup.cfg = cfg;
  });
  it('banco travado: trocar de log pergunta', async () => {
    const d = defer();
    app.store.add = () => d.p;
    vi.useFakeTimers();
    app.queueExternal('N1MM', ft8());
    const s = app.switchLog('C:/outro.db');
    await vi.advanceTimersByTimeAsync(5001);
    await s;
    vi.useRealTimers();
    expect([h.reload, h.asked.length]).toEqual([0, 1]);
    d.go({ ...Q({ mode: 'FT8' }), id: 1 });
    await app.settled();
    expect(app.unsaved).toEqual([]);
  });
  it('erro ao gravar não deixa o QSO contando para sempre', async () => {
    app.store.add = async () => { throw new Error('banco'); };
    app.queueExternal('N1MM', ft8());
    await app.settled();
    // 0.48.7: fica guardado, conta uma vez, e deixa de contar quando o banco aceita
    expect(app.unsaved).toEqual(['K1ABC']);
    app.store.add = async (q) => ({ ...q, id: 1 });
    await app.retryStuck();
    expect([app.log.length, app.unsaved]).toEqual([1, []]);
  });
});

describe('atualizar', () => {
  const start = (over = {}) => {
    const up = { version: '9.9.9', download: vi.fn(async () => {}), install: vi.fn(async () => {}), ...over };
    Object.assign(updater, { pending: up, latest: { version: '9.9.9', url: 'u', auto: true } });
    return up;
  };
  it.each(['backup', 'download'])('QSO digitado durante o %s: pergunta, e Não deixa tudo como estava', async (when) => {
    const d = defer();
    vi.spyOn(app, 'backupBefore').mockReturnValue(when === 'backup' ? d.p : Promise.resolve());
    const up = start(when === 'download' ? { download: vi.fn(() => d.p) } : {});
    const i = updater.install();
    await tick();
    type('K1NEW');
    d.go();
    await i;
    expect([up.install.mock.calls.length, h.asked.length, updater.progress, app.draft.call]).toEqual([0, 1, null, 'K1NEW']);
    h.answer = true;
    await updater.install();
    expect([up.install.mock.calls.length, h.asked.length]).toEqual([1, 2]);
  });
});

describe('base de países', () => {
  const DAT = `Brazil: 11: 15: SA: -10.00: 53.00: 3.0: PY:\n PP,PY;\nFed. Rep. of Germany: 14: 28: EU: 51.00: -10.00: -1.0: DL:\n DL;\nQatar: 21: 39: AS: 25.25: -51.13: -3.0: A7:\n A7;\nNova: 21: 39: AS: 25.25: -51.13: -3.0: 9QQ:\n 9QQ;\n`;
  const br = { ...HOME, country: 'Brazil', dxcc: '108', cont: 'SA' };
  it('sem o número, o do país anterior não fica, e a região não é adivinhada', () => {
    const db = CtyDb.parse(DAT);
    const s = fillFromCall(br, db.lookup('DL1ABC'), true);
    expect([s.country, s.dxcc]).toEqual(['Fed. Rep. of Germany', '']);
    expect(fillFromCall(br, db.lookup('PY1AA'), true).dxcc).toBe('108');
    expect([stationEntity(br, db.entities)?.name, iaruRegion(db.entities[2])]).toEqual(['Brazil', undefined]);
  });
  it('o cty.dat ganha o número da base do programa', async () => {
    vi.spyOn(files, 'pickTextFile').mockResolvedValue({ name: 'cty.dat', text: DAT });
    await app.loadCty();
    expect(app.cty.entities.map((e) => [e.dxcc, iaruRegion(e)])).toEqual([[108, 2], [230, 1], [376, 1], [undefined, undefined]]);
    expect(CtyDb.parse(DAT).numbersFrom(CtyDb.parse(cty)).entities[1].dxcc).toBe(230);
  });
  it('download a caminho não troca o arquivo aberto, nem segue com a opção desligada', async () => {
    for (const how of ['abrir', 'desligar', 'nada']) {
      const d = defer();
      vi.spyOn(net, 'httpGo').mockReturnValue(d.p);
      vi.spyOn(files, 'pickTextFile').mockResolvedValue({ name: 'cty.dat', text: DAT });
      app.cty = new CtyDb();
      app.setCtyAuto(true);
      const u = app.updateCty(true);
      await tick();
      if (how === 'abrir') await app.loadCty();
      if (how === 'desligar') app.setCtyAuto(false);
      d.go({ ok: true, status: 200, text: cty });
      await u;
      expect([how, app.cty.size, app.ctyUpdating]).toEqual([how, { abrir: 4, desligar: 0, nada: CtyDb.parse(cty).size }[how], false]);
    }
  });
});

it('DATA que ganha o modo certo recebe também os campos vazios, e só eles', async () => {
  app.log = [Q({ id: 900, mode: 'DATA', name: 'Meu nome', extra: { NOTES: 'x' } })];
  app.queueExternal('N1MM', ft8({ NAME: 'Alice', GRIDSQUARE: 'FN42aa', COMMENT: 'Teste', SAT_NAME: 'AO-7' }));
  await app.settled();
  expect(app.log).toHaveLength(1);
  expect(app.log[0]).toMatchObject({ id: 900, mode: 'FT8', name: 'Meu nome', grid: 'FN42aa', comment: 'Teste', extra: { NOTES: 'x' } });
});

it('senhas: uma falha avisa e não para a fila', async () => {
  const sent = [];
  h.inv = async (c, a) => { if (c === 'cofre_gravar') sent.push(a.valor); return {}; };
  await vault.open();
  const warn = vi.spyOn(vault, 'onProblem').mockImplementation(() => {});
  const K = 'zululog.lookup';
  const set = localStorage.setItem;
  vault.save(K, { password: 'A' });
  localStorage.setItem = () => { throw new Error('cheio'); };
  await vault.settled();
  localStorage.setItem = set;
  vault.save(K, { password: 'B' });
  await vault.settled();
  expect([sent, warn.mock.calls.length, vault.fill(K, { password: '' }).password]).toEqual([['A', 'B'], 1, 'B']);
  expect(JSON.parse(h.ls.get(K)).password).toBe('');
});

it('importação: outro segundo do mesmo minuto do log é avisado; poucos segundos é o mesmo contato', () => {
  const at = (s, x = {}) => Q({ start: `2026-12-24T12:00:${s}Z`, ...x });
  const sum = (log, inc) => { const p = importPlan(log, inc); return [p.fresh.length, p.dups, p.near.length, p.named.length]; };
  expect(sum([at('05')], [at('45')])).toEqual([0, 0, 1, 0]);
  expect(sum([at('05')], [at('09')])).toEqual([0, 1, 0, 0]);
  expect(sum([at('00')], [at('45')])).toEqual([0, 1, 0, 0]);
  expect(sum([at('00')], [at('05'), at('45')])).toEqual([0, 1, 1, 0]);
  expect(sum([at('05', { mode: 'DATA' })], [at('45', { mode: 'FT8' })])).toEqual([0, 0, 1, 0]); // 0.48.1: não renomeia
});
