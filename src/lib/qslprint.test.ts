import { describe, expect, it } from 'vitest';
import {
  LABEL_LAYOUTS,
  cardsHtml,
  defaultCard,
  defaultLabelOptions,
  footerFor,
  groupForLabels,
  labelsHtml,
  markSent,
  maxRowsFor,
  paperFilter,
  qslDate,
  qslTime,
} from './qslprint';
import type { Qso } from './types';
import { emptyStation } from './settings';

const st = { ...emptyStation, call: 'PR8EP', name: 'Luc', qth: 'Bacabal', grid: 'GI75', txPwr: 100 };
const q = (call: string, start: string, more: Partial<Qso> = {}): Qso => ({ call, start, band: '20m', mode: 'SSB', extra: {}, ...more });

describe('QSL de papel', () => {
  it('data e hora no jeito de cartão', () => {
    expect(qslDate('2026-12-08T13:05:00Z')).toBe('08 DEC 2026');
    expect(qslTime('2026-12-08T13:05:00Z')).toBe('1305');
  });

  it('junta o mesmo indicativo e respeita o limite por etiqueta', () => {
    const g = groupForLabels(
      [q('K1ABC', '2026-01-03T00:00:00Z'), q('DL1X', '2026-01-01T00:00:00Z'), q('K1ABC', '2026-01-01T00:00:00Z'), q('K1ABC', '2026-01-02T00:00:00Z')],
      2,
    );
    expect(g.map((x) => x.map((y) => y.call + y.start.slice(8, 10)))).toEqual([['DL1X01'], ['K1ABC01', 'K1ABC02'], ['K1ABC03']]);
  });

  it('QSL via separa a etiqueta', () => {
    const g = groupForLabels([q('3Y0J', '2026-01-01T00:00:00Z', { extra: { QSL_VIA: 'LA7GIA' } }), q('3Y0J', '2026-01-02T00:00:00Z')], 3);
    expect(g.length).toBe(2);
  });

  it('as folhas cabem no papel', () => {
    for (const l of LABEL_LAYOUTS) {
      const pw = l.page === 'A4' ? 210 : 215.9;
      const ph = l.page === 'A4' ? 297 : 279.4;
      expect(l.left + (l.cols - 1) * l.hPitch + l.w, l.id).toBeLessThanOrEqual(pw);
      expect(l.top + (l.rows - 1) * l.vPitch + l.h, l.id).toBeLessThanOrEqual(ph + 0.01);
      expect(maxRowsFor(l)).toBeGreaterThanOrEqual(3);
    }
  });

  it('pula etiquetas usadas e quebra a página', () => {
    const many = Array.from({ length: 40 }, (_, i) => q(`PY${i}AA`, '2026-01-01T00:00:00Z'));
    const html = labelsHtml(many, st, { ...defaultLabelOptions, skip: 30 });
    expect((html.match(/class="lb"/g) ?? []).length).toBe(40);
    expect((html.match(/class="pg"/g) ?? []).length).toBe(3); // 33 por folha: 3 + 33 + 4
  });

  it('pede ou agradece o cartão', () => {
    expect(footerFor([q('A', 'x', { qslRcvd: 'Y' })], '')).toMatch(/^TNX/);
    expect(footerFor([q('A', 'x')], '')).toMatch(/^PSE/);
    expect(footerFor([q('A', 'x')], 'Via bureau')).toBe('Via bureau');
  });

  it('não deixa HTML do log entrar na página', () => {
    const html = labelsHtml([q('<b>X', '2026-01-01T00:00:00Z')], st, defaultLabelOptions);
    expect(html).toContain('&lt;b&gt;X');
  });

  it('cartão: 3 por folha A4 ou um por página', () => {
    const qs = Array.from({ length: 4 }, (_, i) => q(`EA${i}X`, '2026-01-01T00:00:00Z'));
    const d = defaultCard(st);
    expect((cardsHtml(qs, st, d).match(/class="sheet"/g) ?? []).length).toBe(2);
    expect((cardsHtml(qs, st, { ...d, paper: 'card' }).match(/class="sheet one"/g) ?? []).length).toBe(4);
    expect(cardsHtml(qs, st, d)).toContain('PR8EP');
  });

  it('usa o indicativo com que o QSO foi feito, separando os de indicativos diferentes', () => {
    const qs = [q('K1ABC', '2026-01-01T00:00:00Z', { stationCall: 'PR8EP/P' }), q('K1ABC', '2026-01-02T00:00:00Z', { stationCall: 'PR8EP' }), q('K1ABC', '2026-01-03T00:00:00Z')];
    const labels = labelsHtml(qs, st, defaultLabelOptions);
    expect((labels.match(/de PR8EP\/P</g) ?? []).length).toBe(1);
    expect((labels.match(/de PR8EP</g) ?? []).length).toBe(1); // sem indicativo gravado = o da estação ativa
    const cards = cardsHtml(qs, st, defaultCard(st));
    expect((cards.match(/>PR8EP\/P<\/div>/g) ?? []).length).toBe(1);
    expect((cards.match(/>PR8EP<\/div>/g) ?? []).length).toBe(1);
  });

  it('não inventa RST', () => {
    const qs = [q('K1ABC', '2026-01-01T00:00:00Z'), q('DL1X', '2026-01-01T00:00:00Z', { mode: 'CW' })];
    for (const html of [labelsHtml(qs, st, defaultLabelOptions), cardsHtml(qs, st, defaultCard(st))]) {
      expect(html).not.toMatch(/<td>59{1,2}<\/td>/);
      expect((html.match(/<td>—<\/td>/g) ?? []).length).toBe(2);
    }
  });

  it('filtros e marcar como enviado', () => {
    expect(paperFilter(q('A', 'x', { qslSent: 'R' }), 'pedidos')).toBe(true);
    expect(paperFilter(q('A', 'x', { qslRcvd: 'Y', qslSent: 'N' }), 'recebidos')).toBe(true);
    expect(paperFilter(q('A', 'x', { qslRcvd: 'Y', qslSent: 'Y' }), 'recebidos')).toBe(false);
    expect(paperFilter(q('A', 'x', { qslSent: 'N' }), 'pendentes')).toBe(true);
    expect(paperFilter(q('A', 'x', { qslSent: 'I' }), 'pendentes')).toBe(false);
    const m = markSent(q('A', 'x'), new Date('2026-12-08T10:00:00Z'));
    expect(m.qslSent).toBe('Y');
    expect(m.extra.QSL_SDATE).toBe('20261208');
  });
});
