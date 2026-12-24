// @ts-nocheck: os testes entram em campos privados
/** 0.41.0: avisar todas, incluir à mão e bloco de notas. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import csv from '../data/cty.csv?raw';
const h = vi.hoisted(() => {
  const m = new Map<string, string>();
  const st = { cheio: false };
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { if (st.cheio) throw new Error('quota'); m.set(k, v); }, removeItem: (k: string) => void m.delete(k) } });
  return { ls: m, st, text: '' };
});
vi.mock('./store', async (orig) => ({ ...(await orig<typeof import('./store')>()), isTauri: () => true }));
vi.mock('./decodes.svelte', () => ({ beep: () => undefined, flash: async () => undefined, decodes: {} }));
vi.mock('@tauri-apps/plugin-http', () => ({ fetch: async () => new Response(h.text) }));
import { agenda } from './agenda.svelte';
import { app } from './app.svelte';
import { CtyDb } from './dxcc';
import { callsIn, cleanFreq } from './notecalls';
import { notes } from './notes.svelte';

const item = (when: string, country: string, call: string, info = '') => `<item><description>${when} -- ${country} -- ${call} -- QSL: LoTW -- Source: X -- ${info}</description><link>https://x.y/</link></item>`;
const S = (call: string): any => ({ call, band: '20m', mode: 'CW' });

describe('agenda', () => {
  beforeEach(async () => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 12), toFake: ['Date'] });
    Object.assign(agenda.saved, { items: [], mine: [], watch: [] });
    app.cty = CtyDb.parse(csv);
    app.log = [];
    h.text = item('Dec 14, 2026-Jan 1, 2027', 'St Helena', 'ZD7LC') + item('Dec 17-26, 2026', 'Sri Lanka', '4S6', 'By OE3GEA as TBA') + item('Jan 9-21, 2027', 'Barbados', '8P9CB');
    await agenda.refresh(true);
  });
  it('avisar todas: só as que têm indicativo, sem repetir', () => {
    expect([agenda.watchAll(agenda.items), agenda.watchAll(agenda.items)]).toEqual([2, 0]);
    expect(agenda.saved.watch.map((w) => w.call)).toEqual(['ZD7LC', '8P9CB']);
  });
  it('incluir à mão: entra na ordem, avisa, e não some ao baixar a lista de novo', async () => {
    expect(agenda.add(' a33aa ', '2026-12-11', '2026-12-31')).toBe('');
    expect(agenda.items.map((e) => e.call)).toEqual(['A33AA', 'ZD7LC', '4S6', '8P9CB']);
    expect([agenda.items[0].country, !!agenda.ruleFor(S('A33AA'))]).toEqual(['Tonga', true]);
    await agenda.refresh(true);
    expect([agenda.items[0].call, agenda.watched(agenda.items[0])]).toEqual(['A33AA', true]);
    expect(JSON.parse(h.ls.get('zululog.agenda')!).mine).toHaveLength(1);
    agenda.remove(agenda.items[0]);
    expect([agenda.items.length, agenda.ruleFor(S('A33AA'))]).toEqual([3, undefined]);
    // a que já terminou sai na próxima vez que baixar
    agenda.add('CT8/DM9EE', '2026-12-25', '2026-12-31');
    vi.setSystemTime(Date.UTC(2027, 0, 1, 1));
    await agenda.refresh(true);
    expect(agenda.saved.mine).toEqual([]);
  });
  it('recusa o que está errado', () => {
    const a = (...x: [string, string, string]) => agenda.add(...x);
    expect([a('A3', '2026-12-25', '2026-12-26'), a('VK9', '2026-12-25', '2026-12-26'), a('A33AA', '2026-12-25', ''), a('A33AA', '2026-12-26', '2026-12-25'), a('A33AA', '2026-12-01', '2026-12-23'), a('ZD7LC', '2026-12-30', '2027-01-05')].every(Boolean)).toBe(true);
    expect(agenda.saved.mine).toEqual([]);
    // a mesma estação em outra época pode
    expect(a('ZD7LC', '2027-05-01', '2027-05-05')).toBe('');
  });
});

describe('bloco de notas', () => {
  it('acha os indicativos, do último para o primeiro', () => {
    expect(callsIn('13:52z 14.025 CW zd7lc 599 up2\nPY2DX? GI75su 5nn 73 W1AW, EA8/M9WHU 3Y0L ZD7LC FT8 100W 14025kHz')).toEqual(['ZD7LC', '3Y0L', 'EA8/M9WHU', 'W1AW', 'PY2DX']);
    expect(callsIn('K1A K1B K1C', 2)).toEqual(['K1C', 'K1B']);
    expect(callsIn('')).toEqual([]);
  });
  it('guarda a cada letra e avisa quando não consegue', () => {
    notes.set('PY2');
    expect([h.ls.get('zululog.notas'), notes.failed]).toEqual(['PY2', false]);
    h.st.cheio = true;
    notes.set('PY2D');
    h.st.cheio = false;
    expect([notes.text, notes.failed]).toEqual(['PY2D', true]);
  });
  it('carimbo com hora, frequência e modo', () => {
    Object.assign(app.draft, { freq: '14.025', mode: 'CW' });
    expect(notes.stamp(new Date(Date.UTC(2026, 11, 24, 13, 52)))).toBe('13:52z 14.025 CW ');
    app.draft.freq = '';
    expect(notes.stamp(new Date(Date.UTC(2026, 11, 24, 3, 5)))).toBe('03:05z CW ');
    expect(cleanFreq('abc')).toBe('');
  });
});
