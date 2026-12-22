/**
 * LazyLog: digitar um log de papel (ou de um concurso) depressa, uma linha por QSO, no estilo
 * do Fast Log Entry. Banda, modo, frequência, data e hora ficam valendo até mudarem.
 *
 *   date 2026-12-08        (ou 08/12/2026)
 *   40m ssb                 banda e modo valem para as próximas linhas
 *   1305 py2abc 57 59 @João #GG66 <boa conversa>
 *   07 pu8xyz               só os minutos: 13:07 (a hora vem da linha de cima)
 *   7.074 ft8 1320 lu1aaa -10 -12
 */
import { t } from './i18n';
import { BANDS, bandOf, defaultRst, modeDef, MODES, toMhz } from './bands';
import type { Qso } from './types';

export interface LazyDefaults {
  date: string; // AAAA-MM-DD
  band: string;
  mode: string;
  freq?: number;
}

export interface LazyResult {
  qsos: Qso[];
  errors: { line: number; text: string; msg: string }[];
}

const CALL = /^(?:[A-Z0-9]{1,4}\/)?[A-Z0-9]{1,3}[0-9][A-Z0-9]*[A-Z](?:\/[A-Z0-9]{1,4})?$/;
const RST = /^(?:[1-5][1-9][1-9]?|[+-]\d{1,2})$/;

export function isCall(s: string): boolean {
  return CALL.test(s) && /[A-Z]/.test(s) && /\d/.test(s);
}

