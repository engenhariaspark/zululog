/** 0.45.0: régua da banda na tela clássica. */
import { describe, expect, it } from 'vitest';
import { BANDS } from './bands';
import { LANES, parseRuler, placeSpots, rulerParts, rulerTicks } from './ruler';
import type { SpotItem } from './spots';
import type { Alert } from './worked';

const NOW = 1_800_000_000_000;
const spot = (call: string, freqKhz: number, min = 0) => ({ call, freqKhz, at: NOW - min * 60_000, band: '20m', mode: 'CW', spotter: 'X', comment: '', time: '' }) as SpotItem;
const put = (l: SpotItem[], al: (s: SpotItem) => Alert | undefined = () => 'WORKED', w = 1200) => placeSpots(l, 14000, 14350, w, NOW, al);
const by = (l: ReturnType<typeof put>, call: string) => l.find((p) => p.s.call === call)!;

describe('régua', () => {
  it('lixo guardado volta ao padrão: ligada e sem FT8', () => {
    for (const x of [null, 'x', '{}', 'null', '[]', '3']) expect(parseRuler(x), String(x)).toEqual({ on: true, needed: false, noFt: true });
    expect(parseRuler('{"on":false,"needed":true,"noFt":false}')).toEqual({ on: false, needed: true, noFt: false });
  });
  it('fica na frequência, mais alto o mais novo, e fora da banda não entra', () => {
    const l = put([spot('K1ABC', 14175, 1), spot('DL1AA', 14050, 9), spot('JA1NUT', 14300, 40), spot('ZZ', 14400)]);
    expect(l.map((p) => p.s.call).sort()).toEqual(['DL1AA', 'JA1NUT', 'K1ABC']);
    expect([by(l, 'K1ABC').x, by(l, 'K1ABC').lane, by(l, 'DL1AA').lane, by(l, 'JA1NUT').lane]).toEqual([600, 0, 1, 2]);
    // relógio adiantado de quem mandou não dá idade negativa
    expect(put([spot('K1ABC', 14175, -5)])[0].min).toBe(0);
  });
  it('etiqueta nenhuma cobre outra nem sai da régua', () => {
    const l = put(Array.from({ length: 120 }, (_, i) => spot(`PY2AB${i}`, 14000 + (i * 37) % 351, i % 30)));
    const shown = l.filter((p) => p.lane >= 0);
    expect(shown.length).toBeGreaterThan(30);
    for (const p of shown) {
      expect(p.left).toBeGreaterThanOrEqual(0);
      expect(p.left + p.w).toBeLessThanOrEqual(1200);
      expect(shown.some((q) => q !== p && q.lane === p.lane && q.left < p.left + p.w && p.left < q.left + q.w)).toBe(false);
    }
  });
  it('sem lugar para todos, o que falta no log fica com a etiqueta', () => {
    const l = put([...Array.from({ length: LANES + 2 }, (_, i) => spot(`K${i}AA`, 14200, 0)), spot('VU7AB', 14200, 50)], (s) => (s.call === 'VU7AB' ? 'NEW_ONE' : 'CONFIRMED'));
    expect(by(l, 'VU7AB').lane).toBe(2);
    expect(l.filter((p) => p.lane < 0)).toHaveLength(3);
  });
  it('escala e trechos servem para toda banda; antes de medir a tela não quebra', () => {
    for (const b of BANDS) {
      const n = rulerTicks(b.lo * 1000, b.hi * 1000).length;
      expect(n, b.band).toBeGreaterThan(0);
      expect(n, b.band).toBeLessThanOrEqual(15);
      for (const p of rulerParts(b.band, b.lo * 1000, b.hi * 1000)) expect(p.from >= 0 && p.to <= 1 && p.to >= p.from, b.band).toBe(true);
    }
    expect(put([spot('K1ABC', 14175)], undefined, 0)).toEqual([]);
  });
});
