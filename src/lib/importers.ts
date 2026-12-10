/** Importar QSOs de CSV (planilha) e de Cabrillo (concurso). Os dois viram registros ADIF. */
import type { AdifRecord } from './adif';
import { bandOf } from './bands';

export type ImportFormat = 'adif' | 'csv' | 'cabrillo';

/** Descobre o formato pelo conteúdo (e pela extensão, se o conteúdo não disser). */
export function detectFormat(name: string, text: string): ImportFormat {
  const head = text.slice(0, 4000).toUpperCase();
  if (/^\s*START-OF-LOG:/m.test(head)) return 'cabrillo';
  if (/<EOH>|<CALL:\d/.test(head)) return 'adif';
  if (/\.(cbr|log)$/i.test(name) && /^QSO:/m.test(head)) return 'cabrillo';
  if (/\.(adi|adif)$/i.test(name)) return 'adif';
  return 'csv';
}

// ---------------------------------------------------------------- CSV

/** Separa as linhas de um CSV respeitando aspas. */
export function splitCsv(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  const s = text.replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}

function guessSep(firstLine: string): string {
  const counts = [';', ',', '\t'].map((c) => [c, firstLine.split(c).length - 1] as const);
  counts.sort((a, b) => b[1] - a[1]);
  return counts[0][1] > 0 ? counts[0][0] : ',';
}

const norm = (h: string) =>
  h
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Nome da coluna (normalizado) → campo ADIF. */
const HEADERS: Record<string, string> = {
  call: 'CALL', callsign: 'CALL', indicativo: 'CALL', dxcall: 'CALL', estacao: 'CALL',
  date: 'QSO_DATE', qsodate: 'QSO_DATE', data: 'QSO_DATE', dateon: 'QSO_DATE',
  time: 'TIME_ON', timeon: 'TIME_ON', hora: 'TIME_ON', utc: 'TIME_ON', horautc: 'TIME_ON', inicio: 'TIME_ON', start: 'TIME_ON',
  timeoff: 'TIME_OFF', fim: 'TIME_OFF', end: 'TIME_OFF',
  datetime: '_DT', qsodatetime: '_DT', datahora: '_DT', timestamp: '_DT',
  band: 'BAND', banda: 'BAND',
  freq: 'FREQ', frequency: 'FREQ', frequencia: 'FREQ', freqmhz: 'FREQ', mhz: 'FREQ', freqkhz: '_KHZ', khz: '_KHZ', qrg: 'FREQ',
  mode: 'MODE', modo: 'MODE', submode: 'SUBMODE', submodo: 'SUBMODE',
  rstsent: 'RST_SENT', rsts: 'RST_SENT', rstsnt: 'RST_SENT', sent: 'RST_SENT', rstenviado: 'RST_SENT', his: 'RST_SENT', rsttx: 'RST_SENT',
  rstrcvd: 'RST_RCVD', rstr: 'RST_RCVD', rstrcv: 'RST_RCVD', rcvd: 'RST_RCVD', rstrecebido: 'RST_RCVD', my: 'RST_RCVD', mine: 'RST_RCVD', rstrx: 'RST_RCVD',
  name: 'NAME', nome: 'NAME', operador: 'NAME',
  qth: 'QTH', cidade: 'QTH', city: 'QTH',
  grid: 'GRIDSQUARE', gridsquare: 'GRIDSQUARE', locator: 'GRIDSQUARE', loc: 'GRIDSQUARE', qra: 'GRIDSQUARE',
  comment: 'COMMENT', comments: 'COMMENT', comentario: 'COMMENT', notes: 'COMMENT', obs: 'COMMENT', observacao: 'COMMENT', remarks: 'COMMENT',
  mycall: 'STATION_CALLSIGN', stationcallsign: 'STATION_CALLSIGN', meuindicativo: 'STATION_CALLSIGN',
  power: 'TX_PWR', txpwr: 'TX_PWR', potencia: 'TX_PWR', pwr: 'TX_PWR',
  state: 'STATE', estado: 'STATE', uf: 'STATE', country: 'COUNTRY', pais: 'COUNTRY', iota: 'IOTA',
  qslsent: 'QSL_SENT', qslrcvd: 'QSL_RCVD', mygrid: 'MY_GRIDSQUARE',
};

function headerField(h: string): string | undefined {
  const raw = h.trim().toUpperCase().replace(/\s+/g, '_');
  if (/^[A-Z][A-Z0-9_]+$/.test(raw) && ADIF_NAMES.has(raw)) return raw;
  return HEADERS[norm(h)];
}

