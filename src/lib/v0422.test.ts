/** 0.42.2: correções da vistoria de 24/12/2026. */
import { describe, expect, it, vi } from 'vitest';
import caps from '../../src-tauri/capabilities/default.json';
import entry from '../components/QsoEntry.svelte?raw';
import edit from '../components/EditDialog.svelte?raw';
import { ADXO_URL } from './adxo';
import { fieldOk, setField } from './bulkedit';
import { LOTW_ACTIVITY_URL } from './lotwact';
import { otherCall } from './qsoentry';
import { applyConfirmations, type Confirmation } from './qsl';
import { REF_SOURCES } from './reflists';
import type { Qso } from './types';


const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) });
const { app } = await import('./app.svelte');
const { lookup } = await import('./net.svelte');

const qso = (x: Partial<Qso>): Qso => ({ call: 'K1ABC', start: '2026-12-24T12:00:00Z', band: '20m', mode: 'CW', extra: {}, ...x });

describe('hora de início', () => {
  it('indicativo trocado por outro começa de novo; correção, não', () => {
    for (const [a, b] of [['PY1AA', 'W'], ['PY1AA', 'P'], ['PY1AA', 'W1AW']]) expect(otherCall(a, b), `${a} ${b}`).toBe(true);
    for (const [a, b] of [['', 'P'], ['P', 'PY'], ['PY1AA', 'PY1A'], ['PY1AA', 'PY1AAB'], ['K1ABC', 'W1ABC'], ['PY2ABC', 'PY2AD'], ['PY1AA', '']]) expect(otherCall(a, b), `${a} ${b}`).toBe(false);
  });
  it('a entrada zera a hora quando o indicativo muda por fora', () => {
    expect(entry).toContain('if (c !== timed) startedAt = null;');
  });
});

it('todo site de lista está liberado para o programa', () => {
  const http = caps.permissions.find((p) => typeof p === 'object') as { allow: { url: string }[] };
  const ok = (u: string) => http.allow.some((a) => (a.url.endsWith('*') ? u.startsWith(a.url.slice(0, -1)) : u === a.url));
  for (const u of [...Object.values(REF_SOURCES).map((s) => s.url), LOTW_ACTIVITY_URL, ADXO_URL]) expect(ok(u), u).toBe(true);
});

it('confirmação de quem não está no log não varre o log', () => {
  let read = 0;
  const log = Array.from({ length: 500 }, (_, i) => {
    const q = qso({ id: i, call: `PY2A${String.fromCharCode(65 + (i % 26))}` });
    return Object.defineProperty({ ...q }, 'call', { enumerable: true, get: () => (read++, q.call) }) as Qso;
  });
  const confs = Array.from({ length: 100 }, () => ({ call: 'JA1XYZ', start: '2026-01-01T00:00:00Z', band: '20m', mode: 'CW', fields: { DXCC: '339' } })) as Confirmation[];
  expect(applyConfirmations(log, confs, 'lotw').unmatched).toBe(100);
  expect(read).toBeLessThan(5000);
});

it('potência 0 e com unidade', () => {
  expect(['0', '100 W', '0,5', ''].map((v) => fieldOk('txPwr', v))).toEqual([true, true, true, true]);
  expect(fieldOk('txPwr', 'QRP')).toBe(false);
  expect(['0', '1,5 kW', ''].map((v) => setField(qso({ txPwr: 5 }), 'txPwr', v).txPwr)).toEqual([0, 1500, undefined]);
  expect(edit).toContain('txPwr: pwr ?? undefined');
});

describe('QSO do WSJT-X e a consulta ao QRZ', () => {
  it('não cancela a do operador; se o QRZ demora, grava já e completa depois', async () => {
    vi.useFakeTimers();
    const a = app as any;
    const l = lookup as any;
    vi.spyOn(l, 'active', 'get').mockReturnValue(true);
    l.cfg = { service: 'qrz', user: 'x', password: 'y', fill: true };
    const ms: Record<string, number> = { JA1XX: 100, PY9AA: 200, PY9BB: 30_000 };
    l.client = { lookup: (c: string) => new Promise((r) => setTimeout(() => r({ call: c, name: 'Nome ' + c, qth: 'Q', source: 'x' }), ms[c])) };
    await a.openLog();
    const mine = lookup.lookup('JA1XX');
    const rec = (c: string) => `<CALL:5>${c}<QSO_DATE:8>20261224<TIME_ON:6>120000<BAND:3>20m<MODE:3>FT8<EOR>`;
    app.queueExternal('N1MM', rec('PY9AA'));
    await vi.advanceTimersByTimeAsync(1000);
    expect((await mine)?.call).toBe('JA1XX');
    expect(lookup.data?.call).toBe('JA1XX');
    expect(app.log.find((q) => q.call === 'PY9AA')?.name).toBe('Nome');
    app.queueExternal('N1MM', rec('PY9BB'));
    await vi.advanceTimersByTimeAsync(5000);
    expect(app.log.find((q) => q.call === 'PY9BB')).toMatchObject({ name: undefined });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(app.log.find((q) => q.call === 'PY9BB')).toMatchObject({ name: 'Nome', qth: 'Q' });
    vi.useRealTimers();
  });
});
