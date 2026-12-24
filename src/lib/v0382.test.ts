// @ts-nocheck: os testes entram em campos privados
/** 0.38.2: correções da auditoria externa da 0.38.1. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const h = vi.hoisted(() => ({ poll: undefined as any, http: '', resume: null as any, open: undefined as any, saved: [] as any[], file: '' }));
vi.mock('./store', async (orig) => ({
  ...(await orig<typeof import('./store')>()),
  isTauri: () => true,
  openStore: async () => {
    await h.open;
    return { kind: 'sqlite', skipped: [], all: async () => [], add: async (q: any) => (h.saved.push(q), { ...q, id: h.saved.length }), importMany: async (_c: any, f: any) => (h.saved.push(...f), f) };
  },
}));
vi.mock('./fileio', async (orig) => ({ ...(await orig<any>()), pickTextFile: async () => ({ name: 'x.adi', text: h.file }) }));
vi.mock('@tauri-apps/api/core', () => ({
  invoke: async (c: string) => (c === 'fldigi_poll' ? await new Promise((r) => (h.poll = r)) : c === 'links_start' ? [] : c === 'backup_resume' ? h.resume : undefined),
}));
vi.mock('@tauri-apps/api/event', () => ({ listen: async () => () => undefined }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async () => new Response(h.http, { status: 200 }) }));

import { importPlan } from './adif';
import { app } from './app.svelte';
import { autosync } from './autosync.svelte';
import { parseCsv } from './importers';
import { links } from './links.svelte';
import { singular } from './plural';
import { matchConfirmation } from './qsl';
import { qsl } from './qslsync.svelte';
import { awardReportCsv } from './reports';
import { rig } from './rig.svelte';
import { rigPanel } from './rigpanel.svelte';

const Q = (s: string, x = {}): any => ({ call: 'K1ABC', start: `2026-12-10T${s}Z`, band: '20m', mode: 'SSB', extra: {}, ...x });
beforeEach(() => vi.restoreAllMocks());

describe('A01: dois do mesmo minuto na importação', () => {
  const sum = (log: any[], inc: any[]) => {
    const p = importPlan(log, inc);
    return [p.fresh.length, p.dups, p.near.map((q) => q.start.slice(17, 19))];
  };
  it('segundos diferentes no mesmo arquivo: avisa, não esconde', () => {
    expect(sum([], [Q('12:00:05'), Q('12:00:45')])).toEqual([1, 0, ['45']]);
    // o que é igual ao do log é o repetido, seja qual for a ordem
    expect(sum([Q('12:00:05')], [Q('12:00:45'), Q('12:00:05')])).toEqual([0, 1, ['45']]);
  });
  it('o mesmo contato continua repetido, sem aviso', () => {
    expect(sum([], [Q('12:00:05'), Q('12:00:05')])).toEqual([1, 1, []]);
    expect(sum([], [Q('12:00:00'), Q('12:00:45')])).toEqual([1, 1, []]);
    // outro programa anota outro segundo: um para um, é o mesmo
    expect(sum([Q('12:00:05')], [Q('12:00:09')])).toEqual([0, 1, []]);
  });
  it('o satélite entra e o aviso continua certo', () => {
    const p = importPlan([Q('12:00:05', { id: 1 })], [Q('12:00:05', { extra: { PROP_MODE: 'SAT', SAT_NAME: 'SO-50' } }), Q('12:00:45')]);
    expect([p.sat.length, p.near.length]).toEqual([1, 1]);
  });
  it('a tela diz qual ficou de fora, e que o arquivo está cortado', async () => {
    const rec = (t: string) => `<CALL:5>K1ABC<QSO_DATE:8>20261210<TIME_ON:6>${t}<BAND:3>20M<MODE:3>SSB<EOR>\n`;
    h.file = `<EOH>\n${rec('120005')}${rec('120045')}<CALL:5>K2ABC<QSO_DATE:8>2026`;
    app.store = { all: async () => [], importMany: async (_c: any, f: any) => f };
    app.log = [];
    const s = vi.spyOn(app, 'notify').mockReturnValue(undefined);
    await app.importAdif();
    expect(s.mock.calls.at(-1)?.[0]).toContain('K1ABC 2026-12-10 12:00:45');
    expect(s.mock.calls.at(-1)?.[0]).toContain('termina no meio de um QSO');
  });
});

it('A09: confirmação sem segundos não escolhe entre dois do minuto', () => {
  const C = (s: string): any => ({ call: 'K1ABC', start: `2026-12-10T${s}Z`, band: '20m', mode: 'SSB', fields: {} });
  const log = [Q('12:00:05', { id: 1 }), Q('12:00:45', { id: 2 })];
  expect(matchConfirmation(log, C('12:00:00'))).toBe('ambiguous');
  expect(matchConfirmation(log, C('12:00:45'))).toBe(log[1]);
  expect(matchConfirmation([log[0]], C('12:00:00'))).toBe(log[0]);
  expect(matchConfirmation([log[0], { ...log[0], id: 3 }], C('12:00:00'))).toBe(log[0]);
});

it('A02: o que não é hora fica de fora, com a linha dita', () => {
  const time = (v: string) => {
    const r = parseCsv(`call;date;time;band;mode\nK1ABC;10/12/2026;${v};20m;SSB\n`);
    return r.records[0]?.TIME_ON ?? r.badTimes.concat(r.badZones)[0];
  };
  expect(['abc1234', 'garbage 12:34', '12:3x', '1234x', '12:34:5'].map(time)).toEqual(['abc1234', 'garbage 12:34', '12:3x', '1234x', '12:34:5'].map((v) => `K1ABC ${v}`));
  expect(['945', '1345', '13:45', '13:45:07', '134507', '1:45 PM', '12h34', '12.34', '12 34', "'1234", '13:45Z', '13:45:07.123', '10:45-03:00'].map(time)).toEqual([
    '094500', '134500', '134500', '134507', '134507', '134500', '123400', '123400', '123400', '123400', '134500', '134507', '134500',
  ]);
});

it('A03: texto com cara de fórmula continua texto na planilha', () => {
  const cell = (label: string) => awardReportCsv([{ label, key: 'X', qso: Q('12:00:00'), confirmed: true, via: 'LoTW' } as any]).split('\r\n')[1].split(';')[0];
  expect(['=1+1', ' =1+1', '+1', '-1', '@A1', 'Brazil', 'SA-016'].map(cell)).toEqual(["'=1+1", "' =1+1", "'+1", "'-1", "'@A1", 'Brazil', 'SA-016']);
});

it('A04: resposta incompleta do Club Log não marca nem some com ninguém', async () => {
  Object.assign(qsl.cfg, { clublogToken: 'cl_abc123', clublogStop: '', clublogWait: 0 });
  app.station.call = 'PR8EP';
  app.log = [Q('12:00:00', { id: 1 }), Q('13:00:00', { id: 2 })];
  const mark = vi.spyOn(qsl, 'markSent').mockResolvedValue(undefined);
  for (const body of ['{"results":[{"status":"created","qsoid":1}]}', '{}', 'lixo']) {
    h.http = body;
    await qsl.uploadClublog();
    expect([qsl.log[0].kind, qsl.log[0].text]).toEqual(['erro', expect.stringContaining('2 sem resposta clara')]);
  }
  expect(mark).not.toHaveBeenCalled();
  h.http = '{"results":[{"status":"created","qsoid":1},{"status":"duplicate","qsoid":2}]}';
  await qsl.uploadClublog();
  expect([qsl.log[0].kind, mark.mock.calls[0][0].length]).toEqual(['ok', 2]);
});

it('A06: resposta atrasada do FLDigi não volta depois de desligar', async () => {
  links.cfg.fldigi = true;
  await links.apply();
  const reply = { call: 'W1AW', freq_hz: 14_070_000, modem: 'BPSK31', name: '' };
  const run = async (between: () => Promise<void>) => {
    h.poll = undefined;
    const p = links.pollFldigi();
    await vi.waitFor(() => expect(h.poll).toBeTruthy());
    await between();
    h.poll(reply);
    await p;
    return [links.fldigi.ok, app.draft.call];
  };
  expect(await run(async () => ((links.cfg.fldigi = false), links.apply()))).toEqual([false, '']);
  links.cfg.fldigi = true;
  expect(await run(async () => ((links.cfg.fldigiHost = '10.0.0.2'), links.apply()))).toEqual([false, '']);
  expect(await run(async () => undefined)).toEqual([true, 'W1AW']);
  links.cfg.fldigi = false;
  await links.apply();
});

it('A07: serviço desligado enquanto espera a vez não envia nem busca', async () => {
  vi.useFakeTimers();
  vi.spyOn(qsl, 'ready').mockReturnValue(true);
  vi.spyOn(qsl, 'pending').mockReturnValue([Q('12:00:00')]);
  const up = vi.spyOn(qsl, 'upload').mockResolvedValue(undefined);
  const down = vi.spyOn(qsl, 'downloadQrz').mockResolvedValue(undefined);
  const go = async (off: boolean) => {
    autosync.cfg = { ...autosync.cfg, since: '', onSave: ['qrz', 'eqsl'], every: ['qrz'], down: ['qrz'], lastUp: 0, lastDown: 0 };
    qsl.busy = 'lotw-up';
    autosync.qsoAdded(Q('12:00:00'));
    await vi.advanceTimersByTimeAsync(25_000);
    void autosync.tick();
    if (off) Object.assign(autosync.cfg, { onSave: ['eqsl'], every: [], down: [] });
    qsl.busy = '';
    await vi.advanceTimersByTimeAsync(10_000);
    const r = [up.mock.calls.map((c) => c[0]), down.mock.calls.length];
    up.mockClear();
    down.mockClear();
    return r;
  };
  expect(await go(true)).toEqual([['eqsl'], 0]);
  expect(await go(false)).toEqual([['qrz', 'eqsl', 'qrz'], 1]);
  vi.useRealTimers();
});

it('A08: 1 minuto nas três línguas', () => {
  const s = (l: any, x: string, n: number) => singular(x, l, () => n === 1);
  for (const [l, many, one] of [['pt', 'mais de {0} minutos sem parar', 'mais de {0} minuto sem parar'], ['en', 'more than {0} minutes without', 'more than {0} minute without'], ['es', 'más de {0} minutos sin parar', 'más de {0} minuto sin parar']])
    expect([1, 2, 0].map((n) => s(l, many, n))).toEqual([one, many, many]);
});

it('A10: botão que não faz nada neste modo não acende, e diz por quê', async () => {
  const b = { id: '1', name: 'CW', set: { width: 500 } };
  const err = vi.fn();
  rigPanel.onError = err;
  rig.live.mode = 'FM';
  expect([rigPanel.isOn(b), await rigPanel.press(b)]).toEqual([false, false]);
  expect(err.mock.calls[0][0]).toContain('FM');
  // com outro ajuste que vale em FM, continua valendo
  rigPanel.values = { nb: 1 };
  expect([rigPanel.isOn({ ...b, set: { width: 500, nb: 1 } }), rigPanel.isOn({ ...b, set: { nb: 0 } })]).toEqual([true, false]);
});

describe('abertura do log', () => {
  it('E05: QSO que chega antes de o log abrir espera e é gravado', async () => {
    let ok = () => {};
    h.open = new Promise<void>((r) => (ok = r));
    h.saved = [];
    app.store = undefined;
    app.log = [];
    const s = vi.spyOn(app, 'notify').mockReturnValue(undefined);
    void app.init().catch(() => undefined);
    app.queueExternal('N1MM', '<EOH><CALL:5>K9XYZ<QSO_DATE:8>20261210<TIME_ON:6>120005<BAND:3>20M<MODE:2>CW<EOR>');
    await new Promise((r) => setTimeout(r, 30));
    expect(h.saved).toEqual([]);
    ok();
    await vi.waitFor(() => expect(h.saved.map((q) => q.call)).toEqual(['K9XYZ']));
    expect(s.mock.calls.filter((c) => c[1] === 'erro' && /gravar o QSO/.test(c[0]))).toEqual([]);
  });
  it('E01: volta de backup interrompida é terminada antes de abrir, e a tela diz', async () => {
    const s = vi.spyOn(app, 'notify').mockReturnValue(undefined);
    h.resume = { done: false, old: 'zululog-antes-de-voltar-x.db' };
    await app.resumeRestore();
    expect(s.mock.calls[0][0]).toContain('interrompida');
    h.resume = { done: true, old: 'zululog-antes-de-voltar-x.db' };
    const behind = vi.spyOn(app, 'onLogBehind').mockReturnValue(undefined);
    await app.resumeRestore();
    expect(behind).toHaveBeenCalled();
    h.resume = null;
    localStorage.removeItem('zululog.backup.voltou');
  });
});
