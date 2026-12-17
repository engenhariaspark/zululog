import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
const net = vi.hoisted(() => ({ down: true }));
vi.mock('@tauri-apps/plugin-http', () => ({
  fetch: async () => {
    if (net.down) throw new Error('error sending request');
    return new Response('', { status: 444 });
  },
}));
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), isTauri: () => true }));
const tauri = vi.hoisted(() => ({ invoke: async (cmd: string): Promise<unknown> => (cmd === 'fldigi_poll' ? { call: '', freq_hz: 14_070_000, modem: 'BPSK31', name: '' } : undefined) }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: tauri.invoke }));

import { app } from './app.svelte';
import { combineRules, DEFAULT_RULES } from './clusteralert';
import { links } from './links.svelte';
import { defaultLabelOptions, groupForLabels, LABEL_LAYOUTS, labelsHtml, sheetProblem } from './qslprint';
import { qsl } from './qslsync.svelte';
import type { SpotItem } from './spots';
import type { Qso } from './types';

const Q = (call: string, x: Partial<Qso> = {}): Qso => ({ call, start: '2026-12-10T12:00:00Z', band: '20m', mode: 'SSB', extra: {}, ...x });

describe('etiquetas com campo vazio', () => {
  it('QSOs por etiqueta vazio ou 0 vale 1 (travava o programa)', () => {
    for (const per of [null, 0, -3, NaN, undefined]) expect(groupForLabels([Q('K1ABC'), Q('K1ABC')], per as number)).toHaveLength(2);
    expect(groupForLabels([Q('K1ABC'), Q('K1ABC')], 2)).toHaveLength(1);
  });
  it('folha com colunas ou linhas em branco não vira infinitas páginas', () => {
    for (const x of [{ cols: null }, { rows: null }, { cols: 0 }]) {
      const sheet = { ...LABEL_LAYOUTS[0], id: 'user-1', ...x } as unknown as (typeof LABEL_LAYOUTS)[0];
      expect(sheetProblem(sheet)).not.toBe('');
      expect(labelsHtml([Q('K1ABC')], app.station, { ...defaultLabelOptions, layout: 'user-1' }, [sheet])).toContain('K1ABC');
    }
  });
});

describe('Club Log sem internet', () => {
  it('espera 15 min, depois dobra; o 444 continua até 00:00 UTC', async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 17, 0, 5), toFake: ['Date'] });
    app.station.call = 'PR8EP';
    app.log = [Q('K1ABC', { id: 1 })];
    Object.assign(qsl.cfg, { clublogToken: 'cl_abc123', clublogStop: '', clublogWait: 0, clublogDrops: 0 });
    const wait = async () => {
      qsl.cfg.clublogWait = 0;
      await qsl.uploadClublog();
      return (qsl.cfg.clublogWait - Date.now()) / 60_000;
    };
    expect([await wait(), await wait(), await wait()]).toEqual([15, 30, 60]);
    expect(qsl.log[0].text).toContain('sem resposta do Club Log');
    for (let i = 0; i < 12; i++) await wait();
    expect(await wait()).toBe(240);
    net.down = false;
    expect(await wait()).toBe(23 * 60 + 55);
    expect(qsl.cfg.clublogDrops).toBe(0);
    expect(qsl.busy).toBe('');
    vi.useRealTimers();
  });
});

it('vigiado que também é banda nova manda o Telegram', () => {
  const rules = DEFAULT_RULES.map((r) => ({ ...r, enabled: true }));
  const s = { call: 'PY0FB', band: '20m', mode: 'CW' };
  expect(combineRules(rules, s, 'NEW_BAND')).toEqual({ name: 'Banda ou modo novo + Indicativos vigiados', sound: true, telegram: true });
  expect(combineRules(rules, { ...s, call: 'K1ABC' }, 'NEW_BAND')).toMatchObject({ telegram: false });
  expect(combineRules(rules, { ...s, call: 'K1ABC' }, 'WORKED')).toBeUndefined();
});

describe('RST acompanha o modo', () => {
  const rst = () => [app.draft.mode, app.draft.rstSent, app.draft.rstRcvd];
  const spot = (mode: string) => ({ call: 'K1ABC', band: '20m', mode, freqKhz: 14025 }) as SpotItem;
  it('spot de CW e de volta para SSB na tela', () => {
    expect(rst()).toEqual(['SSB', '59', '59']);
    app.takeSpot(spot('CW'));
    expect(rst()).toEqual(['CW', '599', '599']);
    app.draft.mode = 'SSB'; // como o campo Modo faz
    app.modeChanged();
    expect(rst()).toEqual(['SSB', '59', '59']);
  });
  it('o RST digitado pelo operador fica', () => {
    app.draft.rstSent = '57';
    app.setMode('CW');
    expect(rst()).toEqual(['CW', '57', '599']);
    app.setMode('SSB');
    app.draft.rstSent = '59';
  });
  it('modo que vem do FLDigi', async () => {
    await (links as unknown as { pollFldigi(): Promise<void> }).pollFldigi();
    expect(app.draft.mode).not.toBe('SSB');
    expect(app.draft.rstSent).toBe('599');
    expect(app.draft.band).toBe('20m');
  });
});
