/** Leitura e gravação de ADIF (.adi). Preserva todos os campos, inclusive os desconhecidos. */
import type { Qso } from './types';
import { bandOf, fromAdifMode, toAdifMode } from './bands';

export type AdifRecord = Record<string, string>;

export interface AdifFile {
  header: AdifRecord;
  records: AdifRecord[];
}

/** Fim do valor que começa em `from`, com o tamanho contado em letras ou em bytes UTF-8 (-1 = passa do fim do texto). */
function valueEnd(text: string, from: number, len: number, unit: 'letra' | 'byte'): number {
  let i = from;
  let n = 0;
  while (n < len && i < text.length) {
    const c = text.codePointAt(i)!;
    n += unit === 'letra' ? 1 : c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    i += c > 0xffff ? 2 : 1;
  }
  return n < len ? -1 : i;
}

/** Depois do valor só pode vir espaço e outro campo (ou o fim do arquivo). */
const NEXT_FIELD = /\s*(?:<[A-Za-z0-9_]+[:>]|$)/y;
function endsWell(text: string, at: number): boolean {
  NEXT_FIELD.lastIndex = at;
  return NEXT_FIELD.test(text);
}

/**
 * Onde termina o valor. Cada programa conta o tamanho de um jeito (letras, letras do Windows em que um
 * emoji vale 2, ou bytes do UTF-8): vale a contagem que cai certinho no próximo campo. Se nenhuma cai,
 * o tamanho está errado, e o valor para no próximo campo.
 */
function fieldEnd(text: string, from: number, len: number): number {
  const byLetter = valueEnd(text, from, len, 'letra');
  for (const end of [byLetter, from + len, valueEnd(text, from, len, 'byte')]) if (end >= 0 && end <= text.length && endsWell(text, end)) return end;
  const value = text.slice(from, byLetter < 0 ? undefined : byLetter);
  for (let lt = value.indexOf('<'); lt >= 0; lt = value.indexOf('<', lt + 1))
    if (/^<[A-Za-z0-9_]+[:>]/.test(text.slice(from + lt, from + lt + 60))) return from + lt;
  return from + value.length;
}

/** Lê um texto ADIF. */
export function parseAdif(text: string): AdifFile {
  const header: AdifRecord = {};
  const records: AdifRecord[] = [];
  let cur: AdifRecord = {};
  let inHeader = !text.trimStart().startsWith('<');
  const tag = /<([A-Za-z0-9_]+)(?::(\d+)(?::[A-Za-z])?)?>/g;
  let m: RegExpExecArray | null;
  while ((m = tag.exec(text))) {
    const name = m[1].toUpperCase();
    if (name === 'EOH') {
      inHeader = false;
      cur = {};
      continue;
    }
    if (name === 'EOR') {
      if (!inHeader && Object.keys(cur).length) records.push(cur);
      cur = {};
      continue;
    }
    if (m[2] === undefined) continue;
    const len = Number(m[2]);
    const startData = tag.lastIndex;
    const end = fieldEnd(text, startData, len);
    const value = text.slice(startData, end);
    tag.lastIndex = end;
    (inHeader ? header : cur)[name] = value.trim();
  }
  if (!inHeader && Object.keys(cur).length && cur.CALL) records.push(cur);
  return { header, records };
}

function adifDateTime(date?: string, time?: string): string | undefined {
  if (!date || !/^\d{8}$/.test(date) || date.slice(0, 4) < '1930') return undefined;
  if (!time || !/^(?:[01]\d|2[0-3])[0-5]\d(?:[0-5]\d)?$/.test(time)) return undefined;
  const t = time.padEnd(6, '0');
  const iso = `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}T${t.slice(0, 2)}:${t.slice(2, 4)}:${t.slice(4, 6)}Z`;
  const ms = Date.parse(iso);
  // Date.parse pode normalizar um dia inexistente (ex.: 31 de fevereiro).
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 19) !== iso.slice(0, 19)) return undefined;
  return iso;
}

function adifEnd(r: AdifRecord, start: string): string | undefined {
  const end = adifDateTime(r.QSO_DATE_OFF || r.QSO_DATE, r.TIME_OFF);
  if (!end || end >= start) return end;
  // ADIF: sem QSO_DATE_OFF, o QSO dura menos de 24 h e pode cruzar meia-noite.
  if (r.QSO_DATE_OFF) return undefined;
  const nextDay = new Date(Date.parse(end) + 86_400_000).toISOString();
  return nextDay.length === 24 ? nextDay.slice(0, 19) + 'Z' : undefined;
}

function num(v?: string): number | undefined {
  if (v === undefined || v === '') return undefined;
  const n = Number(v);
  return isFinite(n) ? n : undefined;
}

/** Campos que viram propriedades do Qso; o resto vai para `extra`. */
const KNOWN = new Set([
  'CALL', 'QSO_DATE', 'TIME_ON', 'QSO_DATE_OFF', 'TIME_OFF', 'BAND', 'MODE', 'SUBMODE', 'FREQ',
  'RST_SENT', 'RST_RCVD', 'NAME', 'QTH', 'GRIDSQUARE', 'COMMENT', 'DXCC', 'COUNTRY', 'CONT', 'CQZ', 'ITUZ',
  'QSL_SENT', 'QSL_RCVD', 'LOTW_QSL_SENT', 'LOTW_QSL_RCVD', 'EQSL_QSL_SENT', 'EQSL_QSL_RCVD',
  'STATION_CALLSIGN', 'MY_GRIDSQUARE', 'TX_PWR',
]);

