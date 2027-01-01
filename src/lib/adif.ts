/** Leitura e gravação de ADIF (.adi). Preserva todos os campos, inclusive os desconhecidos. */
import type { Qso } from './types';
import { bandOf, modeGroup, fromAdifMode, toAdifMode } from './bands';
import { sameQso, sameSat, sameStation, twoContacts } from './contact';
export { sameQso, sameSat, sameStation };
import { isSat } from './entity';
import { parsePower } from './numbers';
import { satKey } from './satname';
import { cleanStatus } from './status';
import { canonUtc } from './utc';

export type AdifRecord = Record<string, string>;

export interface AdifFile {
  header: AdifRecord;
  records: AdifRecord[];
  /** O texto acaba no meio de um registro (sem o <EOR> dele). */
  cut: boolean;
  /**
   * Campos do contato com o tamanho errado: o valor foi recuperado até o próximo campo. No modo `strict`, o
   * registro em que ele ficou curto demais (<CALL:4>K1ABC) não entra: seria outro indicativo.
   */
  bad: number;
  /**
   * Registros de um arquivo do operador que ficaram de fora: um campo que diz qual é o contato veio com o tamanho
   * menor que o valor (<CALL:4>K1ABC), e o pedaço que sobra seria outro contato. `what`: o valor inteiro e o campo.
   */
  refused: { call: string; what: string }[];
  /** Registros que entraram sem um campo secundário (frequência, país, zona…), que veio cortado. */
  trimmed: number;
  /** A última marca do texto (nome em maiúsculas). */
  last: string;
}

/** Cortado, muda o contato: o registro não entra. */
const ESSENTIAL = /^(CALL|QSO_DATE|TIME_ON|BAND|MODE|SUBMODE|STATION_CALLSIGN)$/;
/** Cortado, vira outro valor que parece certo (DXCC 291 → 29): melhor sem ele. */
const DROP = /^(FREQ|FREQ_RX|BAND_RX|DXCC|CQZ|ITUZ|IOTA|PROP_MODE|SAT_NAME)$/;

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
function fieldEnd(text: string, from: number, len: number): { end: number; wrong?: 'longo' | 'curto' } {
  const byLetter = valueEnd(text, from, len, 'letra');
  for (const end of [byLetter, from + len, valueEnd(text, from, len, 'byte')]) if (end >= 0 && end <= text.length && endsWell(text, end)) return { end };
  const value = text.slice(from, byLetter < 0 ? undefined : byLetter);
  for (let lt = value.indexOf('<'); lt >= 0; lt = value.indexOf('<', lt + 1))
    if (/^<[A-Za-z0-9_]+[:>]/.test(text.slice(from + lt, from + lt + 60))) return { end: from + lt, wrong: 'longo' };
  const end = from + value.length;
  // "CT // Connecticut", como o LoTW escreve, está certo: o comentário vem depois de um espaço
  return { end, wrong: byLetter < 0 ? 'longo' : /[^\s<]/.test(text[end] ?? ' ') ? 'curto' : undefined };
}

/**
 * Campos que dizem qual é o contato e onde foi. Só neles o tamanho errado é defeito (nos de texto, um acento ou o &amp; do
 * QRZ já muda a conta), e um "<CAMPO:3>" no meio do valor só pode ser o tamanho errado.
 */
const PLAIN = /^(CALL|QSO_DATE|TIME_ON|QSO_DATE_OFF|TIME_OFF|BAND|BAND_RX|MODE|SUBMODE|FREQ|FREQ_RX|PROP_MODE|SAT_NAME|STATION_CALLSIGN|DXCC|GRIDSQUARE|STATE|CNTY|IOTA|CQZ|ITUZ|APP_LOTW_NUMREC|.*_QSL_RCVD|QSL_RCVD|QSLRDATE|APP_QRZLOG_\w+)$/;

/**
 * Lê um texto ADIF. `strict`: resposta de um serviço, em que registro sem <EOR> é conexão cortada e fica de fora;
 * num arquivo do operador ele entra.
 */
