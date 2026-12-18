/** 0.34.0: Manutenção e listas — lista IOTA, conferir/compactar o banco, limpar o cache das consultas. */
import { describe, expect, it, vi } from 'vitest';
vi.hoisted(() => {
  const m = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } });
});
vi.mock('./decodes.svelte', () => ({ beep: () => undefined, flash: async () => undefined, decodes: {} }));

import { fmtSize } from './app.svelte';
import { AWARDS } from './awards';
import { CallLookup } from './qrz';
import { REF_SOURCES, parseRefList } from './reflists';
import { SqliteStore, integrityProblems } from './store';

const IOTA = JSON.stringify([
  { refno: 'SA-016', name: 'Maranhao State Coast group', sub_groups: [{ status: 'Active' }] },
  { refno: 'af-001', name: ' Agalega Islands ', sub_groups: [{ status: '' }] },
  { refno: 'EU-999', name: 'Removido', sub_groups: [{ status: 'Deleted' }, { status: 'Withdrawn' }] },
  { refno: 'XX', name: 'Sem número' },
  { refno: 'NA-001', name: 'Sem subgrupos' },
]);

describe('lista IOTA', () => {
  it('lê o JSON do iota-world.org: código em maiúsculas, nome limpo, sem grupos que saíram', () => {
    expect(parseRefList('iota', IOTA)).toEqual([
      ['SA-016', 'Maranhao State Coast group'],
      ['AF-001', 'Agalega Islands'],
      ['NA-001', 'Sem subgrupos'],
    ]);
  });
  it('BOM no começo não atrapalha; arquivo que não é lista dá erro', () => {
    expect(parseRefList('iota', '﻿' + IOTA)).toHaveLength(3);
    expect(() => parseRefList('iota', '{"erro":1}')).toThrow();
    expect(() => parseRefList('iota', '<html>500</html>')).toThrow();
  });
  it('o diploma IOTA usa a lista e a fonte aponta para o iota-world.org', () => {
    expect(AWARDS.find((a) => a.id === 'iota')?.refList).toBe('iota');
    expect(REF_SOURCES.iota.url).toMatch(/^https:\/\/www\.iota-world\.org\//);
  });
});

describe('conferir e compactar o banco', () => {
  it('integrity_check: só "ok" é arquivo inteiro', () => {
    expect(integrityProblems([{ integrity_check: 'ok' }])).toEqual([]);
    expect(integrityProblems([{ integrity_check: 'OK' }])).toEqual([]);
    expect(integrityProblems([{ integrity_check: 'row 3 missing from index qso_call' }, { integrity_check: 'page 7 never used' }])).toHaveLength(2);
    expect(integrityProblems([])).toHaveLength(1);
  });

  function fakeDb(check: string[]) {
    const sql: string[] = [];
    let pages = 100;
    const db = {
      execute: async (q: string) => {
        sql.push(q);
        if (q === 'VACUUM') pages = 60;
        return {};
      },
      select: async <T,>(q: string): Promise<T> => {
        sql.push(q);
        if (q.startsWith('PRAGMA integrity_check')) return check.map((integrity_check) => ({ integrity_check })) as T;
        if (q === 'PRAGMA page_count') return [{ page_count: pages }] as T;
        if (q === 'PRAGMA page_size') return [{ page_size: 4096 }] as T;
        return [] as T;
      },
    };
    return { db, sql };
  }

  it('arquivo inteiro: compacta, otimiza e diz o tamanho antes e depois', async () => {
    const { db, sql } = fakeDb(['ok']);
    const r = await new SqliteStore(db).maintain();
    expect(r).toEqual({ ok: true, problems: [], before: 409600, after: 245760 });
    expect(sql).toContain('VACUUM');
    expect(sql).toContain('ANALYZE');
  });
  it('arquivo com defeito: não mexe em nada', async () => {
    const { db, sql } = fakeDb(['row 3 missing from index qso_call']);
    const r = await new SqliteStore(db).maintain();
    expect(r.ok).toBe(false);
    expect(r.problems).toEqual(['row 3 missing from index qso_call']);
    expect(sql).not.toContain('VACUUM');
    expect(sql).not.toContain('ANALYZE');
  });
  it('tamanho em B, KB e MB', () => {
    expect(fmtSize(900)).toBe('900 B');
    expect(fmtSize(1536)).toMatch(/^1[.,]5 KB$/);
    expect(fmtSize(2_400_000)).toMatch(/^2[.,]3 MB$/);
  });
});

describe('limpar o cache das consultas', () => {
  it('depois de limpar, a ficha é buscada de novo (e o login também)', async () => {
    const urls: string[] = [];
    const get = async (url: string) => {
      urls.push(url);
      if (url.includes('username=')) return '<QRZDatabase><Session><Key>abc</Key></Session></QRZDatabase>';
      return '<QRZDatabase><Callsign><call>PY2ABC</call><fname>Jose</fname></Callsign><Session><Key>abc</Key></Session></QRZDatabase>';
    };
    const c = new CallLookup({ service: 'qrz', user: 'pr8ep', password: 'x', fill: true }, get);
    await c.lookup('PY2ABC');
    await c.lookup('PY2ABC');
    expect(urls).toHaveLength(2); // login + 1 consulta; a 2ª veio do cache
    expect(c.clearCache()).toBe(1);
    await c.lookup('PY2ABC');
    expect(urls).toHaveLength(4);
    expect(c.clearCache()).toBe(1);
    expect(c.clearCache()).toBe(0);
  });
});
