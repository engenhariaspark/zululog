/**
 * Diplomas criados pelo usuário (os da LABRE, de clubes, de um estado…): qual campo do QSO conta,
 * a lista de referências (código e nome) e as confirmações aceitas. Viram um AwardDef comum.
 */
import { t } from './i18n';
import type { AwardDef, AwardItemRef, ConfirmBy } from './awards';
import type { Qso } from './types';

export type CustomMatch = 'exact' | 'prefix' | 'contains';

export interface CustomAward {
  id: string;
  name: string;
  /** Campo ADIF (STATE, CNTY, SIG_INFO, GRIDSQUARE, CALL, QTH, COMMENT, NOTES, DXCC…). */
  field: string;
  /**
   * exact: o valor do campo é o código (pode ter vários separados por vírgula);
   * prefix: o campo começa com o código (ex.: indicativo PY8 → área 8);
   * contains: o código aparece no meio do campo (ex.: comentário "DIB-123").
   */
  match: CustomMatch;
  /** Só QSOs com este SIG (ex.: DME); vazio = todos. */
  sig: string;
  /** Só QSOs destas entidades DXCC (números); vazio = todas. */
  dxcc: number[];
  /** Só QSOs a partir desta data (aaaa-mm-dd); vazio = todos. */
  from: string;
  /** Referências [código, nome]; vazia = lista aberta (conta qualquer valor do campo). */
  refs: [string, string][];
  confirm: ConfirmBy;
  goal: number;
  notes: string;
}

export const CUSTOM_FIELDS: [string, string][] = [
  ['STATE', t('Estado / província (STATE)')],
  ['CNTY', t('Condado / município (CNTY)')],
  ['SIG_INFO', t('Referência de atividade (SIG_INFO)')],
  ['CALL', t('Indicativo')],
  ['GRIDSQUARE', t('Grid (4 letras)')],
  ['QTH', t('QTH / cidade')],
  ['IOTA', 'IOTA'],
  ['DXCC', t('Entidade DXCC (número)')],
  ['CQZ', t('Zona CQ')],
  ['ITUZ', t('Zona ITU')],
  ['COMMENT', t('Comentário')],
  ['NOTES', t('Nota')],
];

/** Valor do campo no QSO (campos próprios do Papa Yankee Logger ou do extra do ADIF). */
export function fieldValue(q: Qso, field: string): string {
  switch (field.toUpperCase()) {
    case 'CALL':
      return q.call;
    case 'GRIDSQUARE':
      return (q.grid ?? '').slice(0, 4);
    case 'QTH':
      return q.qth ?? '';
    case 'NAME':
      return q.name ?? '';
    case 'COMMENT':
      return q.comment ?? '';
    case 'DXCC':
      return q.dxcc ? String(q.dxcc) : '';
    case 'CQZ':
      return q.cqz ? String(q.cqz) : '';
    case 'ITUZ':
      return q.ituz ? String(q.ituz) : '';
    case 'CONT':
      return q.cont ?? '';
    case 'COUNTRY':
      return q.country ?? '';
    default:
      return q.extra?.[field.toUpperCase()] ?? '';
  }
}

const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();

/**
 * Lista de referências colada ou de um arquivo: uma por linha, "CÓDIGO;Nome", "CÓDIGO,Nome",
 * "CÓDIGO<tab>Nome" ou só o código. Códigos que valem o mesmo vão juntos com | ("MA|MARANHAO;Maranhão").
 * Linhas com # são comentário; a 1ª linha pode ser cabeçalho. Código com vírgula ("CA,Los Angeles", do campo
 * CNTY) vai entre aspas ou separado do nome por ; ou tab; com `field` = CNTY, "CA,Los Angeles" já é um código só.
 */
export function parseRefText(text: string, field = ''): [string, string][] {
  const out = new Map<string, string>();
  for (const raw of text.replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const county = field.toUpperCase() === 'CNTY' && !/[;\t"]/.test(line) && /^[A-Za-z]{2}\s*,/.test(line);
    const m = county
      ? [line, line]
      : (/^"([^"]+)"\s*(?:[;,\t]\s*"?(.*?)"?\s*)?$/.exec(line) ?? (/[;\t]/.test(line) ? /^([^;\t"]+?)\s*[;\t]\s*"?(.*?)"?\s*$/ : /^"?([^,"]+)"?\s*(?:,\s*"?(.*?)"?\s*)?$/).exec(line));
    if (!m) continue;
    const code = m[1].trim().replace(/\s*,\s*/g, ',').toUpperCase();
    if (/^(C[ÓO]DIGO|CODE|REF|REFER[ÊE]NCIA|REFERENCE)$/i.test(code)) continue;
    if (!out.has(code)) out.set(code, (m[2] ?? '').trim());
  }
  return [...out];
}

