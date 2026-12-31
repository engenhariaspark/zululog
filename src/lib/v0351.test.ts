/** 0.35.1: os dez achados da auditoria da 0.35.0 (ZL350-01 a 10). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../i18n/en.json';
import es from '../i18n/es.json';
import one from '../i18n/one.json';
import type { Qso, Station } from './types';

const h = vi.hoisted(() => {
  const s = { map: new Map<string, string>(), fail: (_k: string): boolean => false, reloads: 0, native: (_c: string): unknown => 'antigo.db', disk: [] as unknown[], db: null as any };
  Object.assign(globalThis, {
    localStorage: {
      getItem: (k: string) => s.map.get(k) ?? null,
      setItem: (k: string, v: string) => {
        if (s.fail(k)) throw new Error('sem espaço');
        s.map.set(k, v);
      },
      removeItem: (k: string) => void s.map.delete(k),
    },
    location: { reload: () => s.reloads++ },
  });
  return s;
});
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string) => h.native(c) }));
vi.mock('@tauri-apps/plugin-sql', () => ({ default: { load: async () => h.db, get: () => h.db } }));

import { parseAdif, recordToQso, writeAdif } from './adif';
import { app } from './app.svelte';
import { bandFix, checkLog } from './logcheck';
import { parseLazy } from './lazylog';
import { openStore, SqliteStore } from './store';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-18T12:00:00Z', band: '20m', mode: 'CW', extra: {}, ...x });
const inner = app as any;
beforeEach(() => {
  h.map.clear();
  h.fail = () => false;
  h.reloads = 0;
});

describe('01: ADIF com o tamanho errado', () => {
  const rec = (call: string, x = '') => `${call} <QSO_DATE:8>20261218 <TIME_ON:6>120000 <BAND:3>20m <MODE:3>SSB ${x}<EOR>`;
  it('indicativo cortado não entra, e o resto do arquivo entra', () => {
    const f = parseAdif(rec('<CALL:4>K1ABC') + rec('<CALL:4>W1AW'));
    expect(f.records.map((r) => r.CALL)).toEqual(['W1AW']);
    expect(f.refused).toEqual([{ call: 'K1AB', what: 'CALL K1ABC' }]);
  });
  it('banda, modo e data também; hora sem os segundos serve', () => {
    const f = (s: string) => parseAdif(`<CALL:5>K1ABC <QSO_DATE:8>20261218 ${s}<EOR>`);
    expect(f('<TIME_ON:6>120000 <BAND:3>160m <MODE:3>SSB ').refused).toHaveLength(1);
    expect(f('<TIME_ON:6>120000 <BAND:3>20m <MODE:2>SSB ').refused).toHaveLength(1);
    expect(f('<TIME_ON:3>120000 <BAND:3>20m <MODE:3>SSB ').refused).toHaveLength(1);
    expect(recordToQso(f('<TIME_ON:4>120000 <BAND:3>20m <MODE:3>SSB ').records[0])?.start).toBe('2026-12-18T12:00:00Z');
  });
  it('secundário cortado sai, sem levar o QSO', () => {
    const f = parseAdif(rec('<CALL:5>K1ABC', '<DXCC:2>291 '));
    expect([f.records[0].DXCC, f.trimmed, f.refused]).toEqual([undefined, 1, []]);
  });
  it('tamanho maior, e nome com acento ou emoji, continuam entrando', () => {
    expect(parseAdif(rec('<CALL:6>K1ABC')).records[0].CALL).toBe('K1ABC');
    const q = Q('K1ABC', { name: 'João 😀', comment: 'çã' });
    expect(recordToQso(parseAdif(writeAdif([q], '1')).records[0])).toMatchObject({ name: 'João 😀', comment: 'çã' });
  });
});

describe('02: banco de outro programa', () => {
  const real = async (sql: string) => {
    const mod = 'node:sqlite';
    const { DatabaseSync } = await import(/* @vite-ignore */ mod);
    const raw = new DatabaseSync(':memory:');
    if (sql) raw.exec(sql);
    const go = (q: string) => raw.prepare(q.replace(/\$(\d)/g, '?$1'));
    const st = { closed: 0 };
    h.db = { execute: async (q: string, b: unknown[] = []) => ({ lastInsertId: Number(go(q).run(...b).lastInsertRowid) }), select: async (q: string, b: unknown[] = []) => go(q).all(...b), close: async () => void st.closed++ };
    return { raw, st, names: () => raw.prepare('SELECT name FROM sqlite_master ORDER BY name').all().map((x: any) => x.name) };
  };
  it.each(['', 'C:/x/outro.db'])('recusa sem criar nada (arquivo "%s")', async (file) => {
    if (file) h.map.set('zululog.arquivo', file);
    const d = await real("CREATE TABLE qso (id INTEGER PRIMARY KEY, call TEXT, start TEXT, band TEXT, mode TEXT, notes TEXT); INSERT INTO qso VALUES (1,'W1AW','x','20m','CW','f')");
    await expect(SqliteStore.open()).rejects.toThrow('não é um log do Papa Yankee Logger');
    expect(d.names()).toEqual(['qso']);
    expect(d.st.closed).toBe(1);
  });
  it('log antigo do Papa Yankee Logger, só com a tabela qso, abre e migra com os QSOs', async () => {
    const d = await real(`CREATE TABLE qso (id INTEGER PRIMARY KEY AUTOINCREMENT, call TEXT NOT NULL, start TEXT NOT NULL, band TEXT NOT NULL, mode TEXT NOT NULL, data TEXT NOT NULL);
      INSERT INTO qso (call,start,band,mode,data) VALUES ('W1AW','2026-12-18T12:00:00Z','20m','CW','${JSON.stringify(Q('W1AW'))}')`);
    expect((await (await SqliteStore.open()).all()).map((q) => q.call)).toEqual(['W1AW']);
    expect(d.names()).toContain('qso_lixeira');
  });
});

