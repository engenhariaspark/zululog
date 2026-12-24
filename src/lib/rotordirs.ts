/** Direções prontas do rotor. Sem lista própria, valem as sugeridas, calculadas pelo grid da estação. */
import { bearing, gridToLatLon, isGrid } from './geo';
import { t } from './i18n';

export interface RotorDir {
  label: string;
  az: number;
}

/** Um ponto no meio de cada região, por onde a antena aberta cobre o resto. */
const PLACES: [string, number, number][] = [
  [t('Europa'), 50, 10],
  [t('Japão'), 36, 138],
  [t('EUA leste'), 40, -77],
  [t('EUA oeste'), 38, -120],
  [t('Caribe'), 18, -68],
  [t('África do Sul'), -29, 25],
  [t('Oriente Médio'), 28, 47],
  [t('Oceania'), -30, 145],
];

export const MAX_DIRS = 12;
/** 0–359 inteiro. */
export const wholeAz = (n: number): number => ((Math.round(n) % 360) + 360) % 360;

export function suggestedDirs(grid: string): RotorDir[] {
  if (!isGrid(grid)) return [];
  const me = gridToLatLon(grid)!;
  return PLACES.map(([label, lat, lon]) => ({ label, az: wholeAz(bearing(me, { lat, lon })) }));
}

/** Lista guardada; null = usar as sugeridas. Linha sem nome ou sem número fica de fora. */
export function cleanDirs(v: unknown): RotorDir[] | null {
  if (!Array.isArray(v)) return null;
  return v
    .filter((d) => d && typeof d.label === 'string' && d.label.trim() && d.az !== '' && d.az !== null && Number.isFinite(Number(d.az)))
    .map((d) => ({ label: d.label.trim().slice(0, 20), az: wholeAz(Number(d.az)) }))
    .slice(0, MAX_DIRS);
}

/** Correção do indicador: −180 a 180; vazio ou inválido = 0. */
export function cleanOffset(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(-180, Math.min(180, n)) : 0;
}

/** Posição de descanso; vazio = nenhuma. */
export const cleanPark = (v: unknown): number | null => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : wholeAz(Number(v)));
