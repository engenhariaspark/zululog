/** Leitura e gravação de ADIF (.adi). Preserva todos os campos, inclusive os desconhecidos. */
import type { Qso } from './types';
import { bandOf, modeGroup, fromAdifMode, submodesClash, toAdifMode } from './bands';
import { isSat } from './entity';
import { parsePower } from './numbers';
import { satKey } from './satname';
import { cleanStatus } from './status';

export type AdifRecord = Record<string, string>;

export interface AdifFile {
  header: AdifRecord;
  records: AdifRecord[];
  /** O texto acaba no meio de um registro (sem o <EOR> dele). */
  cut: boolean;
  /** A última marca do texto (nome em maiúsculas). */
  last: string;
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

/**
 * Lê um texto ADIF. `strict`: resposta de um serviço, em que registro sem <EOR> é conexão cortada e fica de fora;
 * num arquivo do operador ele entra.
 */
export function parseAdif(text: string, strict = false): AdifFile {
  const header: AdifRecord = {};
  const records: AdifRecord[] = [];
  let cur: AdifRecord = {};
  let inHeader = !text.trimStart().startsWith('<');
  /** Arquivo com texto no começo e sem <EOH>: o "cabeçalho" já era o primeiro QSO. */
  const endHeader = () => {
    if (!header.CALL) return;
    inHeader = false;
    for (const [k, v] of Object.entries(header)) {
      if (/^(ADIF_VER|PROGRAMID|PROGRAMVERSION|CREATED_TIMESTAMP|USERDEF\d*)$/.test(k)) continue;
      cur[k] = v;
      delete header[k];
    }
  };
  const tag = /<([A-Za-z0-9_]+)(?::(\d+)(?::[A-Za-z])?)?>/g;
  let m: RegExpExecArray | null;
  let last = '';
  let read = 0;
  while ((m = tag.exec(text))) {
    const name = (last = m[1].toUpperCase());
    read = tag.lastIndex;
    if (name === 'EOH') {
      inHeader = false;
      cur = {};
      continue;
    }
    if (name === 'EOR') {
      if (inHeader) endHeader();
      if (Object.keys(cur).length) records.push(cur);
      cur = {};
      continue;
    }
    if (m[2] === undefined) continue;
    const len = Number(m[2]);
    const startData = tag.lastIndex;
    const end = fieldEnd(text, startData, len);
    const value = text.slice(startData, end);
    tag.lastIndex = read = end;
    (inHeader ? header : cur)[name] = value.trim();
  }
  if (inHeader) endHeader();
  if (cur.CALL && !strict) records.push(cur);
  // "<CAL" no fim: a conexão caiu no meio de uma marca
  return { header, records, cut: Object.keys(cur).length > 0 || /<[A-Za-z0-9_]*(:[^<>]*)?$/.test(text.slice(read).trimEnd()), last };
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
  // há programa que grava com vírgula decimal ("14,074")
  const n = Number(/^\s*\d+,\d+\s*$/.test(v) ? v.replace(',', '.') : v);
  return isFinite(n) ? n : undefined;
}

/** Número que começa em 1 (país, zona): 0 é como alguns programas gravam "não sei". */
const pos = (v?: string): number | undefined => {
  const n = num(v);
  return n !== undefined && n > 0 ? n : undefined;
};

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
  if (extra.FREQ_RX) extra.FREQ_RX = String(num(extra.FREQ_RX) ?? extra.FREQ_RX);
  const power = num(r.TX_PWR) ?? parsePower(r.TX_PWR ?? '');
  const txPwr = power !== undefined && power >= 0 ? power : undefined;
  // potência que não deu para entender ("QRP"): fica guardada como veio
  if (r.TX_PWR?.trim() && txPwr === undefined) extra.APP_ZULULOG_TX_PWR = r.TX_PWR.trim();
  // só o nome do satélite já diz como foi o contato
  if (extra.SAT_NAME?.trim() && !extra.PROP_MODE?.trim()) extra.PROP_MODE = 'SAT';
  return cleanStatus<Qso>({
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
    dxcc: pos(r.DXCC),
    country: r.COUNTRY,
    cont: r.CONT,
    cqz: pos(r.CQZ),
    ituz: pos(r.ITUZ),
    qslSent: r.QSL_SENT,
    qslRcvd: r.QSL_RCVD,
    lotwSent: r.LOTW_QSL_SENT,
    lotwRcvd: r.LOTW_QSL_RCVD,
    eqslSent: r.EQSL_QSL_SENT,
    eqslRcvd: r.EQSL_QSL_RCVD,
    stationCall: r.STATION_CALLSIGN,
    myGrid: r.MY_GRIDSQUARE,
    txPwr,
    extra,
  });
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
  // o LoTW só aceita o satélite com o modo de propagação
  if (isSat(q) && !r.PROP_MODE) put('PROP_MODE', 'SAT');
  // "não enviar" a estes serviços, no ADIF, é N (o I só existe nos campos de QSL)
  for (const k of ['QRZCOM_QSO_UPLOAD_STATUS', 'CLUBLOG_QSO_UPLOAD_STATUS']) if (r[k] === 'I') r[k] = 'N';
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

/** Feitos com indicativos seus diferentes (PR8EP e PR8EP/P) são dois QSOs; se um deles não diz, pode ser o mesmo. */
export const sameStation = (a: Qso, b: Qso): boolean => {
  const [x, y] = [a, b].map((q) => (q.stationCall ?? '').trim().toUpperCase());
  return !x || !y || x === y;
};

/**
 * Propagação ou satélite diferentes são dois QSOs, mesmo na mesma hora. Se um deles não diz, pode ser o mesmo
 * (digitado à mão, e depois chega do WSJT-X). "AO-91" e "RADFXSAT" são o mesmo satélite.
 */
export const sameSat = (a: Qso, b: Qso): boolean => {
  const [x, y] = [a, b].map((q) => ({
    prop: (q.extra?.PROP_MODE ?? '').trim().toUpperCase() || (q.extra?.SAT_NAME ? 'SAT' : ''),
    sat: satKey(q.extra?.SAT_NAME),
  }));
  return !(x.prop && y.prop && x.prop !== y.prop) && !(x.sat && y.sat && x.sat !== y.sat);
};

/** Pode ser o mesmo contato? (além de indicativo, minuto e banda) */
export const sameQso = (a: Qso, b: Qso) => sameStation(a, b) && sameSat(a, b) && !submodesClash(a, b);

/** Acha o QSO repetido: mesmo indicativo, minuto, banda, modo, estação e satélite. "DATA" (digital sem dizer qual) serve para FT8, RTTY… */
export class DupIndex {
  private map = new Map<string, Qso[]>();
  private key(q: Qso) {
    return `${q.call.toUpperCase()}|${q.start.slice(0, 16)}|${q.band}`;
  }
  constructor(log: Qso[] = []) {
    for (const q of log) this.add(q);
  }
  add(q: Qso) {
    const k = this.key(q);
    const l = this.map.get(k);
    if (l) l.push(q);
    else this.map.set(k, [q]);
  }
  find(q: Qso): Qso | undefined {
    return this.match(q)?.qso;
  }
  /** O repetido que mais combina: mesma estação, satélite e submodo, e depois o mais perto no horário. `sure`: nenhum outro combina igual; `only`: não há outro candidato. */
  match(q: Qso): { qso: Qso; sure: boolean; only: boolean } | undefined {
    const l = (this.map.get(this.key(q)) ?? []).filter((x) => sameQso(x, q));
    const own = l.filter((x) => x.mode === q.mode);
    const list = own.length ? own : q.mode === 'DATA' ? l.filter((x) => modeGroup(x.mode) === 'DIGI') : [];
    if (!list.length) return undefined;
    const eq = (a: string | undefined, b: string | undefined) => (!!a?.trim() && a.trim().toUpperCase() === b?.trim().toUpperCase() ? 1 : 0);
    const rank = list
      .map((x) => ({
        x,
        hits: 4 * eq(x.stationCall, q.stationCall) + 2 * eq(satKey(x.extra?.SAT_NAME), satKey(q.extra?.SAT_NAME)) + eq(x.submode, q.submode),
        far: Math.abs(Date.parse(x.start) - Date.parse(q.start)) || 0,
      }))
      .sort((a, b) => b.hits - a.hits || a.far - b.far);
    return { qso: rank[0].x, only: list.length === 1, sure: !(rank[1] && rank[1].hits === rank[0].hits && rank[1].far === rank[0].far) };
  }
  /** O único QSO gravado só como "DATA" que pode ser este, agora com o modo certo. */
  vague(q: Qso): Qso | undefined {
    if (q.mode === 'DATA' || modeGroup(q.mode) !== 'DIGI') return undefined;
    const l = (this.map.get(this.key(q)) ?? []).filter((x) => x.mode === 'DATA' && sameQso(x, q));
    return l.length === 1 ? l[0] : undefined;
  }
  replace(old: Qso, q: Qso) {
    const l = this.map.get(this.key(old));
    if (l) l[l.indexOf(old)] = q;
  }
}

/** O QSO do log com o satélite que só o repetido informa; undefined se ele não traz nada de novo. */
function withSat(cur: Qso, q: Qso): Qso | undefined {
  if (q.extra?.PROP_MODE?.trim().toUpperCase() !== 'SAT' && !q.extra?.SAT_NAME) return undefined;
  const add: Record<string, string> = {};
  for (const [k, v] of Object.entries({ PROP_MODE: 'SAT', SAT_NAME: q.extra.SAT_NAME, SAT_MODE: q.extra.SAT_MODE })) if (v && !cur.extra?.[k]) add[k] = v;
  // a recepção é um par: só entra se o QSO não tem nenhum dos dois
  if (!cur.extra?.FREQ_RX && !cur.extra?.BAND_RX) for (const k of ['FREQ_RX', 'BAND_RX']) if (q.extra[k]) add[k] = q.extra[k];
  return Object.keys(add).length ? { ...cur, extra: { ...cur.extra, ...add } } : undefined;
}

/**
 * O que uma importação faz no log: QSOs novos, os "DATA" que ganham o modo certo, os que ganham o satélite e os que
 * já estavam. `ambiguous`: já estavam, mas trazem um satélite que serve igualmente a dois QSOs do log: o operador decide.
 */
export function importPlan(log: Qso[], incoming: Qso[]): { fresh: Qso[]; named: Qso[]; sat: Qso[]; dups: number; ambiguous: Qso[] } {
  const idx = new DupIndex(log);
  const fresh: Qso[] = [];
  const named: Qso[] = [];
  const sat: Qso[] = [];
  const ambiguous: Qso[] = [];
  let dups = 0;
  /** Troca o QSO onde ele estiver; se ainda era o do log, entra em `list`. */
  const swap = (old: Qso, out: Qso, list: Qso[]) => {
    idx.replace(old, out);
    for (const l of [fresh, named, sat]) {
      const at = l.indexOf(old);
      if (at >= 0) return void (l[at] = out);
    }
    list.push(out);
  };
  for (const q of incoming) {
    const had = idx.match(q);
    if (had) {
      // dois que combinam igual: não dá para saber qual completar
      const out = withSat(had.qso, q);
      if (out && !had.sure) ambiguous.push(q);
      else if (out) swap(had.qso, out, sat);
      dups++;
      continue;
    }
    const v = idx.vague(q);
    if (v) {
      const out: Qso = { ...v, mode: q.mode, submode: q.submode };
      if (fresh.includes(v)) dups++;
      swap(v, withSat(out, q) ?? out, named);
      continue;
    }
    idx.add(q);
    fresh.push(q);
  }
  return { fresh, named, sat, dups, ambiguous };
}
