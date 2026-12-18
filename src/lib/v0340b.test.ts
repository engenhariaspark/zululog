import { describe, expect, it } from 'vitest';
import { parsePrefs, shown, qsyTooFar, keyName, pttKeyAllowed, DEFAULT_PREFS } from './prefs';
import { shiftLive, rigHzFor } from './transverter';
import { writeKml, kmlStations } from './kml';
import type { Qso } from './types';

describe('preferências', () => {
  it('lê o que foi salvo e aguenta lixo', () => {
    expect(parsePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(parsePrefs('{quebrado')).toEqual(DEFAULT_PREFS);
    const p = parsePrefs(JSON.stringify({ bands: ['20m', 3, '40m'], qsyKHz: -5, pttKey: '\\', pttToggle: true, clearOnQsy: true }));
    expect(p.bands).toEqual(['20m', '40m']);
    expect(p.qsyKHz).toBe(10);
    expect(p.pttKey).toBe('\\');
    expect(p.pttToggle).toBe(true);
    expect(p.clearOnQsy).toBe(true);
  });

  it('lista só as preferidas, na ordem original, mais a que está em uso', () => {
    const all = ['160m', '80m', '40m', '20m', '10m'];
    const id = (x: string) => x;
    expect(shown(all, id, [], '20m')).toEqual(all);
    expect(shown(all, id, ['20m', '40m'])).toEqual(['40m', '20m']);
    expect(shown(all, id, ['20m', '40m'], '10m')).toEqual(['40m', '20m', '10m']);
    // preferida que não existe mais: não deixa a lista vazia
    expect(shown(all, id, ['2190m'])).toEqual(all);
  });

  it('girou mais que o limite', () => {
    expect(qsyTooFar(14_025_000, 14_030_000, 10)).toBe(false);
    expect(qsyTooFar(14_025_000, 14_036_000, 10)).toBe(true);
    expect(qsyTooFar(14_025_000, 14_014_000, 10)).toBe(true);
    expect(qsyTooFar(0, 14_036_000, 10)).toBe(false);
  });

  it('tecla do PTT', () => {
    expect(keyName({ key: '\\', code: 'Backslash' })).toBe('\\');
    expect(keyName({ key: 'F12', code: 'F12' })).toBe('F12');
    expect(keyName({ key: '0', code: 'Numpad0' })).toBe('Numpad0');
    expect(keyName({ key: ' ', code: 'Space' })).toBe('Space');
    expect(pttKeyAllowed('\\')).toBe(true);
    expect(pttKeyAllowed('Pause')).toBe(true);
    expect(pttKeyAllowed('Numpad0')).toBe(true);
    expect(pttKeyAllowed('A')).toBe(false);
    expect(pttKeyAllowed('7')).toBe(false);
    expect(pttKeyAllowed('/')).toBe(false);
    expect(pttKeyAllowed('Enter')).toBe(false);
    expect(pttKeyAllowed('')).toBe(false);
  });
});

describe('transverter', () => {
  const live = { connected: true, freqHz: 28_074_000, mode: 'USB', txHz: 28_075_000, vfoAHz: 28_074_000, vfoBHz: 0, error: null };
  it('soma o deslocamento em todas as frequências', () => {
    const s = shiftLive(live, 116_000_000);
    expect(s.freqHz).toBe(144_074_000);
    expect(s.txHz).toBe(144_075_000);
    expect(s.vfoAHz).toBe(144_074_000);
    expect(s.vfoBHz).toBe(0);
    expect(shiftLive(live, 0)).toBe(live);
  });
  it('manda ao rádio a frequência de antes do transverter', () => {
    expect(rigHzFor(144_174_000, 116_000_000)).toBe(28_174_000);
    expect(rigHzFor(14_074_000, 0)).toBe(14_074_000);
    expect(rigHzFor(7_000_000, 116_000_000)).toBeUndefined();
  });
});

describe('KML para o Google Earth', () => {
  const q = (call: string, start: string, extra: Partial<Qso> = {}): Qso => ({ call, start, band: '20m', mode: 'SSB', ...extra }) as Qso;
  const log = [
    q('PY2AA', '2026-01-01T10:00:00Z'),
    q('PY2AA', '2026-02-01T10:00:00Z', { grid: 'GG66', band: '40m', mode: 'CW', lotwRcvd: 'Y' }),
    q('K1ABC', '2026-03-01T10:00:00Z', { name: 'Joe & <Ann>' }),
    q('ZZ9ZZ', '2026-03-02T10:00:00Z'),
  ];
  const countryPos = (c: string) => (c.startsWith('PY') ? { lat: -10, lon: -55, name: 'Brazil' } : c.startsWith('K') ? { lat: 40, lon: -100, name: 'United States' } : undefined);
  const opts = { call: 'PR8EP', home: { lat: -4.5, lon: -44.5 }, countryPos, confirmed: (x: Qso) => x.lotwRcvd === 'Y' || x.qslRcvd === 'Y' };

  it('junta por indicativo e usa o grid quando tem', () => {
    const st = kmlStations(log, opts);
    expect(st.map((s) => s.call)).toEqual(['PY2AA', 'K1ABC']);
    const py = st[0];
    expect(py.qsos).toBe(2);
    expect(py.confirmed).toBe(true);
    expect(py.exact).toBe(true);
    expect([...py.bands]).toEqual(['20m', '40m']);
    expect(st[1].exact).toBe(false);
  });

  it('gera KML válido com pastas, linhas e texto escapado', () => {
    const k = writeKml(log, opts);
    expect(k.startsWith('<?xml')).toBe(true);
    expect(k).toContain('<name>Confirmados (1)</name>');
    expect(k).toContain('<name>Não confirmados (1)</name>');
    expect(k).toContain('<LineString>');
    expect(k).toContain('Joe &amp; &lt;Ann&gt;');
    expect(k).not.toContain('ZZ9ZZ');
    for (const tag of ['Placemark', 'Folder', 'Style', 'Document']) expect(k.split(`<${tag}>`).length + k.split(`<${tag} `).length - 1).toBe(k.split(`</${tag}>`).length);
  });

  it('sem a posição da estação, sai sem linhas', () => {
    const k = writeKml(log, { ...opts, home: undefined });
    expect(k).not.toContain('<LineString>');
  });
});