describe('03: depois de voltar um backup', () => {
  const start = () => {
    Object.assign(globalThis, { window: { __TAURI_INTERNALS__: {} } });
    h.db = { close: async () => undefined, execute: async () => ({}), select: async () => { throw new Error('não reabre'); } };
    inner.store = { update: vi.fn() };
    app.log = [Q('K1ABC', { id: 1 })];
    app.dbOpen = true;
    h.native = () => 'antigo.db';
    return inner.store.update as ReturnType<typeof vi.fn>;
  };
  it.each(['guardar o aviso', 'esquecer as buscas'])('falha ao %s: a tela solta o log velho e recarrega', async (what) => {
    vi.useFakeTimers();
    const upd = start();
    const said: string[] = [];
    vi.spyOn(app, 'notify').mockImplementation((m: string) => void said.push(m));
    const old = app.onLogBehind;
    if (what === 'guardar o aviso') h.fail = (k) => k === 'zululog.backup.voltou';
    else app.onLogBehind = () => { throw new Error('sem espaço'); };
    await app.restoreBackup('x.db');
    expect([app.log.length, app.dbOpen]).toEqual([0, false]);
    expect(said.join()).toContain('O backup voltou');
    expect(said.join()).not.toContain('continua como estava');
    await expect(app.updateQso(Q('K1ABC', { id: 1, comment: 'x' }))).rejects.toThrow();
    expect(upd).not.toHaveBeenCalled();
    vi.advanceTimersByTime(7000);
    expect(h.reloads).toBe(1);
    app.onLogBehind = old;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    delete (globalThis as any).window;
  });
});

