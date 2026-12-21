/** 0.34.3: forma única de modo e hora (A04, A05, A06, N01), banda x frequência (S03), RST no CSV (N02) e potência com unidade (N05). */
import { describe, expect, it } from 'vitest';
import { importPlan, parseAdif, qsoToRecord, recordToQso, writeAdif } from './adif';
import { fromAdifMode } from './bands';
import { parseCsv } from './importers';
import { bandConflict, typedPower } from './qsoentry';
import { canonUtc, readRows, validStart } from './store';
import type { Qso } from './types';

const Q = (x: Partial<Qso> = {}): Qso => ({ call: 'K1ABC', start: '2026-05-10T12:00:30Z', band: '20m', mode: 'FT8', extra: {}, ...x });
const row = (id: number, q: Partial<Qso>) => ({ id, data: JSON.stringify({ call: 'K1ABC', band: '20m', mode: 'FT8', extra: {}, ...q }) });
const back = (log: Qso[]) => parseAdif(writeAdif(log)).records.map(recordToQso).filter(Boolean) as Qso[];

describe('modo pela forma única (A04, N01)', () => {
  it('USB/LSB do ADIF antigo viram SSB com a banda lateral no submodo', () => {
    expect(fromAdifMode('USB')).toEqual({ mode: 'SSB', submode: 'USB' });
    expect(fromAdifMode(' lsb ')).toEqual({ mode: 'SSB', submode: 'LSB' });
    expect(recordToQso({ CALL: 'K1ABC', QSO_DATE: '20260510', TIME_ON: '1200', BAND: '20m', MODE: 'USB' })).toMatchObject({ mode: 'SSB', submode: 'USB' });
  });

  it('A04: SSB do log e USB do arquivo são o mesmo QSO', () => {
    const log = [Q({ id: 1, mode: 'SSB', start: '2026-05-10T12:00:00Z' })];
    const inc = recordToQso({ CALL: 'K1ABC', QSO_DATE: '20260510', TIME_ON: '1200', BAND: '20m', MODE: 'USB' })!;
    expect(importPlan(log, [inc]).fresh).toHaveLength(0);
  });

  it('N01: o banco antigo com MFSK+FT4 (ou USB) abre como FT4 (ou SSB), e o backup reimportado não duplica', () => {
    const log = readRows([row(1, { start: '2026-05-10T12:00:30Z', mode: 'MFSK', submode: 'FT4' }), row(2, { start: '2026-05-10T12:05:00Z', mode: 'USB' })], []);
    expect(log.map((q) => [q.mode, q.submode])).toEqual([['FT4', undefined], ['SSB', 'USB']]);
    expect(importPlan(log, back(log)).fresh).toHaveLength(0);
  });

  it('a busca de repetido não depende de o QSO do log ter passado pelo banco', () => {
    const log = [Q({ id: 1, mode: 'MFSK', submode: 'FT4' })];
    expect(importPlan(log, back(log)).fresh).toHaveLength(0);
  });
});

describe('hora pela forma única (A05, A06)', () => {
  it('canonUtc completa segundos e Z, e recusa data que não existe', () => {
    expect(canonUtc('2026-12-18T12:00Z')).toBe('2026-12-18T12:00:00Z');
    expect(canonUtc('2026-12-18T12:00')).toBe('2026-12-18T12:00:00Z');
    expect(canonUtc('2026-12-18 12:00:07.5')).toBe('2026-12-18T12:00:07Z');
    expect(canonUtc('2026-02-30T12:00:00Z')).toBeUndefined();
    expect(validStart('2026-12-18T24:00:00Z')).toBe(false);
  });

  it('A05: QSO sem segundos no banco exporta TIME_ON válido e volta', () => {
    const [q] = readRows([row(1, { start: '2026-12-18T12:00Z' })], []);
    expect(q.start).toBe('2026-12-18T12:00:00Z');
    expect(qsoToRecord(Q({ start: '2026-12-18T12:00Z' })).TIME_ON).toBe('120000');
    expect(back([q])[0].start).toBe('2026-12-18T12:00:00Z');
  });

  it('A06: hora sem Z é UTC, não a hora do PC', () => {
    const [q] = readRows([row(1, { start: '2026-12-18T12:00', end: '2026-12-18T12:05' })], []);
    expect(q.start).toBe('2026-12-18T12:00:00Z');
    expect(q.end).toBe('2026-12-18T12:05:00Z');
    expect(Date.parse(q.start)).toBe(Date.UTC(2026, 11, 18, 12, 0, 0));
  });

  it('fim estragado sai; o QSO continua', () => {
    const [q] = readRows([row(1, { start: '2026-12-18T12:00:00Z', end: 'ontem' })], []);
    expect(q.start).toBe('2026-12-18T12:00:00Z');
    expect(q.end).toBeUndefined();
  });
});

describe('formulário (S03, N05)', () => {
  it('S03: frequência de outra banda é apontada; sem frequência ou fora de banda, nada', () => {
    expect(bandConflict(7.074, '20m')).toBe('40m');
    expect(bandConflict(14.074, '20m')).toBeUndefined();
    expect(bandConflict(undefined, '20m')).toBeUndefined();
    expect(bandConflict(12.5, '20m')).toBeUndefined();
  });

  it('N05: potência com unidade, como no resto do programa', () => {
    expect(typedPower('100W')).toBe(100);
    expect(typedPower('5 W')).toBe(5);
    expect(typedPower('0,5')).toBe(0.5);
    expect(typedPower('1,5 kW')).toBe(1500);
    expect(typedPower('0')).toBe(0);
    expect(typedPower('')).toBeUndefined();
    expect(typedPower('QRP')).toBeNull();
    expect(typedPower('-5')).toBeNull();
  });
});

describe('CSV em português (N02)', () => {
  it('"RST Env" e "RST Rec" são reconhecidos', () => {
    const r = parseCsv('Indicativo,Data,Hora UTC,Banda,Modo,RST Env,RST Rec\nPY2AA,10/12/2026,09:05,2m,FM,59,57');
    expect(r.ignored).toEqual([]);
    expect(r.records[0]).toMatchObject({ RST_SENT: '59', RST_RCVD: '57' });
  });
});
