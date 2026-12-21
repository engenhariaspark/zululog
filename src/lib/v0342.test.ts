/** 0.34.2: o que a auditoria 0.34.1 apontou, nos casos em volta dos nove testes dela (audit0341external.test.ts). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Qso } from './types';
import type { SpotItem } from './spots';

const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
  return { calls: [] as string[] };
});
vi.mock('./store', async (original) => ({ ...(await original<typeof import('./store')>()), isTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string) => void h.calls.push(c) }));
vi.mock('./decodes.svelte', () => ({ beep: () => undefined, flash: async () => undefined, decodes: {} }));

import { app } from './app.svelte';
import { rig, newProfile, type RigKind, type WsjtxStatus } from './rig.svelte';
import { kmlStations } from './kml';
import { readRows, validStart } from './store';
import { recordToQso } from './adif';

const ws = (x: Partial<WsjtxStatus> = {}): WsjtxStatus => ({ id: 'WSJT-X', dialHz: 21_074_000, mode: 'FT8', dxCall: '', dxGrid: '', deCall: 'PR8EP', transmitting: false, ...x });
const Q = (x: Partial<Qso> = {}): Qso => ({ call: 'K1ABC', start: '2026-12-18T12:00:00Z', band: '20m', mode: 'FT8', extra: {}, ...x });
const spot: SpotItem = { call: 'K1XYZ', band: '20m', mode: 'CW', freqKhz: 14025, at: 0, time: '', comment: '', spotter: 'PR8EP' };
const tick = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

async function start(kind: RigKind) {
  rig.rigs = { profiles: [{ ...newProfile({ label: 'Radio', kind, baud: 38400, hint: '' }), id: 'r1', port: 'COM3' }], active: 'r1' };
  await rig.applyRig();
  h.calls.length = 0;
}
type Inner = { store: unknown; logFromWsjtx(a: string | null, r: Record<string, unknown> | null): Promise<void> };
const inner = app as unknown as Inner;
const raw = (x: Record<string, unknown> = {}) => ({ dxCall: 'K1ABC', timeOn: '2026-12-18T12:00:00Z', txFreqHz: 14_074_000, mode: 'FT8', myCall: 'PR8EP', ...x });

beforeEach(async () => {
  rig.wsjtxGone('WSJT-X');
  rig.wsjtxGone('JTDX');
  await start('yaesu');
  app.log = [];
  app.station = { ...app.station, call: 'PR8EP', txPwr: 100, grid: 'GI75SU' };
  let id = 0;
  inner.store = { add: async (q: Qso) => ({ ...q, id: ++id }), update: async () => undefined };
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('WSJT-X e rádio (A01–A04)', () => {
  it('A01: o perfil WSJT-X também aproveita o status de uma janela que só falou antes', async () => {
    rig.wsjtxStatus(ws({ dialHz: 7_074_000 }));
    await start('wsjtx');
    expect(rig.live).toMatchObject({ connected: true, freqHz: 7_074_000 });
    rig.wsjtxGone('WSJT-X');
    await start('wsjtx');
    expect(rig.live.connected).toBe(false);
  });

  it('A02: o rádio volta a "conectado" assim que vier uma frequência válida', async () => {
    await start('wsjtx');
    rig.wsjtxStatus(ws({ dialHz: 0 }));
    expect(rig.wsjtx).not.toBeNull(); // o programa está aberto...
    expect(rig.live).toMatchObject({ connected: false, freqHz: 0 }); // ...mas sem frequência
    rig.wsjtxStatus(ws({ dialHz: Number.NaN }));
    expect(rig.live.connected).toBe(false);
    rig.wsjtxStatus(ws());
    expect(rig.live).toMatchObject({ connected: true, freqHz: 21_074_000 });
  });

  it('A03: cada janela fica com a sua frequência; janela sem status fica sem', () => {
    rig.wsjtxStatus(ws());
    rig.wsjtxStatus(ws({ id: 'JTDX', dialHz: 7_074_000 }));
    expect(rig.wsjtxOf('WSJT-X')?.dialHz).toBe(21_074_000);
    expect(rig.wsjtxOf('JTDX')?.dialHz).toBe(7_074_000);
    expect(rig.wsjtxOf('outra')).toBeNull();
    expect(rig.otherWsjtx('WSJT-X')).toBe(true);
    rig.wsjtxGone('JTDX');
    expect(rig.otherWsjtx('WSJT-X')).toBe(false);
  });

  it('A04: só com o sinal de vida, o CAT não volta enquanto o WSJT-X continua aberto', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await rig.releasePort();
    for (let i = 0; i < 4; i++) {
      rig.wsjtxAlive('WSJT-X');
      vi.setSystemTime(Date.now() + 11_000);
      await rig.checkStandby();
      expect(rig.standby).toBe('manual');
    }
    expect(h.calls).not.toContain('rig_connect');
  });

  it('A04: aberto antes de soltar a porta, só com sinal de vida: fechou, o CAT volta', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    rig.wsjtxAlive('WSJT-X');
    await rig.releasePort();
    rig.wsjtxGone('WSJT-X');
    vi.setSystemTime(Date.now() + 11_000);
    await rig.checkStandby();
    expect(rig.standby).toBe('none');
    expect(h.calls).toContain('rig_connect');
  });
});

describe('clique no DX Cluster (A05)', () => {
  it('frequência aceita: o modo vai depois dela', async () => {
    const order: string[] = [];
    vi.spyOn(rig, 'setFreq').mockImplementation(async () => (order.push('freq'), true));
    const m = vi.spyOn(rig, 'setMode').mockImplementation(async () => (order.push('modo'), true));
    rig.spotMode = true;
    app.takeSpot(spot);
    await tick();
    expect(m).toHaveBeenCalledWith('CW');
    expect(order).toEqual(['freq', 'modo']);
  });

  it('frequência recusada: avisa e não mexe no modo', async () => {
    vi.spyOn(rig, 'setFreq').mockResolvedValue(false);
    const m = vi.spyOn(rig, 'setMode').mockResolvedValue(true);
    rig.spotMode = true;
    app.takeSpot(spot);
    await tick();
    expect(m).not.toHaveBeenCalled();
    expect(app.toast).toMatchObject({ kind: 'erro' });
    expect(app.toast?.text).toContain('14025');
  });

  it('sem rádio (undefined): não manda modo nem avisa erro', async () => {
    app.toast = null;
    vi.spyOn(rig, 'setFreq').mockResolvedValue(undefined);
    const m = vi.spyOn(rig, 'setMode').mockResolvedValue(true);
    rig.spotMode = true;
    app.takeSpot(spot);
    await tick();
    expect(m).not.toHaveBeenCalled();
    expect(app.toast).toBeNull();
  });

  it('cliques seguidos: o modo do primeiro não chega depois da frequência do segundo', async () => {
    const order: string[] = [];
    let solta!: () => void;
    const primeira = new Promise<void>((r) => (solta = r));
    let n = 0;
    vi.spyOn(rig, 'setFreq').mockImplementation(async (hz) => {
      order.push(`freq ${hz}`);
      if (n++ === 0) await primeira;
      return true;
    });
    vi.spyOn(rig, 'setMode').mockImplementation(async (md) => (order.push(`modo ${md}`), true));
    rig.spotMode = true;
    app.takeSpot(spot);
    app.takeSpot({ ...spot, freqKhz: 7074, band: '40m', mode: 'FT8' });
    await tick();
    solta();
    await tick();
    await tick();
    expect(order).toEqual(['freq 14025000', 'modo CW', 'freq 7074000', 'modo DATA-U']);
  });
});

describe('potência do QSO do WSJT-X (A08)', () => {
  it.each([['5W', 5], ['0.5', 0.5], ['500 mW', 0.5], ['100', 100], ['1,5 kW', 1500]])('"%s" vira %s W', async (txt, w) => {
    await inner.logFromWsjtx(null, raw({ txPower: txt }));
    expect(app.log[0].txPwr).toBe(w);
  });

  it('sem potência: vale a da estação; texto que não é número fica guardado como veio', async () => {
    await inner.logFromWsjtx(null, raw());
    expect(app.log[0].txPwr).toBe(100);
    await inner.logFromWsjtx(null, raw({ dxCall: 'K2XYZ', txPower: 'QRP' }));
    expect(app.log[1]).toMatchObject({ txPwr: 100, extra: expect.objectContaining({ APP_ZULULOG_TX_PWR: 'QRP' }) });
  });

  it('o ADIF que chega em seguida corrige a potência que veio da estação, mas não a que o WSJT-X mandou', async () => {
    const adif = (pwr: string) =>
      `<CALL:5>K1ABC<QSO_DATE:8>20261218<TIME_ON:6>120000<BAND:3>20m<MODE:3>FT8<FREQ:9>14.074000<TX_PWR:${pwr.length}>${pwr}<EOR>`;
    await inner.logFromWsjtx(null, raw({ txPower: 'QRP' }));
    expect(app.log[0].txPwr).toBe(100);
    await inner.logFromWsjtx(adif('5'), null);
    expect(app.log).toHaveLength(1);
    expect(app.log[0].txPwr).toBe(5);

    app.log = [];
    await inner.logFromWsjtx(null, raw({ dxCall: 'K1ABC', txPower: '10' }));
    await inner.logFromWsjtx(adif('50'), null);
    expect(app.log[0].txPwr).toBe(10);
  });
});

describe('KML, banco e ADIF (A06, A07, A09)', () => {
  it('A06: indicativo sem grid nem país fica fora do mapa; país sem grid entra pela posição do país', () => {
    const out = kmlStations([Q({ call: 'X0X' }), Q({ call: 'PY1AA', start: '2026-12-10T00:00:00Z', lotwRcvd: 'Y' }), Q({ call: 'PY1AA' })], {
      call: 'PR8EP',
      countryPos: (c) => (c.startsWith('PY') ? { lat: -10, lon: -50, name: 'Brazil' } : undefined),
      confirmed: (x) => x.lotwRcvd === 'Y',
    });
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ call: 'PY1AA', qsos: 2, confirmed: true, exact: false, country: 'Brazil', first: '2026-12-10T00:00:00Z' });
  });

  it('A07: data que não existe e indicativo só de espaços ficam de fora; o resto abre', () => {
    const bad: number[] = [];
    const rows = [Q(), Q({ start: '2026-02-30T12:00:00Z' }), Q({ call: '   ' }), Q({ start: '2026-12-18T12:00' }), Q({ start: '2026-12-18T24:00:00Z' })];
    const qs = readRows(rows.map((q, i) => ({ id: i + 1, data: JSON.stringify(q) })), bad);
    expect(qs.map((q) => q.id)).toEqual([1, 4]);
    expect(bad).toEqual([2, 3, 5]);
    expect(validStart('2028-02-29T23:59:59.500Z')).toBe(true);
    expect(validStart('2027-02-29T00:00:00Z')).toBe(false);
  });

  it('A09: zona e país só como inteiro dentro do limite; o valor estranho fica guardado', () => {
    const r = (x: Record<string, string>) => recordToQso({ CALL: 'K1ABC', QSO_DATE: '20261218', TIME_ON: '1200', BAND: '20m', MODE: 'FT8', ...x });
    expect(r({ DXCC: '291', CQZ: '5', ITUZ: '8' })).toMatchObject({ dxcc: 291, cqz: 5, ituz: 8 });
    const q = r({ DXCC: '29.5', CQZ: '41', ITUZ: '0' })!;
    expect([q.dxcc, q.cqz, q.ituz]).toEqual([undefined, undefined, undefined]);
    expect(q.extra).toMatchObject({ APP_ZULULOG_DXCC: '29.5', APP_ZULULOG_CQZ: '41' });
    expect(q.extra.APP_ZULULOG_ITUZ).toBeUndefined(); // 0 é "não sei", não é erro
  });
});