describe('04: linha com erro no LazyLog', () => {
  const p = (s: string) => parseLazy(s, { date: '2026-12-18', band: '40m', mode: 'CW' } as Parameters<typeof parseLazy>[1]);
  const got = (s: string) => p(s).qsos.map((q) => `${q.call} ${q.start.slice(8, 16)} ${q.band} ${q.mode}`);
  it('o exemplo da auditoria: quem depende dela espera', () => {
    const r = p('1305 K1ABC\n2359 20m INVALID!\n01 W1AW');
    expect(r.qsos.map((q) => q.call)).toEqual(['K1ABC']);
    expect(r.errors.map((e) => e.line)).toEqual([2, 3]);
    expect(r.errors[1].msg).toBe('depende da linha 2, que tem erro');
  });
  it('quem diz tudo de novo entra, com o contexto de antes', () => {
    expect(got('1305 K1ABC\n1310 PY2!\n1320 W1AW')).toEqual(['K1ABC 18T13:05 40m CW', 'W1AW 18T13:20 40m CW']);
    expect(got('1305 K1ABC\n1310 20m ssb PY2!\n1320 W1AW\n1330 15m ft8 N1MM\n31 N2AA')).toEqual(['K1ABC 18T13:05 40m CW', 'N1MM 18T13:30 15m FT8', 'N2AA 18T13:31 15m FT8']);
  });
  it('banda ou frequência mal escrita não deixa os próximos na banda velha', () => {
    expect(got('40mm cw\n1305 K1ABC\n1306 20m W1AW')).toEqual(['W1AW 18T13:06 20m CW']);
    expect(got('99.5\n1305 K1ABC')).toEqual([]);
  });
  it('erro na virada do dia: só com a data dita', () => {
    expect(got('2300 K1ABC\n0100 PY2!\n1200 W1AW')).toEqual(['K1ABC 18T23:00 40m CW']);
    expect(got('2300 K1ABC\n0100 PY2!\ndate 2026-12-19\n1200 W1AW')).toEqual(['K1ABC 18T23:00 40m CW', 'W1AW 19T12:00 40m CW']);
  });
  it('sem erro, nada muda', () => expect(got('2350 K1ABC\n05 W1AW\n20m\n10 N1MM')).toEqual(['K1ABC 18T23:50 40m CW', 'W1AW 19T00:05 40m CW', 'N1MM 19T00:10 20m CW']));
});