export function parseAdif(text: string, strict = false): AdifFile {
  const header: AdifRecord = {};
  const records: AdifRecord[] = [];
  let cur: AdifRecord = {};
  let bad = 0;
  let spoiled = false;
  /** Campos essenciais cortados no registro de agora, e se algum secundário saiu. */
  let hurt: string[] = [];
  let dropped = false;
  const refused: AdifFile['refused'] = [];
  let trimmed = 0;
  /** Fecha o registro de agora: entra, ou fica entre os recusados. */
  const close = () => {
    if (!strict && hurt.length) refused.push({ call: cur.CALL ?? '?', what: hurt.join(', ') });
    else {
      records.push(cur);
      if (dropped) trimmed++;
    }
  };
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
      // sem texto antes do primeiro campo, o cabeçalho parecia um registro
      if (!inHeader && !records.length) Object.assign(header, cur);
      inHeader = false;
      cur = {};
      hurt = [];
      dropped = false;
      continue;
    }
    if (name === 'EOR') {
      if (inHeader) endHeader();
      if (Object.keys(cur).length && !(strict && spoiled)) close();
      spoiled = false;
      hurt = [];
      dropped = false;
      cur = {};
      continue;
    }
    if (m[2] === undefined) continue;
    const len = Number(m[2]);
    const startData = tag.lastIndex;
    let { end, wrong } = fieldEnd(text, startData, len);
    const inside = PLAIN.test(name) ? text.slice(startData, end).search(/<[A-Za-z0-9_]+(?::\d+[:>]|>)/) : -1;
    if (inside >= 0) [end, wrong] = [startData + inside, 'longo'];
    if (wrong && PLAIN.test(name)) {
      bad++;
      if (wrong === 'curto' && !inHeader) spoiled = true;
    }
    const value = text.slice(startData, end);
    tag.lastIndex = read = end;
    if (!strict && wrong === 'curto') {
      const whole = text.slice(startData).match(/^[^<]*/)![0].trim();
      // 1200 de 120000: a hora está certa, só faltam os segundos
      if (ESSENTIAL.test(name) && !(name === 'TIME_ON' && /^\d{4}$/.test(value) && /^\d{6}$/.test(whole))) hurt.push(`${name} ${whole.slice(0, 30)}`);
      else if (DROP.test(name)) {
        dropped = true;
        continue;
      }
    }
    (inHeader ? header : cur)[name] = value.trim();
  }
  if (inHeader) endHeader();
  if (cur.CALL && !strict) close();
  // "<CAL" no fim: a conexão caiu no meio de uma marca
  return { header, records, bad, refused, trimmed, cut: Object.keys(cur).length > 0 || /<[A-Za-z0-9_]*(:[^<>]*)?$/.test(text.slice(read).trimEnd()), last };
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

/** Código inteiro de 1 até `max` (país, zona): 0 é como alguns programas gravam "não sei"; 29.5 ou 41 não existem (0.34.2). */
const code = (v: string | undefined, max: number): number | undefined => {
  const n = num(v);
  return n !== undefined && Number.isInteger(n) && n >= 1 && n <= max ? n : undefined;
};
/** Limites do ADIF: DXCC até 999 (os códigos vão até 522 hoje), CQ 1 a 40, ITU 1 a 90. */
const MAX_CODE = { DXCC: 999, CQZ: 40, ITUZ: 90 } as const;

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
  // código que não existe não vira país nem zona; o valor fica guardado como veio, para conferir
  for (const k of ['DXCC', 'CQZ', 'ITUZ'] as const) {
    const v = r[k]?.trim();
    if (v && v !== '0' && code(v, MAX_CODE[k]) === undefined) extra[`APP_ZULULOG_${k}`] = v;
  }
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
    dxcc: code(r.DXCC, MAX_CODE.DXCC),
    country: r.COUNTRY,
    cont: r.CONT,
    cqz: code(r.CQZ, MAX_CODE.CQZ),
    ituz: code(r.ITUZ, MAX_CODE.ITUZ),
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

