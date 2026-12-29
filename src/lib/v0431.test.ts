// @ts-nocheck: os testes entram em campos privados
/** 0.43.1: correções da auditoria independente da 0.43.0. */
import { DatabaseSync } from 'node:sqlite';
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
import rustLib from '../../src-tauri/src/lib.rs?raw';
import { app } from './app.svelte';
import { closeText } from './closeguard';
import { emptyDraft, parkIn } from './qsoentry';
import { emptyStation } from './settings';
import { SqliteStore } from './store';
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
  Object.assign(app, { dbOpen: true, log: [], parked: [], stuck: [], station: { ...HOME }, logFile: '' });
  app.profiles = { active: 'a', list: [{ id: 'a', name: 'Casa', station: HOME, lotwLocation: '' }, { id: 'b', name: 'Portátil', station: PORT, lotwLocation: '' }] };
  app.clearDraft();
  app.setCall('');
  Object.assign(updater, { progress: null, pending: null, latest: null, skipped: '', error: '' });
});

describe('o que recarrega pergunta antes', () => {
  it('trocar de log: Não mantém tudo; Sim troca', async () => {
    type('K1ABC');
    await app.switchLog('C:/outro.db');
    expect([h.reload, h.asked.length, h.ls.has('zululog.logfile'), app.draft.call]).toEqual([0, 1, false, 'K1ABC']);
    expect([...h.ls.values()].join()).not.toContain('outro.db');
    h.answer = true;
    await app.switchLog('C:/outro.db');
    expect(h.reload).toBe(1);
    expect([...h.ls.values()].join()).toContain('outro.db');
  });
  it('idioma, com QSO só na espera; sem QSO não pergunta', async () => {
    type('K1ABC');
    app.park('');
    expect([await app.changeLang('en'), h.reload, h.ls.get('zululog.lang')]).toEqual([false, 0, undefined]);
    app.parked = [];
    h.asked = [];
    expect([await app.changeLang('en'), h.reload, h.asked]).toEqual([true, 1, []]);
  });
  it('voltar um backup', async () => {
    type('K1ABC');
    const lock = vi.spyOn(app, 'locked');
    await app.restoreBackup('x.db');
    expect([h.asked.length, lock.mock.calls.length, app.dbOpen]).toEqual([1, 0, true]);
  });
  it('atualizar: Não não instala e dá para tentar de novo', async () => {
    vi.spyOn(app, 'backupBefore').mockResolvedValue(undefined);
    const up = { version: '9.9.9', download: vi.fn(async () => {}), install: vi.fn(async () => {}) };
    Object.assign(updater, { pending: up, latest: { version: '9.9.9', url: 'u', auto: true } });
    type('K1ABC');
    await updater.install();
    expect([up.install.mock.calls.length, updater.progress]).toEqual([0, null]);
    h.answer = true;
    await updater.install();
    expect(up.install).toHaveBeenCalledTimes(1);
  });
});

describe('QSO sendo gravado', () => {
  it('conta como não gravado até o banco responder, e sair espera por ele', async () => {
    let go;
    app.store.add = (q) => new Promise((r) => (go = () => r({ ...q, id: 1 })));
    type('K1ABC');
    const s = app.saveDraft(Q(), '', () => {});
    await tick();
    expect(app.unsaved).toEqual(['K1ABC']);
    const leave = app.mayLeave();
    await tick();
    expect(h.asked).toEqual([]);
    go();
    await s;
    expect([await leave, h.asked, app.unsaved]).toEqual([true, [], []]);
  });
  it('se o banco recusar, o QSO volta e a pergunta aparece', async () => {
    app.store.add = async () => { throw new Error('disco cheio'); };
    type('K1ABC');
    const s = app.saveDraft(Q(), '', () => {});
    expect(await app.mayLeave()).toBe(false);
    await s;
    expect([app.unsaved, app.draft.call]).toEqual([['K1ABC'], 'K1ABC']);
  });
  it('banco travado não prende a saída: pergunta', async () => {
    app.store.add = () => new Promise(() => {});
    type('K1ABC');
    void app.saveDraft(Q(), '', () => {});
    await app.settled(20);
    expect(app.unsaved).toEqual(['K1ABC']);
    app.writeChain = Promise.resolve();
    app.saving = [];
  });
});

describe('perfil trocado no meio do QSO', () => {
  it('o digitado fica com a estação em que começou, e a tela avisa', () => {
    type('K1ABC');
    app.switchProfile('b');
    expect([app.draftStation?.call, app.draftElsewhere, app.station.call]).toEqual(['PR8EP', true, 'PR8EP/P']);
    app.switchProfile('a');
    expect(app.draftElsewhere).toBe(false);
  });
  it('apagar o perfil ativo também', () => {
    type('K1ABC');
    app.deleteProfile('a');
    expect([app.draftStation?.call, app.station.call]).toEqual(['PR8EP', 'PR8EP/P']);
  });
  it('spot só clicado, e o QSO seguinte, são da estação nova', () => {
    app.setCall('K1ABC');
    app.switchProfile('b');
    expect(app.draftStation).toBeNull();
    app.switchProfile('a');
    type('K1ABC');
    app.switchProfile('b');
    app.setCall('K1ABD'); // corrigir uma letra não é outro QSO
    expect(app.draftStation?.call).toBe('PR8EP');
    app.setCall('DL1AA');
    expect(app.draftStation).toBeNull();
  });
});