it('05: durante a gravação a tela do LazyLog trava, e só sai o texto que foi gravado', async () => {
  const src = (await import('../components/tools/LazyLog.svelte?raw')).default as string;
  expect(src).toContain('readonly={busy}');
  expect(src).toContain('if (text === src) text = ');
  expect(src.match(/disabled=\{(!text \|\| )?busy/g)!.length).toBeGreaterThanOrEqual(5);
});

it('06: banda que não existe aparece no Conferir o log e se corrige pela frequência', () => {
  const now = new Date('2026-12-22');
  const q = Q('K1ABC', { id: 1, band: '2om', freq: 14.074, dxcc: 291 });
  expect(checkLog([q], { now }).map((i) => [i.kind, i.why])).toEqual([['freq', 'a banda "2om" não existe (é 20m)']]);
  expect(bandFix(q, q)?.band).toBe('20m');
  expect(checkLog([Q('K1ABC', { band: '8m', dxcc: 291 }), Q('W1AW', { dxcc: 291 })], { now })).toEqual([]);
});

describe('navegador', () => {
  it('07: número de QSO apagado de vez não volta, nem o histórico dele', async () => {
    const s = await openStore();
    const a = await s.add(Q('K1ABC'));
    await s.update({ ...a, comment: 'x' });
    await s.remove(a.id!);
    await s.emptyTrash();
    const b = await s.add(Q('W1AW'));
    expect(b.id).toBeGreaterThan(a.id!);
    expect([await s.history(b.id!), await s.history(a.id!)]).toEqual([[], []]);
  });
  it.each(['updateMany', 'removeMany', 'importMany'] as const)('08: %s é tudo ou nada', async (op) => {
    const s = (await openStore()) as any;
    const a = await s.add(Q('K1ABC'));
    const b = await s.add(Q('W1AW'));
    const before = new Map(h.map);
    let n = 0;
    h.fail = (k) => k === 'zululog.qsos' && ++n === 2;
    const list = [{ ...a, comment: '1' }, { ...b, comment: '2' }];
    await expect(op === 'removeMany' ? s.removeMany([a.id, b.id]) : op === 'updateMany' ? s.updateMany(list) : s.importMany(list, [Q('N1MM')])).rejects.toThrow('sem espaço');
    h.fail = () => false;
    expect([...h.map].sort()).toEqual([...before].sort());
  });
});

describe('09: nome de fábrica', () => {
  const st = {} as Station;
  const as = async (l: string) => {
    vi.resetModules();
    h.map.set('zululog.lang', l);
    return { p: await import('./profiles'), c: await import('./cwmacro') };
  };
  it('PT → EN → ES → PT com "Principal" e "Main"', async () => {
    let raw = JSON.stringify({ active: 'a', list: [{ id: 'a', name: 'Principal', station: st }, { id: 'b', name: 'Main', station: st }] });
    for (const l of ['en', 'es', 'pt']) {
      const s = (await as(l)).p.loadProfiles(raw, st);
      expect(s.list.map((x) => x.name)).toEqual(['Principal', 'Main']);
      raw = JSON.stringify(s);
    }
  });
  it('um perfil só acompanha o idioma, até alguém dar nome a ele', async () => {
    const { p } = await as('en');
    const s = p.loadProfiles(JSON.stringify({ active: 'a', list: [{ id: 'a', name: 'Principal', station: st }] }), st);
    expect(s.list[0].name).toBe('Main');
    expect((await as('pt')).p.loadProfiles(JSON.stringify(s), st).list[0].name).toBe('Principal');
    const own = p.updateProfile(p.updateProfile(s, 'a', { name: 'Casa' }), 'a', { name: 'Main' });
    expect((await as('pt')).p.loadProfiles(JSON.stringify(own), st).list[0].name).toBe('Main');
  });
  it('memória de CW que o operador escreveu fica', async () => {
    const { c } = await as('pt');
    expect(c.localMemories([{}, { label: 'Exchange', std: false }, {}, { label: 'My call' }]).map((m) => m.label).slice(0, 4)).toEqual(['CQ', 'Exchange', 'TU 73', 'My call']);
  });
});

describe('10: singular', () => {
  const say = async (l: string, k: string, ...a: unknown[]) => {
    vi.resetModules();
    h.map.set('zululog.lang', l);
    return (await import('./i18n')).t(k, ...a);
  };
  it.each([
    ['pt', '{0} QSOs excluídos (estão na lixeira e no backup)', '1 QSO excluído (está na lixeira e no backup)'],
    ['en', '{0} QSOs excluídos (estão na lixeira e no backup)', '1 QSO deleted (it is in the trash and in the backup)'],
    ['es', '{0} QSOs excluídos (estão na lixeira e no backup)', '1 QSO borrado (está en la papelera y en la copia)'],
    ['pt', '{0} QSOs da rodada gravados', '1 QSO da rodada gravado'],
    ['es', '{0} QSOs da rodada gravados', '1 QSO de la rueda guardado'],
    ['en', '{0} linhas com erro continuam no texto: corrija e grave de novo.', '1 line with errors is still in the text: fix it and save again.'],
    ['es', '{0} linhas com erro continuam no texto: corrija e grave de novo.', '1 línea con error sigue en el texto: corríjala y guarde de nuevo.'],
  ])('%s: %s', async (l, k, want) => expect(await say(l, k, 1)).toBe(want));
  it('0 e 2 no plural; cada contagem com o seu número', async () => {
    const k = '{0} QSOs excluídos (estão na lixeira e no backup)';
    expect([await say('pt', k, 0), await say('pt', k, 2)]).toEqual([k.replace('{0}', '0'), k.replace('{0}', '2')]);
    const two = 'Há {0} linhas com erro, que ficam de fora. Gravar os outros {1} QSOs?';
    expect(await say('en', two, 1, 3)).toBe('There is 1 line with errors, which is left out. Log the other 3 QSOs?');
    expect(await say('en', two, 2, 3)).toBe(two && (en as any)[two].replace('{0}', '2').replace('{1}', '3'));
  });
  it('one.json: chave que existe, três idiomas e os mesmos {0}, {1}…', () => {
    const vars = (s: string) => [...new Set(s.match(/\{\d\}/g))].sort().join();
    for (const [k, v] of Object.entries(one as Record<string, any>)) {
      expect(k in en && k in es, k).toBe(true);
      for (const l of ['pt', 'en', 'es']) expect(vars(v[l]), `${l} ${k}`).toBe(vars(k));
      expect(k).toContain(`{${v.arg}}`);
    }
  });
});
