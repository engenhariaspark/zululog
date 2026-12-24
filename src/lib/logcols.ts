/** Colunas do log: quais aparecem e em que ordem. Só regras puras; o estado fica em logcols.svelte.ts. */
import { qsoRefs } from './awards';
import { fmtMhz } from './bands';
import { distanceKm, gridToLatLon, isGrid } from './geo';
import { showDate, t } from './i18n';
import type { Qso } from './types';

export interface LogCol {
  id: string;
  label: string;
  /** Texto da célula. A confirmação tem desenho próprio na tabela. */
  text: (q: Qso) => string;
  cls?: string;
}

const x = (k: string) => (q: Qso) => q.extra?.[k] ?? '';
const pos = (g: string | undefined) => (isGrid(g) ? gridToLatLon(g!) : undefined);

/** Quilômetros entre os dois grids do QSO; vazio se faltar um deles. */
export function qsoKm(q: Qso): string {
  const [a, b] = [pos(q.myGrid), pos(q.grid)];
  return a && b ? String(Math.round(distanceKm(a, b))) : '';
}

/** IOTA, POTA, SOTA e WWFF, onde quer que o ADIF as traga. */
export const refsText = (q: Qso): string => [q.extra?.IOTA, ...(['POTA', 'SOTA', 'WWFF'] as const).flatMap((p) => qsoRefs(q, p))].filter(Boolean).join(', ');

export const LOG_COLS: LogCol[] = [
  { id: 'date', label: t('Data'), text: (q) => showDate(q.start, true), cls: 'mono dim' },
  { id: 'utc', label: 'UTC', text: (q) => q.start.slice(11, 16), cls: 'mono dim' },
  { id: 'call', label: t('Indicativo'), text: (q) => q.call, cls: 'mono call' },
  { id: 'band', label: t('Banda'), text: (q) => q.band, cls: 'mono' },
  { id: 'mode', label: t('Modo'), text: (q) => q.mode },
  { id: 'freq', label: t('Freq'), text: (q) => fmtMhz(q.freq), cls: 'mono dim' },
  { id: 'sent', label: t('Env'), text: (q) => q.rstSent ?? '', cls: 'mono' },
  { id: 'rcvd', label: t('Rec'), text: (q) => q.rstRcvd ?? '', cls: 'mono' },
  { id: 'name', label: t('Nome'), text: (q) => q.name ?? '' },
  { id: 'country', label: t('País'), text: (q) => q.country ?? '' },
  { id: 'grid', label: t('Grid'), text: (q) => q.grid ?? '', cls: 'mono dim' },
  { id: 'conf', label: t('Confirmação'), text: () => '' },
  { id: 'end', label: t('Fim'), text: (q) => q.end?.slice(11, 16) ?? '', cls: 'mono dim' },
  { id: 'submode', label: t('Submodo'), text: (q) => q.submode ?? '' },
  { id: 'rxfreq', label: t('RX Freq'), text: (q) => fmtMhz(Number(q.extra?.FREQ_RX) || undefined), cls: 'mono dim' },
  { id: 'power', label: t('Potência'), text: (q) => (q.txPwr ? `${q.txPwr} W` : ''), cls: 'mono' },
  { id: 'qth', label: 'QTH', text: (q) => q.qth ?? '' },
  { id: 'state', label: t('Estado'), text: x('STATE') },
  { id: 'cont', label: t('Continente'), text: (q) => q.cont ?? '' },
  { id: 'cqz', label: t('Zona CQ'), text: (q) => (q.cqz ? String(q.cqz) : ''), cls: 'mono' },
  { id: 'ituz', label: t('Zona ITU'), text: (q) => (q.ituz ? String(q.ituz) : ''), cls: 'mono' },
  { id: 'km', label: t('Distância'), text: (q) => ((k) => k && `${k} km`)(qsoKm(q)), cls: 'mono dim' },
  { id: 'refs', label: t('Referência'), text: refsText, cls: 'mono' },
  { id: 'sat', label: t('Satélite'), text: x('SAT_NAME') },
  { id: 'station', label: t('Estação'), text: (q) => q.stationCall ?? '', cls: 'mono' },
  { id: 'operator', label: t('Operador'), text: x('OPERATOR'), cls: 'mono' },
  { id: 'comment', label: t('Comentário'), text: (q) => q.comment ?? '', cls: 'wide' },
];

const BY_ID = new Map(LOG_COLS.map((c) => [c.id, c]));
/** As que o log sempre teve. */
export const DEFAULT_COLS = LOG_COLS.slice(0, 12).map((c) => c.id);

/** Lista guardada → ids válidos, sem repetir. O indicativo nunca sai: sem ele a linha não diz de quem é. */
export function cleanCols(v: unknown): string[] {
  if (!Array.isArray(v)) return [...DEFAULT_COLS];
  const out = [...new Set(v.filter((id): id is string => typeof id === 'string' && BY_ID.has(id)))];
  if (!out.length) return [...DEFAULT_COLS];
  if (!out.includes('call')) out.unshift('call');
  return out;
}

export const colsOf = (ids: string[]): LogCol[] => ids.map((id) => BY_ID.get(id)!);

export function toggleCol(ids: string[], id: string): string[] {
  if (id === 'call') return ids;
  return cleanCols(ids.includes(id) ? ids.filter((k) => k !== id) : [...ids, id]);
}

/** Troca de lugar com a vizinha (-1 = antes, 1 = depois). */
export function moveCol(ids: string[], id: string, by: -1 | 1): string[] {
  const i = ids.indexOf(id);
  const j = i + by;
  if (i < 0 || j < 0 || j >= ids.length) return ids;
  const out = [...ids];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}
