/** Importar QSOs de CSV (planilha) e de Cabrillo (concurso). Os dois viram registros ADIF. */
import type { AdifRecord } from './adif';
import { BANDS, bandOf, toMhz } from './bands';
import { parseNumber, parsePower } from './numbers';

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

/**
 * Separa as linhas de um CSV respeitando aspas. Aspa só abre no começo da célula e, para valer, tem de
 * fechar antes de um separador ou do fim da linha; a que não fecha é tratada como letra (senão engoliria
 * as linhas seguintes) e o número da linha vai para `badLines`.
 */
export function splitCsv(text: string, sep: string, badLines?: number[]): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let q = false;
  let open = -1;
  const s = text.replace(/^﻿/, '');
  const after = new RegExp(` *(?:${sep === '\t' ? '\\t' : sep}|\\r|\\n|$)`, 'y');
  /** A aspa aberta em `open` não fecha direito: volta e trata como letra. Devolve onde continuar. */
  const literal = (): number => {
    badLines?.push(s.slice(0, open).split(/\r\n|\r|\n/).length);
    q = false;
    cell = '"';
    return open;
  };
  for (let i = 0; i <= s.length; i++) {
    if (i === s.length) {
      if (!q) break;
      i = literal();
      continue;
    }
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        after.lastIndex = i + 1;
        if (after.test(s)) q = false;
        else i = literal();
      } else cell += c;
    } else if (c === '"' && !cell.trim()) {
      q = true;
      open = i;
      cell = '';
    } else if (c === sep) {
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
  freq: 'FREQ', frequency: 'FREQ', frequencia: 'FREQ', freqmhz: '_MHZ', mhz: '_MHZ', freqrx: 'FREQ_RX', rxfreq: 'FREQ_RX', freqrxmhz: '_RXMHZ', rxfreqmhz: '_RXMHZ', rxmhz: '_RXMHZ', freqrxkhz: '_RXKHZ', rxfreqkhz: '_RXKHZ', rxkhz: '_RXKHZ', bandrx: 'BAND_RX', rxband: 'BAND_RX', freqkhz: '_KHZ', khz: '_KHZ', qrg: 'FREQ',
  mode: 'MODE', modo: 'MODE', submode: 'SUBMODE', submodo: 'SUBMODE',
  rstsent: 'RST_SENT', rsts: 'RST_SENT', rstsnt: 'RST_SENT', sent: 'RST_SENT', rstenviado: 'RST_SENT', rstenv: 'RST_SENT', rstenvio: 'RST_SENT', rstdado: 'RST_SENT', his: 'RST_SENT', rsttx: 'RST_SENT',
  rstrcvd: 'RST_RCVD', rstr: 'RST_RCVD', rstrcv: 'RST_RCVD', rcvd: 'RST_RCVD', rstrecebido: 'RST_RCVD', rstrec: 'RST_RCVD', rstreceb: 'RST_RCVD', rstrecepcao: 'RST_RCVD', my: 'RST_RCVD', mine: 'RST_RCVD', rstrx: 'RST_RCVD',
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
  'CALL', 'QSO_DATE', 'TIME_ON', 'TIME_OFF', 'QSO_DATE_OFF', 'BAND', 'FREQ', 'BAND_RX', 'FREQ_RX', 'MODE', 'SUBMODE', 'RST_SENT', 'RST_RCVD',
  'NAME', 'QTH', 'GRIDSQUARE', 'COMMENT', 'NOTES', 'STATION_CALLSIGN', 'OPERATOR', 'TX_PWR', 'STATE', 'CNTY', 'COUNTRY', 'IOTA',
  'SOTA_REF', 'POTA_REF', 'WWFF_REF', 'SIG', 'SIG_INFO', 'QSL_SENT', 'QSL_RCVD', 'QSL_VIA', 'EMAIL', 'MY_GRIDSQUARE', 'CONTEST_ID',
  'SRX', 'STX', 'SRX_STRING', 'STX_STRING', 'PROP_MODE', 'SAT_NAME', 'SAT_MODE', 'DXCC', 'CQZ', 'ITUZ', 'CONT',
]);