/** A data existe no calendário? (2026-13-01 e 2026-02-31 não) */
function realDate(d: string): string | undefined {
  const ms = Date.parse(d + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === d ? d : undefined;
}

function parseDate(s: string): string | undefined {
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return realDate(`${m[1]}-${m[2]}-${m[3]}`);
  m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return realDate(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  if (m) return realDate(`${m[1]}-${m[2]}-${m[3]}`);
  return undefined;
}

function nextDay(d: string): string {
  if (!realDate(d)) return d;
  const x = new Date(d + 'T00:00:00Z');
  x.setUTCDate(x.getUTCDate() + 1);
  return x.toISOString().slice(0, 10);
}

const BAND_SET = new Set(BANDS.map((b) => b.band.toLowerCase()));

export function parseLazy(text: string, def: LazyDefaults): LazyResult {
  let { date, band, mode } = def;
  let freq = def.freq;
  let hh = -1;
  let mm = -1;
  const qsos: Qso[] = [];
  const errors: LazyResult['errors'] = [];
  /**
   * O que uma linha com erro mudou (ou parece ter tentado mudar) e em que linha foi. Ela não vale, então o contexto volta
   * ao que era; mas quem vem depois e depende disso não pode ser gravado com um palpite: espera a correção ou dizer o seu.
   */
  const doubt: { band?: number; mode?: number; time?: number; date?: number } = {};

  text.split(/\r?\n/).forEach((raw, i) => {
    const lineNo = i + 1;
    const was = { date, band, mode, freq, hh, mm };
    const fail = (msg: string, tried: (keyof typeof doubt)[] = []) => {
      errors.push({ line: lineNo, text: raw, msg });
      if (band !== was.band || freq !== was.freq) tried.push('band');
      if (mode !== was.mode) tried.push('mode');
      if (date !== was.date || hh !== was.hh || mm !== was.mm) tried.push('time');
      // passou da meia-noite: sem ela, a próxima hora inteira cairia no dia errado
      if (date !== was.date) tried.push('date');
      for (const k of tried) doubt[k] ??= lineNo;
      ({ date, band, mode, freq, hh, mm } = was);
    };
    // comentário entre < > e linhas de observação começando com #
    let comment: string | undefined;
    const line = raw.replace(/<([^>]*)>/g, (_, c: string) => ((comment = c.trim()), ' ')).trim();
    if (!line || line.startsWith('//')) return;
    const tk = line.split(/\s+/);

    // comandos de cabeçalho
    if (/^(date|data|day|dia)$/i.test(tk[0])) {
      const arg = tk[1] ?? '';
      // data trocada à mão: a próxima hora não vira o dia sozinha
      if (arg === '+' || arg === '++') {
        if (doubt.date) return fail(t('depende da linha {0}, que tem erro', doubt.date));
        date = nextDay(date);
        hh = mm = -1;
        delete doubt.time;
        return;
      }
      const d = parseDate(arg);
      if (d) {
        date = d;
        hh = mm = -1;
        delete doubt.date;
        delete doubt.time;
      } else fail(t('data inválida'), ['date', 'time']);
      return;
    }

    let call: string | undefined;
    const reports: string[] = [];
    let name: string | undefined;
    let grid: string | undefined;
    let timeSet = false;
    let fullTime = false;
    let bandSet = false;
    let modeSet = false;
    let err = '';
    /** O que o pedaço que não deu para ler devia mudar. */
    const tried: (keyof typeof doubt)[] = [];

    for (const tok0 of tk) {
      const tok = tok0.toUpperCase();
      const low = tok0.toLowerCase();
      if (tok0.startsWith('@')) {
        name = tok0.slice(1).replace(/_/g, ' ');
        continue;
      }
      if (tok0.startsWith('#')) {
        const g = tok0.slice(1);
        if (/^[A-R]{2}\d{2}([A-X]{2})?$/i.test(g)) grid = g.slice(0, 2).toUpperCase() + g.slice(2, 4) + g.slice(4).toLowerCase();
        else err = t('grid inválido: {0}', g);
        continue;
      }
      if (BAND_SET.has(low)) {
        band = low;
        freq = undefined;
        bandSet = true;
        continue;
      }
      const md = modeDef(tok) ?? MODES.find((m) => m.mode === tok);
      if (md && !call) {
        mode = md.mode;
        modeSet = true;
        continue;
      }
      if (/^\d+\.\d+$/.test(tok)) {
        const f = Number(tok);
        // 14.205 = MHz; 14205.0 = kHz; 10136.27 depois de "3cm" = MHz
        const mhz = toMhz(f, band);
        const b = bandOf(mhz);
        if (!b) {
          err = t('frequência fora das bandas: {0}', tok);
          tried.push('band');
          continue;
        }
        freq = mhz;
        band = b;
        bandSet = true;
        continue;
      }
      if (/^\d{4}$/.test(tok) && !call && !timeSet) {
        const h = Number(tok.slice(0, 2));
        const m = Number(tok.slice(2));
        if (h > 23 || m > 59) {
          err = t('hora inválida: {0}', tok);
          tried.push('time');
          continue;
        }
        if (hh >= 0 && h * 60 + m < hh * 60 + mm - 12 * 60) date = nextDay(date);
        hh = h;
        mm = m;
        timeSet = fullTime = true;
        continue;
      }
      if (/^\d{1,2}$/.test(tok) && !call && !timeSet) {
        const m = Number(tok);
        if (m > 59 || hh < 0) {
          err = hh < 0 ? t('falta a hora completa (ex.: 1305) antes dos minutos') : t('minuto inválido: {0}', tok);
          tried.push('time');
          continue;
        }
        if (m < mm) {
          hh = (hh + 1) % 24;
          if (hh === 0) date = nextDay(date);
        }
        mm = m;
        timeSet = true;
        continue;
      }
      // "40mm", "20cm": banda mal escrita, que passaria por indicativo
      if (!call && /^\d+(\.\d+)?(m|cm|mm)$/.test(low)) {
        err = t('não entendi "{0}"', tok0);
        tried.push('band');
        continue;
      }
      if (!call && isCall(tok)) {
        call = tok;
        continue;
      }
      if (call && RST.test(tok)) {
        reports.push(tok);
        continue;
      }
      err = t('não entendi "{0}"', tok0);
      // com cara de banda ("40mm") ou de modo ("cww") mal escrito
      if (!call) {
        if (/^\d+(\.\d+)?[a-z]{1,3}$/i.test(tok0)) tried.push('band');
        else if (/^[a-z]{2,8}$/i.test(tok0)) tried.push('mode');
      }
    }

    if (err) return fail(err, tried);
    const on = (call && doubt.date) || (call || timeSet ? !fullTime && doubt.time : 0) || (call && !bandSet && doubt.band) || (call && !modeSet && doubt.mode);
    if (on) return fail(t('depende da linha {0}, que tem erro', on));
    if (call && !realDate(date)) return fail(t('falta a data (ex.: date 2026-12-08)'));
    if (call && hh < 0) return fail(t('falta a hora (ex.: 1305)'));
    if (fullTime) delete doubt.time;
    if (bandSet) delete doubt.band;
    if (modeSet) delete doubt.mode;
    if (!call) return; // linha só com banda/modo/hora
    const rst = defaultRst(mode);
    qsos.push({
      call,
      start: `${date}T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`,
      band,
      mode,
      freq,
      rstSent: reports[0] ?? rst,
      rstRcvd: reports[1] ?? rst,
      name,
      grid,
      comment,
      extra: {},
    });
  });
  return { qsos, errors };
}
