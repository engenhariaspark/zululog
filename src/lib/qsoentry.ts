/** Contas da entrada do QSO: horas de início/fim e campos extras do ADIF. */
import { bandOf, toMhz } from './bands';
import { oneOff } from './similar';
import { parsePower } from './numbers';
import type { Station } from './types';

/** "2026-12-10" + "1432" → "2026-12-10T14:32:00Z". Data vazia = hoje (UTC). null = inválida. */
export function parseUtc(date: string, time: string, now = new Date()): string | null {
  const d = date.trim() || now.toISOString().slice(0, 10);
  const txt = time.trim() || now.toISOString().slice(11, 19);
  // "14", "1432", "143205", "14:32", "14:32:05", com ou sem Z; o resto é erro de digitação
  const m = /^(\d{2})(?::?(\d{2}))?(?::?(\d{2}))?\s*Z?$/i.exec(txt) ?? /^(\d):(\d{2})(?::(\d{2}))?$/.exec(txt);
  if (!m) return null;
  const hhmmss = m[1].padStart(2, '0') + (m[2] ?? '00') + (m[3] ?? '00');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return null;
  const iso = `${d}T${hhmmss.slice(0, 2)}:${hhmmss.slice(2, 4)}:${hhmmss.slice(4, 6)}Z`;
  const ms = Date.parse(iso);
  if (isNaN(ms) || new Date(ms).toISOString().slice(0, 19) + 'Z' !== iso) return null;
  return iso;
}

/**
 * Fim do QSO: o digitado; sem nada digitado, a hora de gravar — mas se o início
 * foi digitado à mão (QSO antigo), o fim fica igual ao início.
 * Só a hora digitada, menor que a do início, é o dia seguinte (começou 23:58 e acabou 00:03).
 * null = fim digitado inválido ou antes do início.
 */
export function endIso(start: string, endDate: string, endTime: string, startTyped: boolean, now = new Date()): string | null {
  let end: string | null;
  if (endDate.trim() || endTime.trim()) {
    end = parseUtc(endDate || start.slice(0, 10), endTime, now);
    if (!end) return null;
    if (end < start && !endDate.trim()) {
      const next = new Date(Date.parse(end) + 86_400_000).toISOString().slice(0, 19) + 'Z';
      // mais de 12 h de QSO não é virada de dia, é hora digitada errada
      if (Date.parse(next) - Date.parse(start) <= 12 * 3600_000) end = next;
    }
    if (end < start) return null;
  } else {
    end = startTyped ? start : now.toISOString().slice(0, 19) + 'Z';
  }
  return end < start ? start : end;
}

/**
 * O que foi digitado é outra estação, e não uma correção da mesma? O texto todo trocado de uma vez, ou apagado até sobrar uma letra:
 * o início do QSO é agora, e não quando a primeira começou a ser digitada (0.42.2).
 */
export function otherCall(before: string, now: string): boolean {
  if (before.length < 2 || !now) return false;
  return now.length === 1 || swapped(before, now) || (now.slice(0, 2) !== before.slice(0, 2) && !oneOff(before, now));
}

/**
 * Trocado de uma vez (colado) por outro que começa igual, como PY2ABC por PY5XYZ: duas letras ou mais por outras duas ou mais (0.48.1).
 * As mesmas letras noutra ordem são correção.
 */
function swapped(a: string, b: string): boolean {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a[a.length - 1 - j] === b[b.length - 1 - j]) j++;
  const [x, y] = [a.slice(i, a.length - j), b.slice(i, b.length - j)];
  return x.length > 1 && y.length > 1 && [...x].sort().join() !== [...y].sort().join();
}

/** Fim da faixa "submm" do ADIF: acima disso não é rádio. */
const MAX_MHZ = 7_500_000;

/** Frequência digitada, em MHz ("14.074") ou kHz ("14074"); devolve MHz. Vazia = undefined; null = não é uma frequência (letras, zero, negativa). */
export function typedMhz(v: string, band?: string): number | undefined | null {
  if (!v.trim()) return undefined;
  const n = Number(v.trim().replace(',', '.'));
  if (!isFinite(n) || n <= 0) return null;
  // confere de novo depois da conta: "0.00000001" arredonda para zero e "1e308" estoura (0.36.2)
  const mhz = Math.round(toMhz(n, band) * 1e6) / 1e6;
  return mhz > 0 && mhz <= MAX_MHZ ? mhz : null;
}

/** O texto do campo já em MHz: "14074" vira "14.074"; o que já estava em MHz (ou não é número) fica como foi escrito. */
export function mhzText(v: string, band?: string): string {
  const n = typedMhz(v, band);
  return n && Math.abs(n - Number(v.trim().replace(',', '.'))) > 1e-5 ? String(n) : v;
}