export function recordToQso(r: AdifRecord): Qso | undefined {
  const call = r.CALL?.toUpperCase();
  const start = adifDateTime(r.QSO_DATE, r.TIME_ON);
  if (!call || !start) return undefined;
  // 0 é como alguns programas gravam "não sei"; negativa não existe
  const mhz = num(r.FREQ);
  const freq = mhz !== undefined && mhz > 0 ? mhz : undefined;
  const { mode, submode } = fromAdifMode(r.MODE ?? '', r.SUBMODE);
  const extra: Record<string, string> = {};
  for (const [k, v] of Object.entries(r)) if (!KNOWN.has(k) && v !== '') extra[k] = v;
  return {
    call,
    start,
    end: adifEnd(r, start),
    band: (r.BAND || bandOf(freq) || '').toLowerCase(),
    mode,
    submode,
    freq,
    rstSent: r.RST_SENT,
    rstRcvd: r.RST_RCVD,
    name: r.NAME,
    qth: r.QTH,
    grid: r.GRIDSQUARE,
    comment: r.COMMENT,
    dxcc: num(r.DXCC),
    country: r.COUNTRY,
    cont: r.CONT,
    cqz: num(r.CQZ),
    ituz: num(r.ITUZ),
    qslSent: r.QSL_SENT,
    qslRcvd: r.QSL_RCVD,
    lotwSent: r.LOTW_QSL_SENT,
    lotwRcvd: r.LOTW_QSL_RCVD,
    eqslSent: r.EQSL_QSL_SENT,
    eqslRcvd: r.EQSL_QSL_RCVD,
    stationCall: r.STATION_CALLSIGN,
    myGrid: r.MY_GRIDSQUARE,
    txPwr: num(r.TX_PWR),
    extra,
  };
}

function ymd(iso: string): string {
  return iso.slice(0, 10).replaceAll('-', '');
}
function hms(iso: string): string {
  return iso.slice(11, 19).replaceAll(':', '');
}

export function qsoToRecord(q: Qso): AdifRecord {
  const am = toAdifMode(q.mode, q.submode);
  const r: AdifRecord = {
    CALL: q.call,
    QSO_DATE: ymd(q.start),
    TIME_ON: hms(q.start),
    BAND: q.band,
    MODE: am.mode,
  };
  const put = (k: string, v: string | number | undefined) => {
    if (v !== undefined && v !== '') r[k] = String(v);
  };
  put('SUBMODE', am.submode);
  if (q.end) {
    put('QSO_DATE_OFF', ymd(q.end));
    put('TIME_OFF', hms(q.end));
  }
  put('FREQ', q.freq !== undefined ? q.freq.toFixed(6).replace(/0+$/, '').replace(/\.$/, '') : undefined);
  put('RST_SENT', q.rstSent);
  put('RST_RCVD', q.rstRcvd);
  put('NAME', q.name);
  put('QTH', q.qth);
  put('GRIDSQUARE', q.grid);
  put('COMMENT', q.comment);
  put('DXCC', q.dxcc);
  put('COUNTRY', q.country);
  put('CONT', q.cont);
  put('CQZ', q.cqz);
  put('ITUZ', q.ituz);
  put('QSL_SENT', q.qslSent);
  put('QSL_RCVD', q.qslRcvd);
  put('LOTW_QSL_SENT', q.lotwSent);
  put('LOTW_QSL_RCVD', q.lotwRcvd);
  put('EQSL_QSL_SENT', q.eqslSent);
  put('EQSL_QSL_RCVD', q.eqslRcvd);
  put('STATION_CALLSIGN', q.stationCall);
  put('MY_GRIDSQUARE', q.myGrid);
  put('TX_PWR', q.txPwr);
  for (const [k, v] of Object.entries(q.extra ?? {})) if (!(k in r)) put(k, v);
  return r;
}

function field(k: string, v: string): string {
  return `<${k}:${[...v].length}>${v}`;
}

export function writeAdif(qsos: Qso[], programVersion = '0.1.0'): string {
  const now = new Date().toISOString();
  const lines = [
    'ZuluLog ADIF export',
    field('ADIF_VER', '3.1.5'),
    field('PROGRAMID', 'ZuluLog'),
    field('PROGRAMVERSION', programVersion),
    field('CREATED_TIMESTAMP', `${ymd(now)} ${hms(now)}`),
    '<EOH>',
    '',
  ];
  for (const q of qsos) {
    const r = qsoToRecord(q);
    lines.push(Object.entries(r).map(([k, v]) => field(k, v)).join(' ') + ' <EOR>');
  }
  return lines.join('\n') + '\n';
}

/** Chave sem o modo, para o QSO que veio só como "digital" (DG do Cabrillo). */
export function dupKeyNoMode(q: Pick<Qso, 'call' | 'start' | 'band'>): string {
  return `${q.call}|${q.start.slice(0, 16)}|${q.band}`;
}

/** Chave para achar QSO repetido na importação: indicativo, data/hora (minuto), banda e modo. */
export function dupKey(q: Pick<Qso, 'call' | 'start' | 'band' | 'mode'>): string {
  return `${q.call}|${q.start.slice(0, 16)}|${q.band}|${q.mode}`;
}
