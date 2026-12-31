// Auditoria independente Papa Yankee Logger 0.34.1 (c39dc56).
// Testes de regressão: afirmam o comportamento desejado; falham na versão auditada.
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
import { readRows } from './store';
import { recordToQso } from './adif';

const ws = (x: Partial<WsjtxStatus> = {}): WsjtxStatus => ({ id: 'WSJT-X', dialHz: 21_074_000, mode: 'FT8', dxCall: '', dxGrid: '', deCall: 'PR8EP', transmitting: false, ...x });
const Q = (x: Partial<Qso> = {}): Qso => ({ call: 'K1ABC', start: '2026-12-18T12:00:00Z', band: '20m', mode: 'FT8', extra: {}, ...x });

async function start(kind: RigKind) {
  rig.rigs = { profiles: [{ ...newProfile({ label: 'Radio', kind, baud: 38400, hint: '' }), id: 'r1', port: 'COM3' }], active: 'r1' };
  await rig.applyRig();
  h.calls.length = 0;
}
beforeEach(async () => {
  rig.wsjtxGone('WSJT-X');
  rig.wsjtxGone('JTDX');
  await start('yaesu');
  app.log = [];
});
afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

describe('Auditoria 0.34.1', () => {
  it('A01: perfil WSJT-X deve aproveitar status já recebido sem esperar alteração', async () => {
    rig.wsjtxStatus(ws());
    await start('wsjtx');
    expect(rig.live).toMatchObject({ connected: true, freqHz: 21_074_000 });
  });
  it('A02: status sem frequência não pode indicar rádio conectado', async () => {
    await start('wsjtx');
    rig.wsjtxStatus(ws({ dialHz: 0 }));
    expect(rig.live.connected).toBe(false);
  });
  it('A03: janela sem status próprio não pode herdar frequência de outra janela', () => {
    rig.wsjtxStatus(ws());
    rig.wsjtxAlive('JTDX');
    expect(rig.wsjtxOf('JTDX')).toBeNull();
  });
  it('A04: soltar CAT e receber apenas heartbeat deve permitir retornar após fechamento', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    await rig.releasePort();
    rig.wsjtxAlive('WSJT-X');
    await rig.checkStandby();
    rig.wsjtxGone('WSJT-X');
    vi.setSystemTime(Date.now() + 11_000);
    await rig.checkStandby();
    expect(rig.standby).toBe('none');
  });
  it('A05: spot com frequência recusada não deve alterar modo do rádio', async () => {
    const f = vi.spyOn(rig, 'setFreq').mockResolvedValue(false);
    const m = vi.spyOn(rig, 'setMode').mockResolvedValue(true);
    rig.spotMode = true;
    const s: SpotItem = { call: 'K1XYZ', band: '20m', mode: 'CW', freqKhz: 14025, at: 0, time: '', comment: '', spotter: 'PR8EP' };
    app.takeSpot(s);
    await Promise.resolve();
    expect(f).toHaveBeenCalledWith(14025000);
    expect(m).not.toHaveBeenCalled();
  });
  it('A06: KML deve somar QSOs anteriores sem posição se contato posterior fornecer grid', () => {
    const a = Q({ lotwRcvd: 'Y' });
    const b = Q({ start: '2026-12-19T12:00:00Z', grid: 'FN42', band: '40m' });
    const out = kmlStations([a, b], { call: 'PR8EP', countryPos: () => undefined, confirmed: (x) => x.lotwRcvd === 'Y' });
    expect(out[0]).toMatchObject({ qsos: 2, confirmed: true, first: a.start });
  });
  it('A07: SQLite deve isolar registro com indicativo vazio ou data inválida', () => {
    const bad: number[] = [];
    const qs = readRows([{ id: 1, data: JSON.stringify(Q({ call: '' })) }, { id: 2, data: JSON.stringify(Q({ start: 'impossível' })) }], bad);
    expect(qs).toHaveLength(0);
    expect(bad).toEqual([1, 2]);
  });
  it('A08: mensagem de QSO do WSJT-X com potência decimal em vírgula não deve gravar potência padrão', async () => {
    app.station = { ...app.station, call: 'PR8EP', txPwr: 100 };
    const inner = app as unknown as { store: unknown; logFromWsjtx(a: string | null, r: Record<string, unknown> | null): Promise<void> };
    inner.store = { add: async (q: Qso) => ({ ...q, id: 1 }) };
    await inner.logFromWsjtx(null, { dxCall: 'K1ABC', timeOn: '2026-12-18T12:00:00Z', txFreqHz: 14_074_000, mode: 'FT8', txPower: '0,5', myCall: 'PR8EP' });
    expect(app.log[0].txPwr).toBe(0.5);
  });
  it('A09: importação não deve aceitar código DXCC fracionário', () => {
    const q = recordToQso({ CALL: 'K1ABC', QSO_DATE: '20261218', TIME_ON: '1200', BAND: '20m', MODE: 'FT8', DXCC: '29.5' });
    expect(q?.dxcc).toBeUndefined();
  });
});