export const refsToText = (refs: [string, string][]) => refs.map(([c, n]) => (n ? `${c};${n}` : c.includes(',') ? `"${c}"` : c)).join('\n');

/** Índice da lista: cada código alternativo (A|B|C) aponta para a referência (o 1º código). */
export interface RefIndex {
  alias: Map<string, string>;
  /** chave → [código para mostrar, nome] */
  info: Map<string, [string, string]>;
}

export function refIndex(refs: [string, string][]): RefIndex {
  const alias = new Map<string, string>();
  const info = new Map<string, [string, string]>();
  for (const [code, name] of refs) {
    const alts = code.split('|').map(norm).filter(Boolean);
    if (!alts.length) continue;
    const key = alts[0];
    if (!info.has(key)) info.set(key, [code.split('|')[0].trim(), name]);
    for (const a of alts) if (!alias.has(a)) alias.set(a, key);
  }
  return { alias, info };
}

const refLabel = (ix: RefIndex, key: string) => {
  const [code, name] = ix.info.get(key) ?? [key, ''];
  return name ? `${code} · ${name}` : code;
};

/** Itens que o QSO conta no diploma do usuário. */
export function customItems(c: CustomAward, q: Qso, index?: RefIndex): AwardItemRef[] {
  if (c.sig && norm(q.extra?.SIG ?? '') !== norm(c.sig)) return [];
  if (c.dxcc.length && (!q.dxcc || !c.dxcc.includes(q.dxcc))) return [];
  if (c.from && q.start.slice(0, 10) < c.from) return [];
  const raw = fieldValue(q, c.field);
  if (!raw.trim()) return [];
  const ix = index ?? refIndex(c.refs);
  const closed = ix.alias.size > 0;
  const item = (k: string): AwardItemRef => (closed ? { key: k, label: refLabel(ix, k) } : { key: k, label: k });
  if (c.match === 'exact') {
    const vals = raw
      .split(/[,;]+/)
      .map(norm)
      .filter(Boolean);
    // CNTY é "CA,Los Angeles": um valor só, com a vírgula dentro
    const whole = norm(raw.replace(/\s*,\s*/g, ','));
    if (!closed) return (c.field.toUpperCase() === 'CNTY' ? [whole] : [...new Set(vals)]).map(item);
    // o valor inteiro está na lista: é ele, e não também os pedaços
    const full = ix.alias.get(whole);
    if (full) return [item(full)];
    const keys = vals.map((v) => ix.alias.get(v)).filter((k): k is string => !!k);
    return [...new Set(keys)].map(item);
  }
  if (!closed) return [];
  const v = norm(raw);
  if (c.match === 'prefix') {
    let best = '';
    for (const a of ix.alias.keys()) if (v.startsWith(a) && a.length > best.length) best = a;
    return best ? [item(ix.alias.get(best)!)] : [];
  }
  const found = new Set<string>();
  for (const [a, k] of ix.alias) {
    const re = new RegExp(`(^|[^A-Z0-9])${a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Z0-9])`);
    if (re.test(v)) found.add(k);
  }
  return [...found].map(item);
}

/** O diploma do usuário como um diploma comum. */
export function customDef(c: CustomAward): AwardDef {
  const index = refIndex(c.refs);
  const fieldName = CUSTOM_FIELDS.find(([f]) => f === c.field.toUpperCase())?.[1] ?? c.field;
  return {
    id: c.id,
    name: c.name || t('Meu diploma'),
    total: 0,
    confirm: c.confirm,
    goal: c.goal || (c.refs.length || 100),
    hint: c.notes || t('Diploma criado por você: campo {0}', fieldName),
    column: t('Referência'),
    empty: c.refs.length ? t('Nenhum QSO conta para este diploma ainda.') : t('Nenhum QSO com o campo {0} preenchido.', fieldName),
    sort: 'key',
    custom: true,
    items: (q) => customItems(c, q, index),
    all: index.info.size ? () => [...index.info.keys()].map((k) => [k, refLabel(index, k)] as [string, string]) : undefined,
  };
}