/** "2026-12-10", "20261210", "10/12/2026", "10.12.26" → "20261210". `us` = mês antes do dia. */
export function normDate(v: string, us = false): string {
  const s = v.trim();
  let m = s.match(/^(\d{4})[-/.]?(\d{1,2})[-/.]?(\d{1,2})/);
  if (m && (s.length === 8 || /[-/.]/.test(s))) return m[1] + m[2].padStart(2, '0') + m[3].padStart(2, '0');
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (m) {
    // "98" é 1998, não 2098: ano que ainda não chegou é do século passado
    const y = m[3].length === 2 ? (2000 + Number(m[3]) > new Date().getUTCFullYear() ? '19' : '20') + m[3] : m[3];
    const [d, mo] = us ? [m[2], m[1]] : [m[1], m[2]];
    return y + mo.padStart(2, '0') + d.padStart(2, '0');
  }
  return '';
}

/**
 * "13:45", "1345", "945", "13:45:07", "12h34", "1:45 PM" → "134500"/"094500"/"134507". O texto inteiro precisa ser uma
 * hora: "12:3x" virava 01:23, e "abc1234", 12:34 (0.38.2). O que não for devolve "".
 */
export function normTime(v: string): string {
  const s = v.trim().replace(/^'/, '').replace(/\s*(Z|UTC)$/i, '');
  const ap = s.match(/^(\d{1,2})(?::?(\d{2}))?(?::?(\d{2}))?\s*([ap])\.?\s*m\.?$/i);
  if (ap) {
    const h = Number(ap[1]);
    if (h < 1 || h > 12) return '';
    return String((h % 12) + (ap[4].toLowerCase() === 'p' ? 12 : 0)).padStart(2, '0') + (ap[2] ?? '00') + (ap[3] ?? '00');
  }
  const m = s.match(/^(\d{1,2})[:h. ](\d{2})(?:[:m. ](\d{2}))?(?:[.,]\d+|s)?$/i);
  if (m) return m[1].padStart(2, '0') + m[2] + (m[3] ?? '00');
  const d = s.match(/^\d+$/)?.[0] ?? '';
  if (d.length === 3 || d.length === 4) return d.padStart(4, '0') + '00';
  if (d.length === 5 || d.length === 6) return d.padStart(6, '0');
  return '';
}

/** Hora (com AM/PM, se houver) e o que vem depois dela. */
const TIME_REST = /^(\d{1,2}(?::\d{2}){1,2}|\d{3,6}|\d{1,2}(?=\s*[ap]\.?\s*m))(?:[.,]\d+)?(\s*[ap]\.?\s*m\b\.?)?\s*(.*)$/i;

/**
 * Fuso escrito junto da hora, em minutos: "19:00-03:00", "7:00 PM -0300", "19:00-3" → -180; "19:00Z" → 0.
 * Sem fuso devolve 0: a hora já está em UTC. Fuso que não existe (+15:00) ou escrito por nome (BRT, EST)
 * devolve null: ler como UTC gravaria a hora errada sem ninguém ver.
 */
export function timeOffset(v: string): number | null {
  const rest = v.trim().replace(/\u2212/g, '-').match(TIME_REST)?.[3].replace(/[()]/g, '').trim();
  // o que começa com número não é fuso
  if (!rest || /^(\d|(Z|UTC|GMT|UT|h|hs|hrs)\.?$)/i.test(rest)) return 0;
  const m = rest.match(/^(?:UTC|GMT)?\s*([+-])\s*(\d{1,2})(?::?(00|15|30|45))?$/i);
  if (!m) return null;
  const min = Number(m[2]) * 60 + Number(m[3] ?? 0);
  if (min > 14 * 60) return null;
  return m[1] === '-' ? 0 - min : min;
}

/** Só a hora, sem o fuso. */
const onlyTime = (v: string): string => {
  const m = v.trim().match(TIME_REST);
  return m ? m[1] + (m[2] ?? '') : v;
};

/** A data AAAAMMDD existe no calendário? (20260231 não) */
export function isRealDate(d: string): boolean {
  const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  const ms = Date.parse(iso + 'T00:00:00Z');
  return d.length === 8 && Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === iso;
}

/**
 * Passa data (AAAAMMDD, pode faltar) e hora (HHMMSS) locais para UTC. Data ou hora que não existe volta como veio:
 * a conta do fuso faria 31/02 virar março e 24:00 virar o dia seguinte, e quem lê depois não veria o erro.
 */
function toUtc(date: string | undefined, time: string, offset: number): { date?: string; time: string } {
  const d = date || '20000101';
  if (!isRealDate(d) || !/^([01]\d|2[0-3])[0-5]\d[0-5]\d$/.test(time)) return { date, time };
  const ms = Date.parse(`${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}T${time.slice(0, 2)}:${time.slice(2, 4)}:${time.slice(4, 6)}Z`);
  if (!Number.isFinite(ms)) return { date, time };
  const iso = new Date(ms - offset * 60_000).toISOString();
  return { date: date && iso.slice(0, 10).replaceAll('-', ''), time: iso.slice(11, 19).replaceAll(':', '') };
}

/**
 * Frequência que pode vir em MHz ("14.074", "14,074") ou em kHz ("14074"). Devolve MHz em texto. A unidade escrita
 * no valor ("14074 kHz") ou no nome da coluna vale; só sem ela é que se adivinha pela banda.
 */
function normFreq(v: string, unit?: 'mhz' | 'khz', band?: string): string {
  const m = v.trim().match(/^([\d.,]+)\s*([kmg]?hz)?$/i);
  if (!m) return '';
  const n = parseNumber(m[1]);
  if (!n) return '';
  // sem unidade e na casa dos milhões, é Hz
  const u = m[2]?.toLowerCase() ?? unit ?? (n >= 1e6 ? 'hz' : undefined);
  // coluna "MHz" com 14074 dentro: não há banda em 14074 MHz, é kHz mesmo
  const mhz = u === 'khz' ? n / 1000 : u === 'hz' ? n / 1e6 : u === 'ghz' ? n * 1000 : u === 'mhz' && bandOf(n) ? n : toMhz(n, band);
  return String(Math.round(mhz * 1e6) / 1e6);
}

/** Serve como MHz e como kHz (10136: 3 cm ou 30 m), e a célula não diz qual. */
function twoUnits(v: string): boolean {
  const n = parseNumber(v);
  return !!n && !!bandOf(n) && !!bandOf(n / 1000);
}

/** A unidade de uma coluna sem unidade no nome, quando as outras linhas só servem em uma delas. */
function columnUnit(values: string[]): 'mhz' | 'khz' | undefined {
  const seen = new Set<'mhz' | 'khz'>();
  for (const v of values) {
    const n = parseNumber(v);
    if (n && !twoUnits(v) && (bandOf(n) || bandOf(n / 1000))) seen.add(bandOf(n) ? 'mhz' : 'khz');
  }
  return seen.size === 1 ? [...seen][0] : undefined;
}

/** "20 m", "20M", "20 metros", "20" ou "14 MHz" → "20m"; o que não reconhecer fica como veio. */
export function normBand(v: string): string {
  const s = v.trim().toLowerCase();
  const m = s.match(/^(\d+(?:[.,]\d+)?)\s*(mm|cm|mhz|m|metros?|met(?:er|re)s?)?$/);
  if (!m) return s;
  const n = m[1].replace(',', '.');
  const band = n + (m[2] === 'mm' || m[2] === 'cm' ? m[2] : 'm');
  if (m[2] !== 'mhz' && BANDS.some((b) => b.band === band)) return band;
  return (!m[2] || m[2] === 'mhz' ? bandOf(Number(n)) : undefined) ?? (m[2] === 'mhz' ? s : band);
}

export interface CsvResult {
  records: AdifRecord[];
  /** Colunas que não reconheci. */
  ignored: string[];
  /** Linhas do arquivo com aspas que não fecham (a aspa foi lida como letra). */
  badQuotes: number[];
  /** QSOs com fuso que não deu para entender (ficam de fora). */
  badZones: string[];
  /** linhas de fora porque o texto da hora não é uma hora: "K1ABC 12:3x" */
  badTimes: string[];
  /** frequências sem unidade que servem em MHz e em kHz, ou que não combinam com a banda de recepção: conferir */
  unsureFreqs: string[];
}

/**
 * Datas com o mês na frente (planilha dos EUA)? Só se sabe pelo arquivo todo: alguma data com o segundo
 * número acima de 12 e nenhuma com o primeiro acima de 12.
 */
function isUsDates(cells: string[]): boolean {
  let us = false;
  for (const c of cells) {
    const m = c.trim().match(/^(\d{1,2})[-/.](\d{1,2})[-/.]\d{2,4}/);
    if (!m) continue;
    if (Number(m[1]) > 12) return false;
    if (Number(m[2]) > 12) us = true;
  }
  return us;
}

export function parseCsv(text: string): CsvResult {
  text = text.replace(/^\uFEFF/, '');
  // o Excel escreve o separador na primeira linha ("sep=;"): não é o nome das colunas
  const sepLine = text.match(/^"?sep=([;,\t])"?[ \t]*(?:\r\n|\r|\n)/i);
  if (sepLine) text = text.slice(sepLine[0].length);
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const badQuotes: number[] = [];
  const rows = splitCsv(text, sepLine?.[1] ?? guessSep(firstLine), badQuotes);
  if (sepLine) badQuotes.forEach((n, i) => (badQuotes[i] = n + 1));
  if (rows.length < 2) return { records: [], ignored: [], badQuotes, badZones: [], badTimes: [], unsureFreqs: [] };
  const fields = rows[0].map(headerField);
  const ignored = rows[0].filter((_, i) => !fields[i]).map((h) => h.trim()).filter(Boolean);
  const dateCols = fields.flatMap((f, i) => (f === '_DT' || f === 'QSO_DATE' || f === 'QSO_DATE_OFF' ? [i] : []));
  const us = isUsDates(rows.slice(1).flatMap((r) => dateCols.map((i) => r[i] ?? '')));
  const records: AdifRecord[] = [];
  const badZones: string[] = [];
  const badTimes: string[] = [];
  const unsureFreqs: string[] = [];
  const units = new Map(['FREQ', 'FREQ_RX'].map((f) => [f, columnUnit(rows.slice(1).map((r) => r[fields.indexOf(f)] ?? ''))]));
  const column = (f: 'FREQ' | 'FREQ_RX') => units.get(f);
  for (const row of rows.slice(1)) {
    const r: AdifRecord = {};
    const offset: Record<'TIME_ON' | 'TIME_OFF', number | null> = { TIME_ON: 0, TIME_OFF: 0 };
    const typed = { TIME_ON: '', TIME_OFF: '' };
    let freq = '';
    let unit: 'mhz' | undefined;
    let rx = '';
    let rxUnit: 'mhz' | 'khz' | undefined;
    const setTime = (k: 'TIME_ON' | 'TIME_OFF', raw: string) => {
      r[k] = normTime(onlyTime(raw));
      typed[k] = raw;
      offset[k] = timeOffset(raw);
    };
    row.forEach((v, i) => {
      const f = fields[i];
      const val = v.trim();
      if (!f || !val) return;
      if (f === '_DT') {
        const [d, ...rest] = val.replace(/(\d)T(\d)/, '$1 $2').replace(/Z$/, '').split(/\s+/);
        r.QSO_DATE ||= normDate(d, us);
        if (rest.length && !r.TIME_ON) setTime('TIME_ON', rest.join(' '));
      } else if (f === 'QSO_DATE' || f === 'QSO_DATE_OFF') {
        const [d, ...rest] = val.replace(/(\d)T(\d)/, '$1 $2').split(/\s+/);
        r[f] = normDate(d, us);
        const tf = f === 'QSO_DATE' ? 'TIME_ON' : 'TIME_OFF';
        if (rest.length && !r[tf]) setTime(tf, rest.join(' '));
      } else if (f === 'TIME_ON' || f === 'TIME_OFF') setTime(f, val);
      else if (f === 'FREQ' || f === '_MHZ') {
        freq = val;
        unit = f === '_MHZ' ? 'mhz' : undefined;
      } else if (f === '_KHZ') r.FREQ = normFreq(val, 'khz');
      else if (f === 'FREQ_RX' || f === '_RXMHZ' || f === '_RXKHZ') {
        rx = val;
        rxUnit = f === '_RXMHZ' ? 'mhz' : f === '_RXKHZ' ? 'khz' : undefined;
      } else if (f === 'TX_PWR') r.TX_PWR = String(parsePower(val) ?? val);
      else if (f === 'CALL') r.CALL = val.toUpperCase();
      else if (f === 'BAND' || f === 'BAND_RX') r[f] = normBand(val);
      else if (f === 'MODE') r.MODE = val.toUpperCase();
      else r[f] = val;
    });
    // só depois da linha inteira: a coluna da banda diz se 10136 é MHz (3 cm) ou kHz (30 m)
    if (freq) {
      const two = !unit && !r.BAND && twoUnits(freq);
      r.FREQ = normFreq(freq, two ? column('FREQ') : unit, r.BAND);
      if (two && !column('FREQ')) unsureFreqs.push(`${r.CALL ?? '?'} ${freq} → ${r.FREQ} MHz`);
    }
    if (rx) {
      // sem unidade e servindo em MHz e em kHz: vale a banda de recepção, as outras linhas, a banda do QSO, e por último MHz, como no ADIF
      const two = !rxUnit && !r.BAND_RX && twoUnits(rx);
      const [mhz, khz] = [normFreq(rx, 'mhz'), normFreq(rx, 'khz')];
      const byBand = bandOf(Number(mhz)) === r.BAND ? 'mhz' : bandOf(Number(khz)) === r.BAND ? 'khz' : undefined;
      // a coluna inteira é de uma unidade só; a banda do QSO é palpite (a recepção pode ser em outra): se brigam, conferir
      const col = column('FREQ_RX');
      const hint = two ? (col ?? byBand) : undefined;
      const clash = two && !!col && !!byBand && col !== byBand;
      const out = normFreq(rx, two ? hint || 'mhz' : rxUnit, r.BAND_RX);
      const band = bandOf(Number(out)) ?? '';
      if (out) r.FREQ_RX = out;
      if ((two && !hint) || clash || (band && r.BAND_RX && band !== r.BAND_RX)) unsureFreqs.push(`${r.CALL ?? '?'} RX ${rx} → ${out} MHz`);
      r.BAND_RX ||= band;
    }
    const bad = (['TIME_ON', 'TIME_OFF'] as const).find((k) => offset[k] === null);
    if (bad) {
      badZones.push(`${r.CALL ?? '?'} ${typed[bad]}`);
      continue;
    }
    if (typed.TIME_ON && !r.TIME_ON) {
      badTimes.push(`${r.CALL ?? '?'} ${typed.TIME_ON}`);
      continue;
    }
    // só depois da linha inteira: a coluna da data pode vir depois da hora
    for (const [k, day] of [['TIME_ON', 'QSO_DATE'], ['TIME_OFF', 'QSO_DATE_OFF']] as const) {
      if (!offset[k] || !r[k]) continue;
      const u = toUtc(r[day], r[k], offset[k] ?? 0);
      r[k] = u.time;
      if (u.date) r[day] = u.date;
    }
    if (!r.BAND && r.FREQ) r.BAND = bandOf(Number(r.FREQ)) ?? '';
    if (r.MODE === 'USB' || r.MODE === 'LSB') {
      r.SUBMODE ||= r.MODE;
      r.MODE = 'SSB';
    }
    if (Object.keys(r).length) records.push(r);
  }
  return { records, ignored, badQuotes, badZones, badTimes, unsureFreqs };
}

// ---------------------------------------------------------------- Cabrillo

/** Frequência do Cabrillo: kHz em HF ("14025") ou a faixa em VHF ("50", "144", "432", "1.2G"). */
function cabrilloFreq(v: string): { freq?: string; band?: string } {
  const VHF: Record<string, string> = {
    '50': '6m', '70': '4m', '144': '2m', '222': '1.25m', '432': '70cm', '902': '33cm', '1.2G': '23cm', '2.3G': '13cm', '3.4G': '9cm', '5.7G': '6cm', '10G': '3cm',
    '24G': '1.25cm', '47G': '6mm', '75G': '4mm', '119G': '2.5mm', '122G': '2.5mm', '134G': '2mm', '142G': '2mm', '241G': '1mm',
    LIGHT: '', // laser: o ADIF não tem banda para isso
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
  // DG é "digital", sem dizer qual: não dá para inventar FT8
  DG: ['DATA'],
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
  /** A troca deste concurso tem RST? Só se sabe pelo arquivo todo: numa sem RST, o número de série 123 parece um. */
  let withRst = 0;
  const exch: { r: AdifRecord; sent: string[]; rcvd: string[] }[] = [];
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
      if (/^5[1-9N][1-9N]?[A-Z]?$/i.test(sent[0] ?? '')) withRst++;
      exch.push({ r, sent, rcvd });
      if (rest[0]) r.STATION_CALLSIGN = rest[0].toUpperCase();
      if (contest) r.CONTEST_ID = contest;
      records.push(r);
    }
  }
  const hasRst = withRst * 2 > exch.length;
  const isRst = (x: string | undefined) => hasRst && !!x && /^[1-5][1-9N][1-9N]?[A-Z]?$/i.test(x);
  for (const { r, sent, rcvd } of exch) {
    if (isRst(sent[0])) r.RST_SENT = sent.shift()!;
    if (isRst(rcvd[0])) r.RST_RCVD = rcvd.shift()!;
    if (sent.length) r.STX_STRING = sent.join(' ');
    if (rcvd.length) r.SRX_STRING = rcvd.join(' ');
    if (sent.length === 1 && /^\d+$/.test(sent[0])) r.STX = String(Number(sent[0]));
    if (rcvd.length === 1 && /^\d+$/.test(rcvd[0])) r.SRX = String(Number(rcvd[0]));
  }
  return { records, contest, myCall };
}
