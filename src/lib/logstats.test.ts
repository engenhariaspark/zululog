import { describe, expect, it } from 'vitest';
import { byBand, byContinent, byCountry, byGroup, byHour, byMode, byMonth, byYear, monthKeys, periodFilter, summary, yearsOf } from './logstats';
import type { Qso } from './types';

const q = (call: string, start: string, band: string, mode: string, country?: string, cont?: string, dxcc?: number): Qso => ({ call, start, band, mode, country, cont, dxcc, extra: {} });
const LOG: Qso[] = [
  q('W1AW', '2022-03-01T10:15:00Z', '20m', 'SSB', 'United States', 'NA', 291),
  q('W1AW', '2024-03-02T10:20:00Z', '20M', 'FT8', 'United States', 'NA', 291),
  q('DL1ABC', '2024-07-02T23:59:00Z', '40m', 'CW', 'Fed. Rep. of Germany', 'EU', 230),
  q('PY2XX', '2024-07-02T00:01:00Z', '40m', 'FT8', 'Brazil', 'SA', 108),
  q('JA1ZZ', '2024-12-31T12:00:00Z', '15m', 'FT4', 'Japan', 'AS', 339),
];

describe('estatísticas do log', () => {
  it('período e anos', () => {
    expect(yearsOf(LOG)).toEqual(['2024', '2022']);
    expect(periodFilter(LOG, '2024')).toHaveLength(4);
    expect(periodFilter(LOG, '12m', new Date('2025-06-01T00:00:00Z'))).toHaveLength(3);
    expect(periodFilter(LOG, 'all')).toBe(LOG);
  });
  it('ano a ano sem buracos', () => {
    expect(byYear(LOG).map((b) => [b.key, b.value])).toEqual([['2022', 1], ['2023', 0], ['2024', 4]]);
    expect(byYear([])).toEqual([]);
  });
  it('mês a mês', () => {
    const k = monthKeys('2024');
    expect(k).toHaveLength(12);
    const m = byMonth(LOG, k, 'jan fev mar abr mai jun jul ago set out nov dez'.split(' '));
    expect(m[2]).toMatchObject({ label: 'mar', value: 1 });
    expect(m[6].value).toBe(2);
    expect(monthKeys('12m', new Date('2025-02-10T00:00:00Z'))).toEqual(['2024-03', '2024-04', '2024-05', '2024-06', '2024-07', '2024-08', '2024-09', '2024-10', '2024-11', '2024-12', '2025-01', '2025-02']);
  });
  it('bandas na ordem do dial', () => {
    expect(byBand(LOG).map((b) => [b.key, b.value])).toEqual([['40m', 2], ['20m', 2], ['15m', 1]]);
  });
  it('modos com Outros e grupos', () => {
    expect(byMode(LOG, 2, 'Outros').map((b) => [b.label, b.value])).toEqual([['FT8', 2], ['CW', 1], ['Outros', 2]]);
    expect(byGroup(LOG, { PHONE: 'Fonia', CW: 'CW', DIGI: 'Digital' }).map((b) => b.value)).toEqual([1, 1, 3]);
  });
  it('hora UTC, países e continentes', () => {
    const h = byHour(LOG);
    expect(h).toHaveLength(24);
    expect(h[10].value).toBe(2);
    expect(h[0].value).toBe(1);
    expect(h[23].value).toBe(1);
    expect(byCountry(LOG, 1, 'Outros').map((b) => [b.label, b.value])).toEqual([['United States', 2], ['Outros', 3]]);
    expect(byContinent(LOG, { NA: 'América do Norte' })[0]).toMatchObject({ label: 'América do Norte', value: 2 });
  });
  it('resumo', () => {
    expect(summary(LOG)).toEqual({ qsos: 5, calls: 4, countries: 4, days: 5 - 1, busiestDay: { day: '2024-07-02', n: 2 } });
  });
});

it('últimos 12 meses: o total é a soma das barras do gráfico', () => {
  const now = new Date('2026-12-16T12:00:00Z');
  const log = [q('A1A', '2025-12-20T10:00:00Z', '20m', 'CW'), q('B1B', '2026-01-01T00:00:00Z', '20m', 'CW'), q('C1C', '2026-12-16T11:00:00Z', '20m', 'CW')];
  const part = periodFilter(log, '12m', now);
  const keys = monthKeys('12m', now);
  expect(part.map((x) => x.call)).toEqual(['B1B', 'C1C']);
  expect(byMonth(part, keys, Array(12).fill('')).reduce((s, b) => s + b.value, 0)).toBe(summary(part).qsos);
});
