import { describe, expect, it } from 'vitest';
import { endIso, entryExtra, parseUtc, typedMhz } from './qsoentry';
import { emptyDraft, nextDraft } from './qsoentry';

const now = new Date('2026-12-10T15:20:30Z');

describe('entrada do QSO', () => {
  it('lê data e hora UTC', () => {
    expect(parseUtc('2026-12-10', '1432', now)).toBe('2026-12-10T14:32:00Z');
    expect(parseUtc('', '0905', now)).toBe('2026-12-10T09:05:00Z');
    expect(parseUtc('2026-12-10', '', now)).toBe('2026-12-10T15:20:30Z');
    expect(parseUtc('10/12/2026', '1432', now)).toBeNull();
    expect(parseUtc('2026-12-10', '2575', now)).toBeNull();
  });

  it('fim do QSO', () => {
    const s = '2026-12-10T15:10:00Z';
    expect(endIso(s, '', '', false, now)).toBe('2026-12-10T15:20:30Z');
    // QSO antigo digitado à mão: fim = início
    expect(endIso('2026-11-01T10:00:00Z', '', '', true, now)).toBe('2026-11-01T10:00:00Z');
    // fim digitado só com a hora usa o dia do início
    expect(endIso('2026-11-01T10:00:00Z', '', '1012', true, now)).toBe('2026-11-01T10:12:00Z');
    // fim antes do início: erro, não some calado
    expect(endIso(s, '', '1500', false, now)).toBeNull();
    expect(endIso(s, '2026-12-09', '2300', false, now)).toBeNull();
    // virou o dia
    expect(endIso('2026-11-01T23:58:00Z', '', '0003', true, now)).toBe('2026-11-02T00:03:00Z');
    expect(endIso('2026-12-31T23:58:00Z', '2027-01-01', '0003', true, now)).toBe('2027-01-01T00:03:00Z');
    expect(endIso(s, 'xx', '1500', false, now)).toBeNull();
  });

  it('hora digitada errada não vira a hora de agora', () => {
    for (const t of ['abc', '1234567', '12h', '143', '-1432', '14:3', '25:00']) expect(parseUtc('2026-12-10', t, now), t).toBeNull();
    for (const t of ['14:32', '1432Z', '143200', '14:32:00']) expect(parseUtc('2026-12-10', t, now), t).toBe('2026-12-10T14:32:00Z');
    expect(endIso('2026-12-10T10:00:00Z', '', 'abc', true, now)).toBeNull();
  });

  it('frequência digitada', () => {
    expect(['', '14,074', '-14.074', '0', 'abc'].map((v) => typedMhz(v))).toEqual([undefined, 14.074, null, null, null]);
  });

  it('nota e RX vão para o ADIF', () => {
    expect(entryExtra(' sked ', '', '')).toEqual({ NOTES: 'sked' });
    expect(entryExtra('', '14,2', '')).toEqual({ FREQ_RX: '14.2', BAND_RX: '20m' });
    expect(entryExtra('', '435.8', '')).toEqual({ FREQ_RX: '435.8', BAND_RX: '70cm' });
    expect(entryExtra('', '', '')).toEqual({});
  });

  it('cadeados mantêm os campos no próximo QSO', () => {
    const d = { ...emptyDraft(), call: 'PY2AA', comment: 'POTA', note: 'n', date: '2026-11-01', time: '1000', rxFreq: '14.2', rxBand: '20m' };
    const solto = nextDraft(d, {});
    expect([solto.call, solto.comment, solto.note, solto.date, solto.rxFreq]).toEqual(['', '', '', '', '']);
    const preso = nextDraft(d, { comment: true, note: true, start: true, rxFreq: true });
    expect([preso.call, preso.comment, preso.note, preso.date, preso.time, preso.rxFreq]).toEqual(['', 'POTA', 'n', '2026-11-01', '1000', '14.2']);
  });
});
