/** Contas da entrada do QSO: horas de início/fim e campos extras do ADIF. */
import { bandOf } from './bands';

/** "2026-12-10" + "1432" → "2026-12-10T14:32:00Z". Data vazia = hoje (UTC). null = inválida. */
export function parseUtc(date: string, time: string, now = new Date()): string | null {
  const d = date.trim() || now.toISOString().slice(0, 10);
  const digits = time.replace(/\D/g, '');
  const hhmmss = (digits || now.toISOString().slice(11, 19).replace(/\D/g, '')).padEnd(4, '0').slice(0, 6).padEnd(6, '0');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const iso = `${d}T${hhmmss.slice(0, 2)}:${hhmmss.slice(2, 4)}:${hhmmss.slice(4, 6)}Z`;
  const ms = Date.parse(iso);
  if (isNaN(ms) || new Date(ms).toISOString().slice(0, 19) + 'Z' !== iso) return null;
  return iso;
}

/**
 * Fim do QSO: o digitado; sem nada digitado, a hora de gravar — mas se o início
 * foi digitado à mão (QSO antigo), o fim fica igual ao início.
 * Fim antes do início vira undefined. null = fim digitado inválido.
 */
export function endIso(start: string, endDate: string, endTime: string, startTyped: boolean, now = new Date()): string | undefined | null {
  let end: string | null;
  if (endDate.trim() || endTime.trim()) {
    end = parseUtc(endDate || start.slice(0, 10), endTime, now);
    if (!end) return null;
  } else {
    end = startTyped ? start : now.toISOString().slice(0, 19) + 'Z';
  }
  return end < start ? undefined : end;
}

/** Campos extras do ADIF: nota e frequência/banda de recepção. */
export function entryExtra(note: string, rxFreq: string, rxBand: string): Record<string, string> {
  const x: Record<string, string> = {};
  if (note.trim()) x.NOTES = note.trim();
  const mhz = Number(rxFreq.replace(',', '.'));
  if (rxFreq.trim() && isFinite(mhz) && mhz > 0) {
    x.FREQ_RX = String(+mhz.toFixed(6));
    const b = rxBand || bandOf(mhz);
    if (b) x.BAND_RX = b;
  } else if (rxBand) {
    x.BAND_RX = rxBand;
  }
  return x;
}

/** O QSO sendo digitado. */
export interface Draft {
  call: string;
  band: string;
  mode: string;
  freq: string;
  rstSent: string;
  rstRcvd: string;
  name: string;
  qth: string;
  grid: string;
  comment: string;
  /** Data e hora UTC do início; vazio = segue o relógio. */
  date: string;
  time: string;
  /** Data e hora UTC do fim; vazio = hora em que gravar. */
  endDate: string;
  endTime: string;
  txPwr: string;
  /** Nota (NOTES do ADIF), separada do comentário. */
  note: string;
  /** Frequência de recepção (MHz) e banda de RX: split e satélite (FREQ_RX/BAND_RX). */
  rxFreq: string;
  rxBand: string;
  /** Propagação e satélite (PROP_MODE, SAT_NAME, SAT_MODE). */
  propMode: string;
  satName: string;
  satMode: string;
}

/** Campos que podem ser travados (cadeado): ficam para o próximo QSO e o rádio não muda. */
export type LockField = 'band' | 'mode' | 'freq' | 'rxFreq' | 'txPwr' | 'comment' | 'note' | 'start' | 'end' | 'sat';
/** Rascunho limpo para o próximo QSO, mantendo o que está travado. */
export function nextDraft(cur: Draft, locks: Partial<Record<LockField, boolean>>): Draft {
  const n = emptyDraft(cur);
  if (locks.comment) n.comment = cur.comment;
  if (locks.note) n.note = cur.note;
  if (locks.rxFreq) Object.assign(n, { rxFreq: cur.rxFreq, rxBand: cur.rxBand });
  if (locks.start) Object.assign(n, { date: cur.date, time: cur.time });
  if (locks.end) Object.assign(n, { endDate: cur.endDate, endTime: cur.endTime });
  if (locks.sat) Object.assign(n, { propMode: cur.propMode, satName: cur.satName, satMode: cur.satMode });
  return n;
}

export function emptyDraft(prev?: Pick<Draft, 'band' | 'mode' | 'freq' | 'txPwr' | 'rstSent' | 'rstRcvd'>): Draft {
  return {
    call: '',
    band: prev?.band ?? '20m',
    mode: prev?.mode ?? 'SSB',
    freq: prev?.freq ?? '',
    rstSent: prev?.rstSent ?? '59',
    rstRcvd: prev?.rstRcvd ?? '59',
    name: '',
    qth: '',
    grid: '',
    comment: '',
    date: '',
    time: '',
    endDate: '',
    endTime: '',
    txPwr: prev?.txPwr ?? '',
    note: '',
    rxFreq: '',
    rxBand: '',
    propMode: '',
    satName: '',
    satMode: '',
  };
}

