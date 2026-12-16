import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const m = new Map<string, string>();
  (globalThis as unknown as { localStorage: unknown }).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
});
import csv from '../data/cty.csv?raw';
import { CtyDb } from './dxcc';
import { decodeText } from './fileio';
import { parseAdif } from './adif';
import { keepStatus } from './qsodiff';
import type { Qso } from './types';

describe('varredura final da 0.31.6', () => {
  const db = CtyDb.parse(csv);
  it.each([
    ['9A1AA/3', 'Croatia'], ['4X1AB/2', 'Israel'], ['2E0ABC/4', 'England'], ['9M2AA/6', 'East Malaysia'], ['SV1AA/9', 'Crete'],
    ['LU1ABC/D', 'Argentina'], ['LU5ABC/X', 'Argentina'], ['LU1ABC/W', 'Argentina'], ['LU1ABC/F', 'Argentina'], ['3D2AG/5', 'Fiji'],
    ['W1ABC/4', 'United States'], ['KH6AA/4', 'United States'], ['KH6AA/6', 'Hawaii'], ['W1AW/KH6', 'Hawaii'], ['PR8EP/JOTA', 'Brazil'],
    ['PY8/PR8EP', 'Brazil'], ['EA1AA/8', 'Canary Islands'], ['F/PR8EP', 'France'], ['PR8EP/3', 'Brazil'], ['UA9AA/3', 'European Russia'],
  ])('%s é %s', (c, name) => expect(db.lookup(c)?.name).toBe(name));
  it('LU/Z e /MM não contam país', () => {
    expect(db.lookup('LU1ABC/Z')).toBeUndefined();
    expect(db.lookup('PR8EP/MM')).toBeUndefined();
  });

  it('arquivo em Windows-1252 mantém os acentos; UTF-8 também', () => {
    const adi = '<EOH><CALL:5>PR8EP<QTH:8>São Luís<EOR>';
    const ansi = Uint8Array.from([...adi].map((c) => c.charCodeAt(0)));
    expect(decodeText(ansi)).toBe(adi);
    expect(parseAdif(decodeText(ansi)).records[0].QTH).toBe('São Luís');
    expect(decodeText(new TextEncoder().encode('São Luís'))).toBe('São Luís');
    // um byte estragado num arquivo UTF-8 não estraga o resto
    expect(decodeText(Uint8Array.from([...new TextEncoder().encode('São Luís, Bacabal é'), 0xe3]))).toContain('São Luís, Bacabal é');
  });

  it('voltar a uma versão antiga não perde a confirmação que chegou depois', () => {
    const old = { call: 'W1AW', start: '', band: '20m', mode: 'CW', comment: 'a', extra: { NOTES: 'x' } } as Qso;
    const cur = { ...old, comment: 'b', lotwRcvd: 'Y', extra: { LOTW_QSLRDATE: '20261201' } } as Qso;
    const r = keepStatus(old, cur);
    expect([r.comment, r.lotwRcvd, r.extra.NOTES, r.extra.LOTW_QSLRDATE]).toEqual(['a', 'Y', 'x', '20261201']);
  });
});
