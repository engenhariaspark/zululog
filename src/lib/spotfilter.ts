/** Filtros da lista do cluster: grupo de modo, sem FT8/FT4, já trabalhados, indicativo e direção da antena. */
import { modeGroup } from './bands';
import { callMatches, type Group } from './clusteralert';
import type { SpotItem } from './spots';
import type { Qso } from './types';

export interface SpotFilter {
  /** Grupos de modo escondidos. */
  hide: Group[];
  noFt: boolean;
  /** Esconder a estação que já está no log nessa banda e nesse grupo de modo. */
  noWorked: boolean;
  /** Direção: '' = todas, 'rotor' = para onde a antena aponta, ou graus ("0", "45"…). */
  dir: string;
  /** O caminho longo também conta. */
  long: boolean;
}

export const NO_FILTER: SpotFilter = { hide: [], noFt: false, noWorked: false, dir: '', long: false };
/** Meia abertura do lóbulo: uma direcional comum de HF abre uns 60° no total. */
export const HALF_BEAM = 30;

/** Quantos filtros estão ligados (o número no botão). */
export const filtersOn = (f: SpotFilter, call = ''): number =>
  (f.hide.length ? 1 : 0) + Number(f.noFt) + Number(f.noWorked) + (f.dir ? 1 : 0) + (call.trim() ? 1 : 0);

const slot = (call: string, band: string, mode: string) => `${call.toUpperCase()}|${band}|${modeGroup(mode)}`;
export const workedSlots = (log: Qso[]): Set<string> => new Set(log.map((q) => slot(q.call, q.band, q.mode)));

/** Os dois rumos estão no mesmo lóbulo? */
export function inBeam(az: number, beam: number, half = HALF_BEAM): boolean {
  const d = (((az - beam) % 360) + 360) % 360;
  return Math.min(d, 360 - d) <= half;
}

/** `az`: rumo curto até o país do spot. `beam`: para onde se olha; undefined = sem filtro de direção. */
export function spotPasses(s: Pick<SpotItem, 'call' | 'band' | 'mode'>, f: SpotFilter, call: string, worked: Set<string>, az: number | undefined, beam: number | undefined): boolean {
  if (f.hide.length && f.hide.includes(modeGroup(s.mode))) return false;
  if (f.noFt && /^FT[48]$/.test(s.mode)) return false;
  if (f.noWorked && worked.has(slot(s.call, s.band, s.mode))) return false;
  const c = call.trim();
  // sem curinga, o texto vale em qualquer parte do indicativo
  if (c && !(/[*?,;\s]/.test(c) ? callMatches(c, s.call) : s.call.includes(c.toUpperCase()))) return false;
  if (beam === undefined) return true;
  // sem saber onde fica, não dá para dizer que está na direção
  if (az === undefined) return false;
  return inBeam(az, beam) || (f.long && inBeam(az + 180, beam));
}

const KEY = 'zululog.cluster.filtro';
export function loadFilter(): SpotFilter {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...NO_FILTER, ...v, hide: Array.isArray(v?.hide) ? v.hide : [] };
  } catch {
    return { ...NO_FILTER };
  }
}
export const saveFilter = (f: SpotFilter) => localStorage.setItem(KEY, JSON.stringify(f));
