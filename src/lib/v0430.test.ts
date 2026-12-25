/** 0.43.0: vários mapas de banda e aviso ao fechar com QSO não gravado. */
import { describe, expect, it, vi } from 'vitest';
import caps from '../../src-tauri/capabilities/default.json';
import { DEFAULT_MAPS, flipBand, mapSpots, MAX_MAPS, parseMaps } from './bandmaps';
import { emptyDraft, unsavedCalls, type Parked } from './qsoentry';
import type { SpotItem } from './spots';

const mem = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, String(v)), removeItem: (k: string) => void mem.delete(k) });
const { app } = await import('./app.svelte');
const { closeText, guardClose } = await import('./closeguard');

const spot = (call: string, band: string, mode = 'CW') => ({ call, band, mode, freqKhz: 14020, spotter: 'X', comment: '', at: 0 }) as unknown as SpotItem;

describe('mapas de banda', () => {
  it('guarda bandas válidas, na ordem das bandas; lixo volta ao padrão', () => {
    expect(parseMaps('{"bands":["10m","40m","99m"],"needed":true,"noFt":false}')).toEqual({ bands: ['40m', '10m'], needed: true, noFt: false });
    for (const x of [null, 'x', '{}', '[]', 'null', '{"bands":[]}', '{"bands":"20m"}']) expect(parseMaps(x), String(x)).toEqual(DEFAULT_MAPS);
  });
  it('põe e tira banda; a última fica e a sétima não entra', () => {
    expect(flipBand(['20m', '10m'], '15m')).toEqual(['20m', '15m', '10m']);
    expect(flipBand(['20m', '10m'], '20m')).toEqual(['10m']);
    expect(flipBand(['10m'], '10m')).toEqual(['10m']);
    const six = ['80m', '40m', '20m', '17m', '15m', '10m'];
    expect(six.length).toBe(MAX_MAPS);
    expect(flipBand(six, '6m')).toEqual(six);
  });
  it('filtra banda, FT8 e o que falta', () => {
    const all = [spot('A1A', '20m'), spot('B1B', '20m', 'FT8'), spot('C1C', '40m'), spot('D1D', '10m')];
    const al = (s: SpotItem) => (s.call === 'A1A' ? 'NEW_ONE' : 'CONFIRMED') as 'NEW_ONE' | 'CONFIRMED';
    const names = (c: Partial<typeof DEFAULT_MAPS>) => mapSpots(all, { ...DEFAULT_MAPS, ...c }, al).map((s) => s.call);
    expect(names({})).toEqual(['A1A', 'D1D']);
    expect(names({ noFt: false })).toEqual(['A1A', 'B1B', 'D1D']);
    expect(names({ needed: true })).toEqual(['A1A']);
  });
});

describe('fechar com QSO não gravado', () => {
  const d = (x: object) => ({ ...emptyDraft(), ...x });
  const held = (call: string) => ({ draft: d({ call }), startedAt: '', auto: {} }) as Parked;
  it('conta o digitado e os da espera; spot clicado não', () => {
    expect(unsavedCalls(d({}), '', {}, [])).toEqual([]);
    expect(unsavedCalls(d({ call: 'K1ABC' }), 'K1ABC', {}, [])).toEqual(['K1ABC']);
    expect(unsavedCalls(d({ call: 'K1ABC' }), '', {}, [])).toEqual([]);
    expect(unsavedCalls(d({ call: 'K1ABC', comment: 'bom sinal' }), '', {}, [])).toEqual(['K1ABC']);
    expect(unsavedCalls(d({ call: 'K1ABC', comment: 'POTA' }), '', { comment: true }, [])).toEqual([]);
    expect(unsavedCalls(d({ call: 'K1' }), 'K1', {}, [])).toEqual([]);
    expect(unsavedCalls(d({ call: 'K1ABC' }), 'K1ABC', {}, [held('G3XYZ'), held('K1ABC')])).toEqual(['K1ABC', 'G3XYZ', 'K1ABC']);
  });
  it('o programa acompanha digitar, pôr na espera, voltar e limpar', () => {
    app.setCall('K1ABC');
    app.byHand = 'K1ABC';
    expect(app.unsaved).toEqual(['K1ABC']);
    app.park('');
    expect(app.unsaved).toEqual(['K1ABC']);
    app.unpark('K1ABC', '');
    expect([app.parked.length, app.unsaved]).toEqual([0, ['K1ABC']]);
    app.setCall('DL1AA'); // spot clicado por cima
    expect(app.unsaved).toEqual([]);
    app.clearDraft();
    expect(app.byHand).toBe('');
  });
  it('pergunta clara, permissão de fechar e nada fora do programa', () => {
    expect(closeText(['K1ABC'])).toContain('K1ABC');
    expect(closeText(['K1ABC', 'G3XYZ'])).toContain('K1ABC, G3XYZ');
    // sem isto a janela não fecharia mais depois do "Sim"
    expect(caps.permissions).toContain('core:window:allow-destroy');
    expect(() => guardClose(() => ['K1ABC'])()).not.toThrow();
  });
});