// pela forma única: "2026-12-18T12:00Z" (sem segundos) daria TIME_ON=1200Z e o QSO não voltaria (0.34.3)
function ymd(iso: string): string {
  return (canonUtc(iso) ?? iso).slice(0, 10).replaceAll('-', '');
}
function hms(iso: string): string {
  return (canonUtc(iso) ?? iso).slice(11, 19).replaceAll(':', '');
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
    'Papa Yankee Logger ADIF export',
    field('ADIF_VER', '3.1.5'),
    field('PROGRAMID', 'Papa Yankee Logger'),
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

const canonMode = (q: Qso) => fromAdifMode(q.mode ?? '', q.submode).mode;

/** Os dois horários têm segundos (12:00:00 pode ser só "12:00") e são diferentes: podem ser dois contatos do mesmo minuto. */
export const otherSecond = (a: string, b: string): boolean => a !== b && hasSeconds(a) && hasSeconds(b);
/** Segundos diferentes demais para ser o mesmo contato anotado por dois programas (0.48.1). */
export const farSecond = (a: string, b: string): boolean => otherSecond(a, b) && Math.abs(Date.parse(a) - Date.parse(b)) > SAME_MS;
const SAME_MS = 15_000;
/** O fim que veio de outro registro é anterior a este início? (0.48.7) */
export const endsBefore = (start: string, end: string | undefined): boolean => !!end && Date.parse(end) < Date.parse(start);
const hasSeconds = (s: string): boolean => !/T\d\d:\d\d(:00(\.0+)?)?Z?$/.test(s);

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
    const pick = (all: Qso[]) => {
      const l = all.filter((x) => sameQso(x, q));
      // modo pela forma única: SSB e USB, FT4 e MFSK+FT4 são o mesmo (0.34.3)
      const own = l.filter((x) => canonMode(x) === canonMode(q));
      return own.length ? own : q.mode === 'DATA' ? l.filter((x) => modeGroup(x.mode) === 'DIGI') : [];
    };
    const here = pick(this.map.get(this.key(q)) ?? []);
    const list = here.length ? here : pick(this.nextMinute(q));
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
  /** Os do minuto vizinho a poucos segundos: 12:00:59 num programa e 12:01:01 no outro são o mesmo contato (0.48.7). */
  private nextMinute(q: Qso): Qso[] {
    const t = Date.parse(q.start);
    if (!Number.isFinite(t) || !hasSeconds(q.start)) return [];
    const other = new Date(t + (new Date(t).getUTCSeconds() < 30 ? -60_000 : 60_000)).toISOString();
    return (this.map.get(this.key({ ...q, start: other })) ?? []).filter((x) => hasSeconds(x.start) && Math.abs(Date.parse(x.start) - t) <= SAME_MS);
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

/** Sempre na mesma ordem, venha o arquivo como vier: pelo horário e, no mesmo instante, primeiro o que traz mais informação (0.48.4). */
function steady(list: Qso[]): Qso[] {
  const full = (q: Qso) => [...Object.values(q), ...Object.values(q.extra ?? {})].filter((v) => v !== undefined && v !== '').length;
  const text = (q: Qso) => JSON.stringify(Object.entries({ ...q, ...q.extra }).filter(([k]) => k !== 'extra').sort(([a], [b]) => (a < b ? -1 : 1)));
  const less = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...list].sort((a, b) => less(a.start, b.start) || full(b) - full(a) || less(text(a), text(b)));
}

/** Os que trazem satélites diferentes para o mesmo QSO do log, que não diz nenhum: não dá para saber de qual ele é (0.48.4). */
function satRivals(log: DupIndex, list: Qso[]): Set<Qso> {
  const by = new Map<Qso, Qso[]>();
  for (const q of list) {
    if (!q.extra?.SAT_NAME) continue;
    const v = log.match(q)?.qso;
    if (v && !v.extra?.SAT_NAME && !farSecond(v.start, q.start)) by.set(v, [...(by.get(v) ?? []), q]);
  }
  return new Set([...by.values()].filter((l) => new Set(l.map((q) => satKey(q.extra.SAT_NAME))).size > 1).flat());
}

/** Entre os que podem dar o modo ao mesmo "DATA", o mais perto no horário vem primeiro: a ordem do arquivo não decide (0.48.3). */
function nearestFirst(log: DupIndex, list: Qso[]): Qso[] {
  const slots = new Map<Qso, number[]>();
  list.forEach((q, i) => {
    const v = log.match(q) ? undefined : log.vague(q);
    if (v) slots.set(v, [...(slots.get(v) ?? []), i]);
  });
  const out = [...list];
  for (const [v, at] of slots) {
    const far = (q: Qso) => Math.abs(Date.parse(q.start) - Date.parse(v.start)) || 0;
    const sorted = at.map((i) => list[i]).sort((a, b) => far(a) - far(b) || a.start.localeCompare(b.start));
    at.forEach((i, k) => (out[i] = sorted[k]));
  }
  return out;
}

/** Dos que chegaram juntos, os que disputam o mesmo "DATA" do log (FT8 e FT4 do mesmo minuto): a ordem não pode decidir (0.48.1). */
export function rivals(log: DupIndex, list: Qso[]): Set<Qso> {
  const open = list.map((q) => ({ q, v: log.match(q) ? undefined : log.vague(q) })).filter((x) => x.v);
  return new Set(open.filter((a) => open.some((b) => a.v === b.v && twoContacts(a.q, b.q))).map((x) => x.q));
}

/** O que ainda serve quando os dois dizem países diferentes: nada de lugar nem de confirmação (0.48.7). */
const ANY_PLACE = ['name', 'freq', 'rstSent', 'rstRcvd', 'comment', 'end', 'txPwr', 'stationCall', 'myGrid'];

/**
 * `cur` com o que `q` traz e ele não tem: nome, grid, comentário, IOTA, confirmações… Nada que já está escrito muda (0.48.6).
 * O fim não pode ficar antes do início, e com outro país não entram zona, grid nem confirmação: o crédito iria para o país errado (0.48.7).
 */
export function fillBlank(cur: Qso, q: Qso): Qso {
  const blank = (v: unknown) => v === undefined || v === null || v === '';
  const fill = <T extends object>(a: T, b: T, skip: string[]): T => {
    const o = { ...a } as Record<string, unknown>;
    for (const [k, v] of Object.entries(b)) if (!skip.includes(k) && !blank(v) && blank(o[k])) o[k] = v;
    return o as T;
  };
  // a recepção é um par: só entra se o QSO não tem nenhum dos dois
  const rx = cur.extra?.FREQ_RX || cur.extra?.BAND_RX ? ['FREQ_RX', 'BAND_RX'] : [];
  const place = !!cur.dxcc && !!q.dxcc && cur.dxcc !== q.dxcc;
  const skip = ['id', 'extra', ...(place ? Object.keys(q).filter((k) => !ANY_PLACE.includes(k)) : []), ...(endsBefore(cur.start, q.end) ? ['end'] : [])];
  return { ...fill(cur, q, skip), extra: place ? { ...cur.extra } : fill(cur.extra ?? {}, q.extra ?? {}, rx) };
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

/** O que um repetido exato pode completar: nome, lugar, referências e confirmações. Marca de envio e campo de outro programa não entram. */
const DUP_FILL = ['name', 'qth', 'grid', 'comment', 'qslRcvd', 'lotwRcvd', 'eqslRcvd'] as const;
const DUP_EXTRA = ['IOTA', 'SOTA_REF', 'POTA_REF', 'WWFF_REF', 'STATE', 'CNTY', 'QSLRDATE', 'LOTW_QSLRDATE', 'EQSL_QSLRDATE', 'QRZCOM_QSO_DOWNLOAD_STATUS', 'QRZCOM_QSO_DOWNLOAD_DATE'];
/** O QSO do log com o que só o repetido informa; undefined se não há nada a completar (0.49.1). */
function withMore(cur: Qso, q: Qso): Qso | undefined {
  const extra = Object.fromEntries(DUP_EXTRA.filter((k) => q.extra?.[k]).map((k) => [k, q.extra[k]]));
  const some = Object.fromEntries(DUP_FILL.filter((k) => q[k]).map((k) => [k, q[k]]));
  if (!DUP_FILL.some((k) => some[k] && !cur[k]) && !Object.keys(extra).some((k) => !cur.extra?.[k])) return undefined;
  const out = fillBlank(cur, { ...some, call: q.call, start: q.start, band: q.band, mode: cur.mode, dxcc: cur.dxcc && q.dxcc, extra } as Qso);
  return [...DUP_FILL.map((k) => out[k] !== cur[k]), ...DUP_EXTRA.map((k) => out.extra[k] !== cur.extra?.[k])].some(Boolean) ? out : undefined;
}

/**
 * O que uma importação faz no log: QSOs novos, os "DATA" que ganham o modo certo, os que ganham o satélite e os que
 * já estavam. `filled`: já estavam iguais e ganharam nome, grid ou confirmação que faltavam (0.49.1). `ambiguous`: trazem um satélite que serve igualmente a dois QSOs do log, ou são FT8 e FT4 do mesmo minuto
 * em que o log só tem um "DATA": o log fica como está, e o operador decide.
 * `near`: mesmo minuto com segundos diferentes, entre dois do arquivo ou entre o do arquivo e o do log (0.47.1). Fica um; o outro pode ser o mesmo contato gravado
 * por dois programas ou um segundo contato, e só o operador sabe (0.38.2).
 */
export function importPlan(log: Qso[], incoming: Qso[]): { fresh: Qso[]; named: Qso[]; sat: Qso[]; filled: Qso[]; dups: number; ambiguous: Qso[]; near: Qso[] } {
  const idx = new DupIndex(log);
  const fresh: Qso[] = [];
  const named: Qso[] = [];
  const sat: Qso[] = [];
  const filled: Qso[] = [];
  const ambiguous: Qso[] = [];
  const before = new DupIndex(log);
  // os do arquivo que dizem o modo, para saber se mais de um disputa o mesmo "DATA" (a ordem deles não pode decidir)
  const exact = new Map<string, Qso[]>();
  const minute = (q: Qso) => `${q.call.toUpperCase()}|${q.start.slice(0, 16)}|${q.band}`;
  for (const q of incoming) if (q.mode !== 'DATA' && modeGroup(q.mode) === 'DIGI') exact.set(minute(q), [...(exact.get(minute(q)) ?? []), q]);
  const rival = (q: Qso, v: Qso) => (exact.get(minute(q)) ?? []).some((x) => sameQso(x, v) && twoContacts(x, q) && !before.match(x));
  let dups = 0;
  /** quais do arquivo caíram em cada QSO */
  const claims = new Map<Qso, Qso[]>();
  /** os que completaram um do log (modo, satélite): já foram aproveitados */
  const used = new Set<Qso>();
  const claim = (to: Qso, q: Qso) => void claims.set(to, [...(claims.get(to) ?? []), q]);
  /** Troca o QSO onde ele estiver; se ainda era o do log, entra em `list`. */
  const swap = (old: Qso, out: Qso, list: Qso[]) => {
    idx.replace(old, out);
    claims.set(out, claims.get(old) ?? []);
    claims.delete(old);
    for (const l of [fresh, named, sat, filled]) {
      const at = l.indexOf(old);
      if (at >= 0) return void (l[at] = out);
    }
    list.push(out);
  };
  const list = nearestFirst(before, steady(incoming));
  const split = satRivals(before, list);
  for (const q of list) {
    if (split.has(q)) {
      ambiguous.push(q);
      continue;
    }
    const had = idx.match(q);
    if (had) {
      // dois que combinam igual: não dá para saber qual completar
      // longe no relógio: pode ser outro contato, e o satélite dele não é deste; `near` avisa (0.48.3)
      const out = farSecond(had.qso.start, q.start) ? undefined : withSat(had.qso, q);
      // só na conta dos que ficam para o operador, e não também na dos que já estavam (0.48.6)
      if (out && !had.sure) {
        ambiguous.push(q);
        continue;
      }
      if (out) {
        swap(had.qso, out, sat);
        used.add(q);
      }
      let to = out ?? had.qso;
      // só quando não há outro candidato: com dois, não dá para saber de quem é o nome
      const more = had.only && !farSecond(to.start, q.start) ? withMore(to, q) : undefined;
      if (more) {
        swap(to, more, filled);
        to = more;
      }
      claim(to, q);
      dups++;
      continue;
    }
    const v = idx.vague(q);
    if (v && rival(q, v)) {
      if (!fresh.includes(v)) {
        ambiguous.push(q);
        continue;
      }
      // os dois do próprio arquivo: entram como vieram
    } else if (v && farSecond(v.start, q.start)) {
      // pode ser outro contato do mesmo minuto: o "DATA" fica como está, e `near` avisa (0.48.1)
      claim(v, q);
      dups++;
      continue;
    } else if (v) {
      // nome, grid, IOTA… que o arquivo traz entram nos campos vazios, como no que vem do WSJT-X (0.48.6)
      const out: Qso = { ...fillBlank(v, q), mode: q.mode, submode: q.submode };
      if (fresh.includes(v)) dups++;
      const full = withSat(out, q) ?? out;
      swap(v, full, named);
      used.add(q);
      claim(full, q);
      continue;
    }
    idx.add(q);
    claim(q, q);
    fresh.push(q);
  }
  const near: Qso[] = [];
  for (const [to, list] of claims) {
    // o que ficou no log manda; se ele só tem o minuto, compara os do arquivo entre si
    const keep = hasSeconds(to.start) ? to : (list.find((x) => x.start === to.start) ?? list[0]);
    // um para um com poucos segundos de diferença é o mesmo contato anotado por outro programa: sem aviso
    if (list.length === 1 && Math.abs(Date.parse(list[0].start) - Date.parse(keep.start)) <= SAME_MS) continue;
    const seen = new Set<string>();
    for (const x of list)
      if ( otherSecond(keep.start, x.start) && !seen.has(x.start) && !ambiguous.includes(x) && !used.has(x)) {
        seen.add(x.start);
        near.push(x);
      }
  }
  return { fresh, named, sat, filled, dups: dups - near.length, ambiguous, near };
}
