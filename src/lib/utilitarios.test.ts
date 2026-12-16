import { describe, expect, it } from 'vitest';
import { rigModeFor } from './bands';
import { parseLazy, isCall } from './lazylog';
import { awardReport, awardReportCsv, logbookHtml } from './reports';
import { buildWebPage } from './webpage';
import { KOCH, duration, kochGroups, score, timing, toElements } from './cw';
import type { Qso, Station } from './types';

const DEF = { date: '2026-12-08', band: '20m', mode: 'SSB' };

describe('LazyLog', () => {
  it('reconhece indicativos', () => {
    expect(isCall('PY8EP')).toBe(true);
    expect(isCall('PR8EP/P')).toBe(true);
    expect(isCall('CE0Y/PY2XX')).toBe(true);
    expect(isCall('1305')).toBe(false);
    expect(isCall('SSB')).toBe(false);
  });

  it('banda, modo, hora e reportagens valem para as linhas seguintes', () => {
    const r = parseLazy('40m cw\n1305 py2abc 579 559 @João #gg66\n07 pu8xyz\n2359 lu1aaa\n02 ce3x', DEF);
    expect(r.errors).toEqual([]);
    expect(r.qsos.map((q) => [q.call, q.start, q.band, q.mode, q.rstSent, q.rstRcvd])).toEqual([
      ['PY2ABC', '2026-12-08T13:05:00Z', '40m', 'CW', '579', '559'],
      ['PU8XYZ', '2026-12-08T13:07:00Z', '40m', 'CW', '599', '599'],
      ['LU1AAA', '2026-12-08T23:59:00Z', '40m', 'CW', '599', '599'],
      ['CE3X', '2026-12-09T00:02:00Z', '40m', 'CW', '599', '599'],
    ]);
    expect(r.qsos[0].name).toBe('João');
    expect(r.qsos[0].grid).toBe('GG66');
  });

  it('frequência define a banda; data e comentário', () => {
    const r = parseLazy('date 10/12/2026\n7.074 ft8 1320 lu1aaa -10 -12 <primeiro FT8>\nday +\n0101 k1abc', DEF);
    expect(r.errors).toEqual([]);
    expect(r.qsos[0]).toMatchObject({ call: 'LU1AAA', band: '40m', freq: 7.074, mode: 'FT8', rstSent: '-10', rstRcvd: '-12', comment: 'primeiro FT8', start: '2026-12-10T13:20:00Z' });
    expect(r.qsos[1].start).toBe('2026-12-11T01:01:00Z');
  });

  it('mostra erro na linha que não entende', () => {
    const r = parseLazy('py2abc\n1300 py2abc xyz!', DEF);
    expect(r.qsos).toHaveLength(0);
    expect(r.errors.map((e) => e.line)).toEqual([1, 2]);
  });
});

const st: Station = { call: 'PR8EP', name: 'Edimilson', qth: 'Bacabal', grid: 'GI85', txPwr: 100 } as Station;
const q = (call: string, start: string, extra: Partial<Qso> = {}): Qso => ({ call, start, band: '20m', mode: 'SSB', extra: {}, ...extra });

describe('relatórios', () => {
  const log = [
    q('PY2AA', '2026-01-01T10:00:00Z', { dxcc: 108, country: 'Brazil' }),
    q('PY2BB', '2026-02-01T10:00:00Z', { dxcc: 108, country: 'Brazil', qslRcvd: 'Y' }),
    q('PY2CC', '2026-03-01T10:00:00Z', { dxcc: 108, country: 'Brazil', lotwRcvd: 'Y' }),
    q('LU1AA', '2026-01-05T10:00:00Z', { dxcc: 100, country: 'Argentina' }),
  ];
  const by = { lotw: true, qsl: true, eqsl: false };

  it('diploma: prefere o QSO confirmado pelo LoTW', () => {
    const rows = awardReport('dxcc', log, by, false);
    expect(rows.map((r) => [r.label, r.qso.call, r.via])).toEqual([
      ['Argentina', 'LU1AA', ''],
      ['Brazil', 'PY2CC', 'LoTW'],
    ]);
    expect(awardReport('dxcc', log, by, true)).toHaveLength(1);
    expect(awardReportCsv(rows)).toContain('Brazil;108;PY2CC;2026-03-01;10:00;20m;SSB;S;LoTW');
  });

  it('logbook numera e quebra as páginas', () => {
    const many = Array.from({ length: 50 }, (_, i) => q(`PY2A${String.fromCharCode(65 + (i % 26))}`, `2026-01-01T10:${String(i).padStart(2, '0')}:00Z`));
    const html = logbookHtml(many, st, { paper: 'a4p', title: '', wide: false });
    expect(html.match(/<section class="pg">/g)).toHaveLength(2);
    expect(html).toContain('<td class="n">50</td>');
    expect(html).toContain('1 / 2');
  });
});

describe('página web', () => {
  it('traz números, recentes e a busca', () => {
    const html = buildWebPage([q('PY2AA', '2026-01-01T10:00:00Z', { dxcc: 108, country: 'Brazil', lotwRcvd: 'Y' })], st, { title: '', recent: 10, search: true, hideTime: false, lang: 'pt', station: '' });
    expect(html).toContain('<h1>PR8EP</h1>');
    expect(html).toContain('PY2AA|2026-01-01|20m|SSB');
    expect(html).toContain('10:00Z');
    expect(html).not.toContain('</script><script'); // um só script
  });
  it('não deixa fechar o script pelo conteúdo do log', () => {
    const html = buildWebPage([q('PY2AA', '2026-01-01T10:00:00Z', { country: '</script>' })], st, { title: '', recent: 0, search: true, hideTime: true, lang: 'en', station: '' });
    expect(html.split('</script>').length).toBe(2);
  });
});

describe('CW', () => {
  it('Morse e tempos PARIS', () => {
    // PARIS = 50 unidades contando o espaço de palavra; sem ele, 43
    expect(toElements('PARIS').reduce((s, e) => s + e.units, 0)).toBe(43);
    expect(timing(20, 20).dot).toBeCloseTo(0.06);
    expect(duration('PARIS PARIS', 20, 20)).toBeCloseTo((43 * 2 + 7) * 0.06);
    // Farnsworth: espaço mais longo que o ponto
    const f = timing(20, 10);
    expect(f.gap).toBeGreaterThan(f.dot);
  });
  it('Koch e nota', () => {
    expect(KOCH.slice(0, 2)).toEqual(['K', 'M']);
    const g = kochGroups(2, 3, 5, () => 0);
    expect(g).toBe('KKKKK KKKKK KKKKK');
    expect(score('PY2ABC', 'PY2ABC')).toMatchObject({ pct: 100 });
    expect(score('PY2ABC', 'PY2AC').right).toBe(5);
  });
});

describe('modo do rádio pelo spot', () => {
  it('SSB conforme a banda, digitais em DATA-U', () => {
    expect(rigModeFor('SSB', 7.15)).toBe('LSB');
    expect(rigModeFor('SSB', 14.2)).toBe('USB');
    expect(rigModeFor('SSB', 5.357)).toBe('USB');
    expect(rigModeFor('SSB', 3.7)).toBe('LSB');
    expect(rigModeFor('CW', 14.025)).toBe('CW');
    expect(rigModeFor('FT8', 7.074)).toBe('DATA-U');
    expect(rigModeFor('RTTY', 14.08)).toBe('DATA-U');
    expect(rigModeFor('FM', 145.5)).toBe('FM');
    expect(rigModeFor('DIGITALVOICE', 145.5)).toBeUndefined();
  });
});
