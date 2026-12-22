/**
 * Listas oficiais de referências (POTA, SOTA, WWFF, IOTA): de onde baixar e como ler cada uma.
 * Guardamos só [código, nome] das referências válidas hoje.
 */
import { t } from './i18n';
import { splitCsv } from './importers';

export type RefListId = 'pota' | 'sota' | 'wwff' | 'iota';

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
  iota: { id: 'iota', name: 'IOTA', url: 'https://www.iota-world.org/islands-on-the-air/downloads/download-file.html?path=fulllist.json', unit: 'grupos de ilhas' },
};

/** A lista do IOTA vem em JSON: [{ refno: "SA-016", name: "…", sub_groups: [{ status }] }]. */
function parseIota(text: string): [string, string][] {
  const data: unknown = JSON.parse(text);
  if (!Array.isArray(data)) throw new Error(t('a lista do {0} veio sem os grupos', 'IOTA'));
  const out: [string, string][] = [];
  for (const g of data as { refno?: unknown; name?: unknown; sub_groups?: { status?: unknown }[] }[]) {
    const ref = typeof g?.refno === 'string' ? g.refno.trim().toUpperCase() : '';
    if (!/^[A-Z]{2}-\d{3}$/.test(ref)) continue;
    // grupo em que nenhum subgrupo vale mais (todos "Deleted"/"Withdrawn") fica de fora
    const subs = Array.isArray(g.sub_groups) ? g.sub_groups : [];
    if (subs.length && !subs.some((x) => String(x?.status || 'Active').toLowerCase() === 'active')) continue;
    out.push([ref, typeof g.name === 'string' ? g.name.trim() : '']);
  }
  return out;
}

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
  if (id === 'iota') return parseIota(s);
  // o do SOTA começa com uma linha de título antes do cabeçalho
  if (id === 'sota' && !/^SummitCode/i.test(s)) s = s.slice(s.indexOf('\n') + 1);
  const rows = splitCsv(s, ',');
  if (rows.length < 2) return [];
  const head = rows[0];
  const out: [string, string][] = [];
  if (id === 'pota') {
    const [r, n, a, loc] = [col(head, 'reference'), col(head, 'name'), col(head, 'active'), col(head, 'locationDesc')];
    if (r < 0 || n < 0) throw new Error(t('a lista do {0} veio sem as colunas {1}', 'POTA', 'reference/name'));
    for (const row of rows.slice(1)) {
      const ref = (row[r] ?? '').trim().toUpperCase();
      if (!ref || (a >= 0 && row[a] === '0')) continue;
      const where = loc >= 0 ? (row[loc] ?? '').trim() : '';
      out.push([ref, where ? `${(row[n] ?? '').trim()} (${where})` : (row[n] ?? '').trim()]);
    }
  } else if (id === 'sota') {
    const [r, n, reg, from, to] = [col(head, 'SummitCode'), col(head, 'SummitName'), col(head, 'RegionName'), col(head, 'ValidFrom'), col(head, 'ValidTo')];
    if (r < 0 || n < 0) throw new Error(t('a lista do {0} veio sem as colunas {1}', 'SOTA', 'SummitCode/SummitName'));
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
    if (r < 0 || n < 0) throw new Error(t('a lista do {0} veio sem as colunas {1}', 'WWFF', 'reference/name'));
    for (const row of rows.slice(1)) {
      const ref = (row[r] ?? '').trim().toUpperCase();
      if (!ref || (st >= 0 && (row[st] ?? '').trim().toLowerCase() !== 'active')) continue;
      out.push([ref, (row[n] ?? '').trim()]);
    }
  }
  return out;
}