/** Campos extras do ADIF: nota e frequência/banda de recepção. */
export function entryExtra(note: string, rxFreq: string, rxBand: string): Record<string, string> {
  const x: Record<string, string> = {};
  if (note.trim()) x.NOTES = note.trim();
  const mhz = typedMhz(rxFreq, rxBand);
  if (mhz) {
    x.FREQ_RX = String(mhz);
    // a frequência manda: 145,9 MHz com "70cm" escolhido iria ao LoTW com a banda errada (0.36.2)
    const b = bandOf(mhz) || rxBand;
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
  /** Referências da estação: "SA-045, US-0001" (IOTA, POTA_REF, SOTA_REF, WWFF_REF). */
  refs: string;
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

/** QSO deixado pela metade para atender outra estação. */
export interface Parked {
  /** Número dele na espera: pode haver dois com o mesmo indicativo. */
  id?: number;
  draft: Draft;
  /** Hora em que o indicativo começou a ser digitado (ISO); vazio = não se sabe. */
  startedAt: string;
  auto: Record<string, string>;
  /** A estação de quando ele foi para a espera: é com ela que o QSO é gravado, mesmo que o perfil mude. */
  station?: Station;
}

/** Quantos QSOs cabem na espera: o mais antigo NÃO sai sozinho, o novo é que não entra. */
export const MAX_PARKED = 6;

/** O que o operador escreve num QSO: se `b` não traz igual o que `a` tem, trocar um pelo outro perderia isso. */
const WRITTEN = ['name', 'qth', 'grid', 'comment', 'refs', 'note', 'date', 'time', 'endDate', 'endTime', 'rxFreq'] as const;
const loses = (a: Parked, b: Parked) => WRITTEN.some((k) => a.draft[k] && a.draft[k] !== a.auto?.[k] && a.draft[k] !== b.draft[k]);
/** Começados com mais de 10 minutos entre um e outro são dois contatos. */
const apart = (a: Parked, b: Parked) => Math.abs(Date.parse(a.startedAt) - Date.parse(b.startedAt)) > 600_000;

/** O mesmo QSO: indicativo, estação (PR8EP em casa e PR8EP/P são dois), banda e modo (20 m e 40 m são dois contatos, 0.43.1), satélite e hora (0.49.1). */
const sameParked = (a: Parked, b: Parked) =>
  a.draft.satName === b.draft.satName && a.draft.propMode === b.draft.propMode && !apart(a, b) &&
  a.draft.call === b.draft.call && a.draft.band === b.draft.band && a.draft.mode === b.draft.mode && (a.station?.call ?? '') === (b.station?.call ?? '') && (a.station?.grid ?? '') === (b.station?.grid ?? '');

/** Põe na espera; o mesmo QSO de novo troca o que estava lá, se nada do que foi escrito se perder (0.49.1). undefined = cheio. */
export function parkIn(list: Parked[], p: Parked): Parked[] | undefined {
  const rest = list.filter((x) => !sameParked(x, p) || loses(x, p));
  return rest.length >= MAX_PARKED ? undefined : [...rest, p];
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
    refs: '',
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


/** Potência digitada: "100", "0,5", "100 W", "1,5 kW", "500 mW". Vazia = undefined; null = não é potência (0.34.3). */
export function typedPower(v: string): number | undefined | null {
  if (!v.trim()) return undefined;
  const n = parsePower(v);
  return n !== undefined && n >= 0 ? n : null;
}

/**
 * A banda que a frequência diz, quando ela contradiz a banda escolhida (banda travada em 20 m e o rádio em 7 MHz).
 * Sem frequência, ou frequência fora de qualquer banda: undefined, nada a conferir (0.34.3).
 */
export function bandConflict(mhz: number | undefined, band: string): string | undefined {
  const b = bandOf(mhz);
  return b && band && b !== band ? b : undefined;
}

type Typed = Pick<Draft, 'call' | 'comment' | 'note'> & Partial<Draft>;
/** O que o operador escreveu na entrada, fora o travado e o que veio sozinho (`auto`: QRZ, spot, WSJT-X). Vazio = nada (0.49.1). */
export function writtenIn(d: Typed, locks: Partial<Record<LockField, boolean>>, auto: Record<string, string | undefined> = {}): string {
  const l = (['name', 'qth', 'grid', 'refs', 'comment', 'note'] as const).map((k) => {
    const v = (d[k] ?? '').trim();
    return (k === 'comment' || k === 'note') && locks[k] ? '' : v && v !== auto[k]?.trim() ? v : '';
  });
  return l.some(Boolean) ? JSON.stringify(l) : '';
}

/**
 * QSOs que se perdem ao fechar o programa: os da espera e o que está na entrada, se foi o operador que digitou.
 * Spot clicado e indicativo vindo do WSJT-X não contam, a não ser que o operador já tenha escrito algo (0.43.0). Dois com o mesmo indicativo contam dois (0.43.1).
 */
export function unsavedCalls(d: Typed, byHand: string, locks: Partial<Record<LockField, boolean>>, parked: Parked[], auto: Record<string, string | undefined> = {}): string[] {
  const typed = d.call.length >= 3 && (d.call === byHand || !!writtenIn(d, locks, auto));
  return [...(typed ? [d.call] : []), ...parked.map((p) => p.draft.call)];
}