export function newCustomAward(): CustomAward {
  return {
    id: 'u:' + Math.random().toString(36).slice(2, 9),
    name: '',
    field: 'STATE',
    match: 'exact',
    sig: '',
    dxcc: [],
    from: '',
    refs: [],
    confirm: { lotw: true, qsl: true, eqsl: true },
    goal: 0,
    notes: '',
  };
}

/** Modelos prontos para começar. */
export const CUSTOM_TEMPLATES: { name: string; make: () => CustomAward }[] = [
  {
    name: t('Estados do Brasil'),
    make: () => ({
      ...newCustomAward(),
      name: t('Estados do Brasil'),
      field: 'STATE',
      dxcc: [108],
      goal: 27,
      notes: t('Os 26 estados e o DF (campo STATE do QSO, só QSOs com o Brasil)'),
      refs: [
        ['AC', 'Acre'], ['AL', 'Alagoas'], ['AP', 'Amapá'], ['AM', 'Amazonas'], ['BA', 'Bahia'], ['CE', 'Ceará'],
        ['DF', 'Distrito Federal'], ['ES', 'Espírito Santo'], ['GO', 'Goiás'], ['MA', 'Maranhão'], ['MT', 'Mato Grosso'],
        ['MS', 'Mato Grosso do Sul'], ['MG', 'Minas Gerais'], ['PA', 'Pará'], ['PB', 'Paraíba'], ['PR', 'Paraná'],
        ['PE', 'Pernambuco'], ['PI', 'Piauí'], ['RJ', 'Rio de Janeiro'], ['RN', 'Rio Grande do Norte'],
        ['RS', 'Rio Grande do Sul'], ['RO', 'Rondônia'], ['RR', 'Roraima'], ['SC', 'Santa Catarina'], ['SP', 'São Paulo'],
        ['SE', 'Sergipe'], ['TO', 'Tocantins'],
      ],
    }),
  },
  {
    name: t('Áreas de prefixo do Brasil'),
    make: () => ({
      ...newCustomAward(),
      name: t('Áreas de prefixo do Brasil'),
      field: 'CALL',
      match: 'prefix',
      dxcc: [108],
      goal: 10,
      notes: t('As 10 áreas (0 a 9) pelo número do prefixo; vale PP, PQ, PR, PS, PT, PU, PV, PW, PX, PY, ZV, ZW, ZX, ZY, ZZ'),
      refs: Array.from({ length: 10 }, (_, d) => [
        ['PP', 'PQ', 'PR', 'PS', 'PT', 'PU', 'PV', 'PW', 'PX', 'PY', 'ZV', 'ZW', 'ZX', 'ZY', 'ZZ'].map((p) => p + d).join('|'),
        t('Área {0}', d),
      ] as [string, string]),
    }),
  },
  { name: t('Em branco'), make: () => ({ ...newCustomAward(), name: t('Meu diploma') }) },
];

/** Arquivo para compartilhar com o clube (.json). */
export function exportCustom(c: CustomAward): string {
  const { id: _id, ...rest } = c;
  return JSON.stringify({ zululogDiploma: 1, ...rest }, null, 2);
}

export function importCustom(text: string): CustomAward {
  const v = JSON.parse(text);
  if (!v || v.zululogDiploma !== 1) throw new Error(t('o arquivo não é um diploma do Papa Yankee Logger'));
  const base = newCustomAward();
  return {
    ...base,
    name: String(v.name ?? ''),
    field: String(v.field ?? 'STATE'),
    match: ['exact', 'prefix', 'contains'].includes(v.match) ? v.match : 'exact',
    sig: String(v.sig ?? ''),
    dxcc: Array.isArray(v.dxcc) ? v.dxcc.map(Number).filter((n: number) => n > 0) : [],
    from: String(v.from ?? ''),
    refs: Array.isArray(v.refs) ? v.refs.map((r: unknown) => (Array.isArray(r) ? [String(r[0]), String(r[1] ?? '')] : [String(r), ''])) : [],
    confirm: { ...base.confirm, ...(v.confirm ?? {}) },
    goal: Number(v.goal) || 0,
    notes: String(v.notes ?? ''),
  };
}
