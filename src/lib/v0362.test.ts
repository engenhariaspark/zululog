/** 0.36.2: correções da auditoria da 0.36.1 (R01–R03, P04–P06, N01–N05, S04, S07, S08). As do rádio (S01–S03, S05, S06) estão no rig.rs e no rigshare.rs. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso, Station } from './types';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const h = vi.hoisted(() => ({ calls: [] as [string, any][], fail: {} as Record<string, string>, ret: {} as Record<string, unknown> }));
vi.mock('./native', () => ({
  invoke: async (c: string, a: any) => {
    h.calls.push([c, a]);
    if (h.fail[c]) throw h.fail[c];
    return h.ret[c];
  },
  listen: async () => () => {},
}));
vi.mock('./store', async (o) => ({ ...(await o<object>()), isTauri: () => true, closeLogFile: async () => {} }));

import { app } from './app.svelte';
import { db } from './net.svelte';
import { prefs } from './prefs.svelte';
import { entryExtra, typedMhz } from './qsoentry';
import { rig } from './rig.svelte';
import { emptyStation } from './settings';
import { voice } from './voice.svelte';

const inner = app as any;
const S = (call: string): Station => ({ ...emptyStation, call });
let n = 0;
beforeEach(() => {
  h.calls = [];
  h.fail = {};
  h.ret = { backup_prune: [] };
  inner.store = { add: async (q: Qso) => ({ ...q, id: ++n }), update: async () => undefined };
  app.dbOpen = true;
  app.log = [];
  app.parked = [];
  app.station = S('PR8EP');
  app.clearDraft();
  app.setCall('');
  app.draft.comment = '';
  app.toast = null;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
const type = (call: string, comment: string) => {
  app.setCall(call);
  app.draft.comment = comment;
};
const draft = () => [app.draft.call, app.draft.comment];

describe('R01 e R02: o rascunho é de quem o escreveu', () => {
  it('limpou e digitou o mesmo indicativo à mão: o WSJT-X não troca mais', () => {
    inner.wsjtxDx('W1AW', 'FN31');
    app.clearDraft();
    app.setCall('');
    type('W1AW', 'novo QSO manual');
    inner.wsjtxDx('K1ABC', 'FN42');
    expect(draft()).toEqual(['W1AW', 'novo QSO manual']);
  });
  it('o que o WSJT-X pôs continua acompanhando o WSJT-X', () => {
    inner.wsjtxDx('W1AW', 'FN31');
    inner.wsjtxDx('K1ABC', 'FN42');
    expect(app.draft.call).toBe('K1ABC');
  });
  const adif = '<CALL:4>W1AW<QSO_DATE:8>20261223<TIME_ON:6>120000<BAND:3>20m<MODE:3>FT8<STATION_CALLSIGN:7>PR8EP/P<EOR>';
  it('QSO do N1MM com o mesmo indicativo não apaga o do WSJT-X; o do próprio WSJT-X apaga', async () => {
    inner.wsjtxDx('W1AW', 'FN31');
    app.draft.comment = 'rascunho local';
    await inner.logFromWsjtx(adif, null, 'N1MM');
    expect([app.log.length, ...draft()]).toEqual([1, 'W1AW', 'rascunho local']);
    await inner.logFromWsjtx(adif.replace('120000', '130000'), null, 'WSJT-X');
    expect([app.log.length, app.draft.call]).toEqual([2, '']);
  });
});

it('R03, P05 e P06: frequências fora do mundo real e banda de RX pela frequência', () => {
  for (const f of ['1e308', '0.00000001', '1e13', '0', '-7']) expect(typedMhz(f), f).toBeNull();
  expect([typedMhz('14074'), typedMhz('14,074'), typedMhz('241000'), typedMhz('10489.6'), typedMhz('')]).toEqual([14.074, 14.074, 241000, 10489.6, undefined]);
  expect(entryExtra('', '145.9', '70cm')).toEqual({ FREQ_RX: '145.9', BAND_RX: '2m' });
  expect(entryExtra('', '', '70cm')).toEqual({ BAND_RX: '70cm' });
});

describe('N01 e N02: nada some da espera', () => {
  it('espera acima do limite: trocar não perde o que está na entrada', () => {
    for (const c of ['A1A', 'B1B', 'C1C', 'D1D', 'E1E', 'F1F']) {
      type(c, c);
      expect(app.park('')).toBe(true);
    }
    app.parked = [...app.parked, { ...app.parked[0], id: 999, draft: { ...app.parked[0].draft, call: 'G1G' } }];
    type('W1AW', 'em andamento');
    app.unpark('A1A', '2026-12-23T12:00:00Z');
    expect(app.draft.call).toBe('A1A');
    expect(app.parked).toHaveLength(7);
    expect(app.parked.find((p) => p.draft.call === 'W1AW')).toMatchObject({ startedAt: '2026-12-23T12:00:00Z', draft: { comment: 'em andamento' } });
  });
  it('gravação que falhou não troca o que já estava na espera, e cada um volta pelo seu botão', async () => {
    type('W1AW', 'casa');
    app.park('');
    inner.store.add = async () => {
      throw new Error('disco cheio');
    };
    type('W1AW', 'portátil');
    app.draftStation = S('PR8EP/P');
    const r = app.saveDraft({ call: 'W1AW', start: '2026-12-23T12:00:00Z', band: '20m', mode: 'SSB', extra: {} } as Qso, '', () => {});
    app.setCall('K1ABC');
    expect((await r)?.back).toBe('espera');
    expect(app.parked.map((p) => p.draft.comment)).toEqual(['casa', 'portátil']);
    app.setCall('');
    app.unpark(app.parked[1], '');
    expect(app.draft.comment).toBe('portátil');
    app.dropParked(app.parked[0]);
    expect(app.parked).toEqual([]);
  });
});

it('N03: QSO incompleto avisa mesmo com outro contato igual há pouco', async () => {
  vi.useFakeTimers();
  vi.setSystemTime('2026-12-23T12:01:00Z');
  const warn = vi.spyOn(app, 'notify');
  const had = { id: 1, call: 'W1AW', start: '2026-12-23T12:00:30Z', band: '20m', mode: 'FT8', extra: {} };
  const raw = { dxCall: 'W1AW', timeOn: '2026-12-23T12:01:00Z', mode: 'FT8', myCall: 'PR8EP/P' };
  app.log = [{ ...had, stationCall: 'PR8EP' } as Qso];
  await inner.logFromWsjtx(null, raw);
  vi.advanceTimersByTime(6000);
  expect(warn).toHaveBeenCalledTimes(1);
  // o ADIF chegou e entrou no log: sem aviso
  app.log = [{ ...had, stationCall: 'PR8EP/P' } as Qso];
  await inner.logFromWsjtx(null, raw);
  vi.advanceTimersByTime(6000);
  expect(warn).toHaveBeenCalledTimes(1);
});

describe('N04 e S02: a tecla de PTT', () => {
  const sent = () => h.calls.filter((c) => c[0] === 'rig_ptt').map(([, a]) => `${a.key ? 'tecla' : 'voz'} ${a.on ? 'ON' : 'OFF'}`);
  const K = (key: string) => ({ key, code: key, preventDefault() {} }) as unknown as KeyboardEvent;
  const settle = async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  };
  beforeEach(() => {
    rig.live = { ...rig.live, connected: true };
    voice.cfg.ptt = 'cat';
    prefs.cfg = { ...prefs.cfg, pttKey: 'F12', pttToggle: false };
  });
  it('trocada com ela presa: soltar a antiga ainda solta', async () => {
    prefs.keydown(K('F12'));
    await settle();
    prefs.cfg.pttKey = 'Pause';
    expect(prefs.keyup(K('F12'))).toBe(true);
    await settle();
    expect([sent(), prefs.tx]).toEqual([['tecla ON', 'tecla OFF'], false]);
  });
  it('salvar outra tecla (ou outro modo) para de transmitir', async () => {
    prefs.cfg.pttToggle = true;
    prefs.keydown(K('F12'));
    await settle();
    prefs.keyup(K('F12'));
    prefs.save({ ...prefs.cfg });
    await settle();
    expect(sent()).toEqual(['tecla ON']);
    prefs.save({ ...prefs.cfg, pttKey: 'Pause' });
    await settle();
    expect([sent(), prefs.tx]).toEqual([['tecla ON', 'tecla OFF'], false]);
  });
  it('a voz se identifica como voz', async () => {
    await (voice as any).ptt(true);
    await (voice as any).ptt(false);
    expect(sent()).toEqual(['voz ON', 'voz OFF']);
  });
});

it('N05: duas voltas de backup presas, uma de cada log', async () => {
  const back = () => h.calls.filter((c) => c[0] === 'backup_put_back').map(([, a]) => a);
  for (const f of ['A.db', 'B.db']) {
    app.logFile = f;
    h.fail.backup_restore = `LOG-FORA-DO-LUGAR:antes-${f}|em uso`;
    await app.restoreBackup('x.db');
  }
  h.fail = {};
  app.logFile = 'A.db';
  await inner.unstick();
  await inner.unstick();
  app.logFile = 'B.db';
  await inner.unstick();
  expect(back()).toEqual([{ path: 'A.db', old: 'antes-A.db' }, { path: 'B.db', old: 'antes-B.db' }]);
  // anotação da 0.36.1, de um só
  localStorage.setItem('zululog.backup.preso', JSON.stringify({ file: '', old: 'antiga.db' }));
  app.logFile = '';
  await inner.unstick();
  expect(back()[2]).toEqual({ path: null, old: 'antiga.db' });
  expect(localStorage.getItem('zululog.backup.preso')).toBeNull();
});

describe('backup: P04, S07 e S08', () => {
  const made: string[] = [];
  const copy = async (p: string) => void made.push(p);
  beforeEach(() => {
    made.length = 0;
    db.defaultDir = 'C:\\b';
    db.cfg = { auto: true, dir: '', keep: 2, last: '' };
    inner.backupRetry = 0;
    inner.backupWarned = '';
    vi.useFakeTimers();
    vi.setSystemTime('2026-12-23T12:00:00Z');
  });
  it('duas cópias no mesmo segundo têm nomes diferentes', async () => {
    await Promise.all([db.backupNow(copy), db.backupNow(copy), db.backupNow(copy, true)]);
    expect(new Set(made).size).toBe(3);
  });
  it('antigos que não saem e pasta ilegível avisam, sem desfazer a cópia', async () => {
    h.ret.backup_prune = ['a', 'b', 'c', 'antes-a'].map((x) => ({ name: `zululog-${x}.db`, path: x, size: 1, modified: 1 }));
    await db.backupNow(copy);
    expect(db.pruneError).toContain('1');
    h.fail.backup_prune = 'acesso negado';
    expect(await db.backupNow(copy)).toBe(made[1]);
    expect(db.pruneError).toBe('acesso negado');
    h.fail = {};
    h.ret.backup_prune = [];
    await db.backupNow(copy);
    expect(db.pruneError).toBe('');
  });
  it('um por dia com o programa aberto; se falhar, tenta de novo em uma hora e avisa uma vez', async () => {
    inner.store.backupTo = copy;
    await inner.dailyBackup();
    await inner.dailyBackup();
    expect(made).toHaveLength(1);
    vi.setSystemTime('2026-12-24T00:05:00Z');
    const warn = vi.spyOn(app, 'notify');
    inner.store.backupTo = async () => {
      throw new Error('disco cheio');
    };
    await inner.dailyBackup();
    vi.setSystemTime('2026-12-24T01:10:00Z');
    await inner.dailyBackup();
    expect(warn).toHaveBeenCalledTimes(1);
    inner.store.backupTo = copy;
    await inner.dailyBackup();
    expect(made).toHaveLength(1);
    vi.setSystemTime('2026-12-24T02:15:00Z');
    await inner.dailyBackup();
    expect(made).toHaveLength(2);
  });
});

it('S04: o rádio aceitou a ordem e não saiu do lugar', async () => {
  vi.useFakeTimers();
  const stuck: number[][] = [];
  rig.onFreqStuck = (a, b) => void stuck.push([a, b]);
  rig.live = { ...rig.live, connected: true, freqHz: 7_074_000 };
  await rig.setFreq(14_074_000);
  await vi.advanceTimersByTimeAsync(20_000);
  expect(stuck).toEqual([[14_074_000, 7_074_000]]);
  await rig.setFreq(14_074_000);
  rig.live = { ...rig.live, freqHz: 14_074_000 };
  await vi.advanceTimersByTimeAsync(20_000);
  expect(stuck).toHaveLength(1);
});
