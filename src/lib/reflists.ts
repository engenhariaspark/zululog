/**
 * Listas oficiais de referências (POTA, SOTA, WWFF): de onde baixar e como ler o CSV de cada uma.
 * Guardamos só [código, nome] das referências válidas hoje.
 */
import { splitCsv } from './importers';

export type RefListId = 'pota' | 'sota' | 'wwff';

export interface RefListSource {
  id: RefListId;
  name: string;
  url: string;
  /** palavra para "N parques" */
  unit: string;
}

export const REF_SOURCES: Record<RefListId, RefListSource> = {
  pota: { id: 'pota', name: 'POTA', url: 'https://pota.app/all_parks_ext.csv', unit: 'parques' },
  sota: { id: 'sota', name: 'SOTA', url: 'https://storage.sota.org.uk/summitslist.csv', unit: 'cumes' },
  wwff: { id: 'wwff', name: 'WWFF', url: 'https://wwff.co/wwff-data/wwff_directory.csv', unit: 'referências' },
};

/** Coluna pelo nome do cabeçalho (sem diferença de maiúsculas). */
function col(head: string[], name: string): number {
  return head.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
}

/** dd/mm/aaaa → aaaa-mm-dd (vazio se não der). */
function dmy(v: string): string {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
}

/** Lê o CSV baixado; `today` (aaaa-mm-dd) tira os cumes SOTA que já saíram ou ainda não valem. */
export function parseRefList(id: RefListId, text: string, today = new Date().toISOString().slice(0, 10)): [string, string][] {
  let s = text.replace(/^﻿/, '');
  // o do SOTA começa com uma linha de título antes do cabeçalho
  if (id === 'sota' && !/^SummitCode/i.test(s)) s = s.slice(s.indexOf('\n') + 1);
  const rows = splitCsv(s, ',');
  if (rows.length < 2) return [];
  const head = rows[0];
  const out: [string, string][] = [];
  if (id === 'pota') {
    const [r, n, a, loc] = [col(head, 'reference'), col(head, 'name'), col(head, 'active'), col(head, 'locationDesc')];
    if (r < 0 || n < 0) throw new Error('lista do POTA sem as colunas reference/name');
    for (const row of rows.slice(1)) {
      const ref = (row[r] ?? '').trim().toUpperCase();
      if (!ref || (a >= 0 && row[a] === '0')) continue;
      const where = loc >= 0 ? (row[loc] ?? '').trim() : '';
      out.push([ref, where ? `${(row[n] ?? '').trim()} (${where})` : (row[n] ?? '').trim()]);
    }
  } else if (id === 'sota') {
    const [r, n, reg, from, to] = [col(head, 'SummitCode'), col(head, 'SummitName'), col(head, 'RegionName'), col(head, 'ValidFrom'), col(head, 'ValidTo')];
    if (r < 0 || n < 0) throw new Error('lista do SOTA sem as colunas SummitCode/SummitName');
    for (const row of rows.slice(1)) {
      const ref = (row[r] ?? '').trim().toUpperCase();
      if (!ref) continue;
      const until = to >= 0 ? dmy(row[to] ?? '') : '';
      if (until && until < today) continue;
      // cume que ainda vai começar a valer
      if (from >= 0 && dmy(row[from] ?? '') > today) continue;
      const region = reg >= 0 ? (row[reg] ?? '').trim() : '';
      out.push([ref, region ? `${(row[n] ?? '').trim()} (${region})` : (row[n] ?? '').trim()]);
    }
  } else {
    const [r, n, st] = [col(head, 'reference'), col(head, 'name'), col(head, 'status')];
    if (r < 0 || n < 0) throw new Error('lista do WWFF sem as colunas reference/name');
    for (const row of rows.slice(1)) {
      const ref = (row[r] ?? '').trim().toUpperCase();
      if (!ref || (st >= 0 && (row[st] ?? '').trim().toLowerCase() !== 'active')) continue;
      out.push([ref, (row[n] ?? '').trim()]);
    }
  }
  return out;
}