/** Campos ADIF aceitos como nome de coluna (quem exporta com o nome do ADIF). */
const ADIF_NAMES = new Set([
  'CALL', 'QSO_DATE', 'TIME_ON', 'TIME_OFF', 'QSO_DATE_OFF', 'BAND', 'FREQ', 'FREQ_RX', 'MODE', 'SUBMODE', 'RST_SENT', 'RST_RCVD',
  'NAME', 'QTH', 'GRIDSQUARE', 'COMMENT', 'NOTES', 'STATION_CALLSIGN', 'OPERATOR', 'TX_PWR', 'STATE', 'CNTY', 'COUNTRY', 'IOTA',
  'SOTA_REF', 'POTA_REF', 'WWFF_REF', 'SIG', 'SIG_INFO', 'QSL_SENT', 'QSL_RCVD', 'QSL_VIA', 'EMAIL', 'MY_GRIDSQUARE', 'CONTEST_ID',
  'SRX', 'STX', 'SRX_STRING', 'STX_STRING', 'PROP_MODE', 'SAT_NAME', 'SAT_MODE', 'DXCC', 'CQZ', 'ITUZ', 'CONT',
]);

/** "2026-12-10", "20261210", "10/12/2026", "10.12.26" → "20261210". */
export function normDate(v: string): string {
  const s = v.trim();
  let m = s.match(/^(\d{4})[-/.]?(\d{1,2})[-/.]?(\d{1,2})/);
  if (m && (s.length === 8 || /[-/.]/.test(s))) return m[1] + m[2].padStart(2, '0') + m[3].padStart(2, '0');
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? '20' + m[3] : m[3];
    return y + m[2].padStart(2, '0') + m[1].padStart(2, '0');
  }
  return '';
}

/** "13:45", "1345", "945", "13:45:07" → "134500"/"094500"/"134507". */
export function normTime(v: string): string {
  const s = v.trim();
  const m = s.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (m) return m[1].padStart(2, '0') + m[2] + (m[3] ?? '00');
  const d = s.replace(/\D/g, '');
  if (d.length === 3 || d.length === 4) return d.padStart(4, '0') + '00';
  if (d.length === 5 || d.length === 6) return d.padStart(6, '0');
  return '';
}

/** Frequência que pode vir em MHz ("14.074", "14,074") ou em kHz ("14074"). Devolve MHz em texto. */
function normFreq(v: string, khz = false): string {
  const n = Number(v.trim().replace(',', '.'));
  if (!isFinite(n) || n <= 0) return '';
  const mhz = khz || n > 1000 ? n / 1000 : n;
  return String(Math.round(mhz * 1e6) / 1e6);
}

export interface CsvResult {
  records: AdifRecord[];
  /** Colunas que não reconheci. */
  ignored: string[];
}

export function parseCsv(text: string): CsvResult {
  const firstLine = text.replace(/^﻿/, '').split(/\r?\n/, 1)[0] ?? '';
  const rows = splitCsv(text, guessSep(firstLine));
  if (rows.length < 2) return { records: [], ignored: [] };
  const fields = rows[0].map(headerField);
  const ignored = rows[0].filter((_, i) => !fields[i]).map((h) => h.trim()).filter(Boolean);
  const records: AdifRecord[] = [];
  for (const row of rows.slice(1)) {
    const r: AdifRecord = {};
    row.forEach((v, i) => {
      const f = fields[i];
      const val = v.trim();
      if (!f || !val) return;
      if (f === '_DT') {
        const [d, tm] = val.replace('T', ' ').replace(/Z$/, '').split(/\s+/);
        r.QSO_DATE ||= normDate(d);
        if (tm) r.TIME_ON ||= normTime(tm);
      } else if (f === 'QSO_DATE' || f === 'QSO_DATE_OFF') {
        const [d, tm] = val.replace('T', ' ').split(/\s+/);
        r[f] = normDate(d);
        if (tm && f === 'QSO_DATE') r.TIME_ON ||= normTime(tm);
      } else if (f === 'TIME_ON' || f === 'TIME_OFF') r[f] = normTime(val);
      else if (f === 'FREQ') r.FREQ = normFreq(val);
      else if (f === '_KHZ') r.FREQ = normFreq(val, true);
      else if (f === 'CALL') r.CALL = val.toUpperCase();
      else if (f === 'BAND') r.BAND = /^\d+(\.\d+)?$/.test(val) ? val + 'm' : val.toLowerCase();
      else if (f === 'MODE') r.MODE = val.toUpperCase();
      else r[f] = val;
    });
    if (!r.BAND && r.FREQ) r.BAND = bandOf(Number(r.FREQ)) ?? '';
    if (r.MODE === 'USB' || r.MODE === 'LSB') {
      r.SUBMODE ||= r.MODE;
      r.MODE = 'SSB';
    }
    if (Object.keys(r).length) records.push(r);
  }
  return { records, ignored };
}

