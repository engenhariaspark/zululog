// @ts-nocheck: os testes entram em campos privados
import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
Object.assign(globalThis, { document: { hasFocus: () => true } });
const T = vi.hoisted(() => ({ calls: [] as [string, any][] }));
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), isTauri: () => true }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: async (c: string, a: any) => void T.calls.push([c, a]) }));
import { app } from './app.svelte';
import { normBand, normDate, parseCsv } from './importers';
import { net } from './netctl.svelte';
import { entryExtra, mhzText, typedMhz } from './qsoentry';
import { bandOf } from './bands';
import { alertFor, entityMatrix, matrixIndex } from './worked';
import { autosync } from './autosync.svelte';
import { qsl } from './qslsync.svelte';
import { voice } from './voice.svelte';
import { decodes } from './decodes.svelte';

describe('0.31.16: segunda varredura', () => {
  it('data com ano de 2 dígitos: o que ainda não chegou é do século passado', () => {
    expect(['10/12/98', '10/12/26', '10/12/2005'].map((d) => normDate(d))).toEqual(['19981210', '20261210', '20051210']);
  });
  it('banda escrita de vários jeitos', () => {
    expect(['20 m', '20M', '20', '20 metros', '40 Meters', '70 cm', '14', '3,5', '14 MHz', '1.25m', 'xyz'].map(normBand)).toEqual(['20m', '20m', '20m', '20m', '40m', '70cm', '20m', '80m', '20m', '1.25m', 'xyz']);
  });
  it('banda "20 m"', () => {
    const r: any = parseCsv('call;date;time;band;mode\nK1ABC;10/12/2026;12:00;20 m;SSB\nK2ABC;10/12/2026;12:00;20M;SSB\n');
    expect(JSON.stringify(r)).toContain('"K1ABC"');
    expect(JSON.stringify(r)).not.toContain('20 m');
  });
  it('rodada em kHz', () => {
    net.info = { name: 'X', freq: '7100', mode: 'SSB', started: 'x', band: '40m' };
    const q = (net as any).toQso({ id: 1, call: 'PY2ABC', name: '', qth: '', grid: '', time: '2026-12-10T12:00:00Z', status: 'falou', note: '' });
    expect(q.freq).toBe(7.1);
  });
  it('entrada em kHz', () => expect([typedMhz('14074'), bandOf(typedMhz('14074') as number)]).toEqual([14.074, '20m']));
  it('o campo mostra em MHz; o que já estava em MHz não muda', () => {
    expect(['14074', '14074,5', '14.200', '14,074', '10368.1', '', 'abc'].map(mhzText)).toEqual(['14.074', '14.0745', '14.200', '14,074', '10368.1', '', 'abc']);
  });
  it('rx freq em kHz', () => expect(entryExtra('', '14080', '').FREQ_RX).toBe('14.08'));
  it('modo novo em 70cm já trabalhado', () => {
    app.log = [{ id: 1, call: 'PY2ABC', start: '2026-12-10T12:00:00Z', band: '70cm', mode: 'FM', dxcc: 108, country: 'Brazil', extra: {} } as any];
    const m = entityMatrix(app.log, { name: 'Brazil', adif: 108, dxcc: 108 } as any);
    expect([m.entity, alertFor(m, '70cm', 'FM'), alertFor(m, '70cm', 'CW'), alertFor(m, '20m', 'SSB')]).toEqual(['worked', 'WORKED', 'NEW_MODE', 'NEW_BAND']);
    const idx = matrixIndex([...app.log, { ...app.log[0], id: 2, dxcc: undefined, mode: 'CW' } as any])({ name: 'Brazil', dxcc: 108 } as any);
    expect([alertFor(idx, '70cm', 'FM'), alertFor(idx, '70cm', 'CW'), alertFor(idx, '70cm', 'FT8')]).toEqual(['WORKED', 'WORKED', 'NEW_MODE']);
  });
  it('dois envios automáticos esperando o mesmo', async () => {
    vi.useFakeTimers();
    let now = 0, max = 0;
    vi.spyOn(qsl, 'ready').mockReturnValue(true);
    vi.spyOn(qsl, 'pending').mockReturnValue([{ start: '2099-01-01T00:00:00Z' } as any]);
    vi.spyOn(qsl, 'upload').mockImplementation((async () => { now++; max = Math.max(max, now); await new Promise((r) => setTimeout(r, 5000)); now--; }) as any);
    autosync.cfg = { ...autosync.cfg, since: '' } as any;
    const a = autosync.runUploads(['qrz']);
    const b = autosync.runUploads(['qrz']);
    const c = autosync.runUploads(['qrz']);
    await vi.advanceTimersByTimeAsync(60_000);
    await Promise.all([a, b, c]);
    vi.useRealTimers();
    expect(max).toBe(1);
  });
  for (const [nome, dur] of [['curto', 5000], ['mais de 10 min', 700_000]] as const) it('envios em horas diferentes: ' + nome, async () => {
    vi.useFakeTimers();
    let now = 0, max = 0;
    vi.spyOn(qsl, 'upload').mockImplementation((async () => { now++; max = Math.max(max, now); await new Promise((r) => setTimeout(r, dur)); now--; }) as any);
    const p = [autosync.runUploads(['qrz'])];
    await vi.advanceTimersByTimeAsync(300); p.push(autosync.runUploads(['qrz']));
    await vi.advanceTimersByTimeAsync(300); p.push(autosync.runUploads(['qrz']));
    await vi.advanceTimersByTimeAsync(3_000_000); await Promise.all(p);
    vi.useRealTimers();
    expect(max).toBe(1);
  });
  it('busca do QRZ na virada do dia guarda o dia do pedido', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 10, 23, 59, 50), toFake: ['Date'] });
    (app as any).store = {}; // só com o log aberto a busca vale
    (qsl as any).cfg.qrzlogKey = 'AAAA-BBBB';
    (qsl as any).qrzApi = async () => { vi.setSystemTime(Date.UTC(2026, 11, 11, 0, 0, 20)); return { RESULT: 'FAIL', COUNT: '0' }; };
    await qsl.downloadQrz();
    vi.useRealTimers();
    expect(qsl.since('qrz')).toBe('2026-12-10');
  });
  const voz = () => {
    const st = { on: 0, max: 0, ran: [] as number[] };
    let ends: (() => void)[] = [];
    (voice as any).halt = async () => {
      const e = ends;
      ends = [];
      setTimeout(() => e.forEach((f) => f()), 5);
    };
    (voice as any).run = async (i: number) => {
      voice.playing = i;
      st.ran.push(i);
      st.max = Math.max(st.max, ++st.on);
      await new Promise<void>((r) => (ends.push(r), setTimeout(r, 100)));
      st.on--;
      voice.playing = null;
    };
    return st;
  };
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  it('voz: F1 tocando, F2 e F3 seguidos: só a última, um áudio por vez', async () => {
    const st = voz();
    const p = [voice.play(0)];
    await wait(10);
    p.push(voice.play(1), voice.play(2));
    await Promise.all(p);
    expect([st.ran, st.max]).toEqual([[0, 2], 1]);
  });
  it('voz: Esc enquanto a outra espera não deixa ela sair; a mesma tecla para', async () => {
    const st = voz();
    const p = [voice.play(0)];
    await wait(10);
    p.push(voice.play(1));
    await voice.stop();
    await Promise.all(p);
    const a = voice.play(3);
    await wait(10);
    await Promise.all([a, voice.play(3)]);
    expect([st.ran, st.max]).toEqual([[0, 3], 1]);
  });
  it('cor no WSJT-X nos dois períodos', async () => {
    const raw = (t: number) => ({ id: 'WSJT-X', isNew: true, timeMs: t, snr: -5, dt: 0.1, df: 1000, mode: '~', message: 'CQ JA1XYZ PM95', lowConfidence: false, offAir: false });
    app.log = [];
    vi.spyOn(app, 'lookup').mockReturnValue({ name: 'Japan', adif: 339, dxcc: 339, prefix: 'JA', cont: 'AS', cqz: 25, ituz: 45, lat: 35, lon: 139, tz: 9 } as any);
    T.calls.length = 0;
    (decodes as any).add(raw(43_200_000)); (decodes as any).add(raw(43_230_000));
    await new Promise((r) => setTimeout(r, 50));
    expect(T.calls.filter((c) => c[0] === 'wsjtx_highlight').length).toBe(2);
  });
});
