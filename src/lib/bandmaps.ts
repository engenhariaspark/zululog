/** Vários mapas de banda lado a lado: quais bandas aparecem e o que fica de fora (0.43.0). */
import { BANDS } from './bands';
import type { SpotItem } from './spots';
import type { Alert } from './worked';

export const MAX_MAPS = 6;
export interface MapsCfg {
  bands: string[];
  /** Só país, banda ou modo que falta. */
  needed: boolean;
  /** Sem FT8/FT4: eles ficam todos na mesma frequência e cobrem o resto. */
  noFt: boolean;
}
export const DEFAULT_MAPS: MapsCfg = { bands: ['20m', '15m', '10m'], needed: false, noFt: true };

const order = (list: string[]) => BANDS.filter((b) => list.includes(b.band)).map((b) => b.band);

export function parseMaps(raw: string | null): MapsCfg {
  try {
    const v = raw ? JSON.parse(raw) : {};
    const bands = Array.isArray(v?.bands) ? order(v.bands).slice(0, MAX_MAPS) : [];
    return {
      bands: bands.length ? bands : [...DEFAULT_MAPS.bands],
      needed: v?.needed === true,
      noFt: v?.noFt !== false,
    };
  } catch {
    return { ...DEFAULT_MAPS, bands: [...DEFAULT_MAPS.bands] };
  }
}

/** Liga ou desliga uma banda. A última não sai e a sétima não entra. */
export function flipBand(list: string[], band: string): string[] {
  if (list.includes(band)) return list.length > 1 ? list.filter((b) => b !== band) : list;
  return list.length < MAX_MAPS ? order([...list, band]) : list;
}

export const isNeeded = (a: Alert | undefined): boolean => !!a && a !== 'WORKED' && a !== 'CONFIRMED';

/** Spots que entram nos mapas. */
export function mapSpots(spots: SpotItem[], cfg: MapsCfg, alertOf: (s: SpotItem) => Alert | undefined): SpotItem[] {
  return spots.filter((s) => cfg.bands.includes(s.band) && !(cfg.noFt && /^FT[48]$/.test(s.mode)) && (!cfg.needed || isNeeded(alertOf(s))));
}