// ---------------------------------------------------------------- Cabrillo

/** Frequência do Cabrillo: kHz em HF ("14025") ou a faixa em VHF ("50", "144", "432", "1.2G"). */
function cabrilloFreq(v: string): { freq?: string; band?: string } {
  const VHF: Record<string, string> = {
    '50': '6m', '70': '4m', '144': '2m', '222': '1.25m', '432': '70cm', '902': '33cm', '1.2G': '23cm', '2.3G': '13cm', '3.4G': '9cm', '5.7G': '6cm', '10G': '3cm', LIGHT: '',
  };
  const s = v.trim().toUpperCase();
  if (s in VHF) return { band: VHF[s] || undefined };
  const n = Number(s);
  if (isFinite(n) && n >= 1000) {
    const mhz = n / 1000;
    return { freq: String(mhz), band: bandOf(mhz) };
  }
  return {};
}

const CAB_MODE: Record<string, [string, string?]> = {
  CW: ['CW'],
  PH: ['SSB'],
  SSB: ['SSB'],
  USB: ['SSB', 'USB'],
  LSB: ['SSB', 'LSB'],
  FM: ['FM'],
  AM: ['AM'],
  RY: ['RTTY'],
  RTTY: ['RTTY'],
  DG: ['FT8'],
  FT8: ['FT8'],
  FT4: ['MFSK', 'FT4'],
  PSK: ['PSK', 'PSK31'],
};

export interface CabrilloResult {
  records: AdifRecord[];
  contest: string;
  myCall: string;
}

export function parseCabrillo(text: string): CabrilloResult {
  let contest = '';
  let myCall = '';
  const records: AdifRecord[] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Z-]+):\s*(.*)$/i);
    if (!m) continue;
    const key = m[1].toUpperCase();
    const val = m[2].trim();
    if (key === 'CONTEST') contest = val;
    else if (key === 'CALLSIGN') myCall = val.toUpperCase();
    else if (key === 'QSO' || key === 'X-QSO') {
      if (key === 'X-QSO') continue; // QSO marcado como fora do concurso: o operador decide se importa; aqui fica de fora
      const tk = val.split(/\s+/);
      if (tk.length < 7) continue;
      const [fr, mo, date, time, ...rest] = tk;
      // sobra: meu indicativo, o que mandei, o indicativo dele, o que recebi [, transmissor]
      if (rest.length % 2 === 1 && /^[01]$/.test(rest[rest.length - 1])) rest.pop();
      if (rest.length < 2 || rest.length % 2 === 1) continue;
      const k = (rest.length - 2) / 2;
      const sent = rest.slice(1, 1 + k);
      const call = rest[1 + k];
      const rcvd = rest.slice(2 + k);
      const r: AdifRecord = { CALL: call.toUpperCase(), QSO_DATE: normDate(date), TIME_ON: normTime(time) };
      const f = cabrilloFreq(fr);
      if (f.freq) r.FREQ = f.freq;
      if (f.band) r.BAND = f.band;
      const [md, sub] = CAB_MODE[mo.toUpperCase()] ?? [mo.toUpperCase()];
      r.MODE = md;
      if (sub) r.SUBMODE = sub;
      const isRst = (x: string | undefined) => !!x && /^[1-5][1-9][1-9]?[A-Z]?$/.test(x);
      if (isRst(sent[0])) r.RST_SENT = sent.shift()!;
      if (isRst(rcvd[0])) r.RST_RCVD = rcvd.shift()!;
      if (sent.length) r.STX_STRING = sent.join(' ');
      if (rcvd.length) r.SRX_STRING = rcvd.join(' ');
      if (sent.length === 1 && /^\d+$/.test(sent[0])) r.STX = String(Number(sent[0]));
      if (rcvd.length === 1 && /^\d+$/.test(rcvd[0])) r.SRX = String(Number(rcvd[0]));
      if (rest[0]) r.STATION_CALLSIGN = rest[0].toUpperCase();
      if (contest) r.CONTEST_ID = contest;
      records.push(r);
    }
  }
  return { records, contest, myCall };
}