it('espera: 20 m e 40 m são dois QSOs; o mesmo de novo troca; a conta é certa', () => {
  const P = (band, mode = 'CW', comment = '') => ({ draft: { ...emptyDraft(), call: 'K1ABC', band, mode, comment }, startedAt: '', auto: {}, station: HOME });
  let l = [P('20m'), P('40m'), P('20m', 'SSB'), P('20m', 'CW', 'novo')].reduce((a, p) => parkIn(a, p), []);
  expect(l.map((p) => `${p.draft.band} ${p.draft.mode} ${p.draft.comment}`.trim())).toEqual(['40m CW', '20m SSB', '20m CW novo']);
  app.parked = l;
  expect(app.unsaved).toHaveLength(3);
  expect(closeText(app.unsaved)).toContain('3 QSOs');
});

describe('DATA e depois o modo certo, de outro programa', () => {
  const f = (k, v) => `<${k}:${v.length}>${v}`;
  const rec = (m, t = '120000') => f('CALL', 'K1ABC') + f('QSO_DATE', '20261224') + f('TIME_ON', t) + f('BAND', '20m') + f('FREQ', '14.074') + f('MODE', m) + '<EOR>';
  const run = async (...r) => { for (const x of r) { app.queueExternal('Teste', x); await app.wsjtxChain; } return app.log.map((q) => q.mode); };
  it('fica um só, em qualquer ordem', async () => {
    expect(await run(rec('DATA'), rec('FT8'))).toEqual(['FT8']);
    app.log = [];
    expect(await run(rec('FT8'), rec('DATA'))).toEqual(['FT8']);
  });
  it('com dúvida, não mistura', async () => {
    expect(await run(rec('DATA', '120005'), rec('FT8', '120045'))).toEqual(['DATA', 'FT8']);
    app.log = [];
    expect((await run(rec('DATA'), rec('FT8'), rec('FT4'))).sort()).toEqual(['FT4', 'FT8']);
    app.log = [];
    expect(await run(rec('DATA'), rec('CW'))).toEqual(['DATA', 'CW']);
  });
  it('banco recusou: o log na tela continua como no arquivo', async () => {
    await run(rec('DATA'));
    app.store.update = async () => { throw new Error('ocupado'); };
    vi.spyOn(app, 'notify').mockReturnValue(undefined);
    expect(await run(rec('FT8'))).toEqual(['DATA']);
    expect(app.notify.mock.calls.at(-1)[1]).toBe('erro');
  });
});

it('senha A, B e A de novo: fica a última; a falha de uma antiga não volta', async () => {
  const w = {};
  const gate = [];
  h.inv = (c, a) => (c === 'cofre_gravar' ? new Promise((r, j) => gate.push((ok = true) => (ok ? ((w[a.nome] = a.valor), r(undefined)) : j('negado')))) : Promise.resolve({}));
  await vault.open();
  const K = 'zululog.lookup';
  const next = async (ok) => { gate.shift()(ok); await tick(); };
  vault.save(K, { password: 'A' });
  await tick();
  vault.save(K, { password: 'B' });
  await next();
  vault.save(K, { password: 'A' });
  while (gate.length) await next();
  expect([w['lookup.password'], vault.fill(K, { password: '' }).password, h.ls.get(K)]).toEqual(['A', 'A', '{"password":""}']);
  vault.save(K, { password: 'C' });
  await tick();
  vault.save(K, { password: 'D' });
  await next(false);
  while (gate.length) await next();
  expect([w['lookup.password'], vault.fill(K, { password: '' }).password]).toEqual(['D', 'D']);
  expect(JSON.parse(h.ls.get(K)).password).toBe('');
});

it('log mexido por outro programa abre em ordem de hora', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE qso(id INTEGER PRIMARY KEY, start TEXT, data TEXT)');
  for (const s of ['2026-12-24 12:00', '2026-12-24T11:00:00Z']) db.prepare('INSERT INTO qso(start,data) VALUES(?,?)').run(s, JSON.stringify(Q({ start: s })));
  const s = Object.assign(Object.create(SqliteStore.prototype), { skipped: [], db: { select: async (q) => db.prepare(q).all() } });
  expect((await s.all()).map((q) => q.start.slice(11, 13))).toEqual(['11', '12']);
});

describe('atualizador', () => {
  it('procurar durante o backup não troca nem derruba a instalação', async () => {
    let go;
    vi.spyOn(app, 'backupBefore').mockImplementation(() => new Promise((r) => (go = r)));
    const a = { version: '9.44.0', download: vi.fn(async () => {}), install: vi.fn(async () => {}) };
    h.check = async () => a;
    await updater.check(true);
    const i = updater.install();
    await tick();
    h.check = async () => ({ version: '9.45.0', download: vi.fn(), install: vi.fn() });
    await updater.check(true);
    go();
    await i;
    expect([a.install.mock.calls.length, updater.latest.version, updater.error]).toEqual([1, '9.44.0', '']);
  });
  it('sem rede, não oferece instalar o que tinha achado antes', async () => {
    h.ls.set('zululog.update.latest', JSON.stringify({ version: '9.45.0', url: 'u' }));
    h.ls.set('zululog.update.last', String(Date.now()));
    updater.pending = { version: '9.44.0' };
    h.check = async () => { throw new Error('sem rede'); };
    await updater.check();
    expect([updater.latest.version, updater.automatic]).toEqual(['9.45.0', false]);
  });
  it('versão que o operador não quer ver não vira "em dia"', () => {
    updater.latest = { version: '9.9.9', url: 'u', auto: false };
    updater.skip();
    expect([updater.available, updater.muted]).toEqual([false, true]);
  });
});

it('fechar o programa para também o rotor', () => {
  expect(rustLib).toMatch(/RunEvent::Exit[\s\S]*rotor::stop_on_exit/);
});
