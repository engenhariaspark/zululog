/** Configurações da estação e base de países, guardadas no próprio app. */
import type { Station } from './types';

const KEY = 'zululog.station';
const CTY_KEY = 'zululog.cty';

export const emptyStation: Station = { call: '', name: '', qth: '', grid: '', txPwr: 100 };

export function loadStation(): Station {
  try {
    return { ...emptyStation, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Station>) };
  } catch {
    return { ...emptyStation };
  }
}

export function saveStation(s: Station): void {
  localStorage.setItem(KEY, JSON.stringify(s));
}

/** Texto do cty.dat / cty.csv carregado pelo usuário. */
export function loadCtyText(): string | null {
  return localStorage.getItem(CTY_KEY);
}

export function saveCtyText(text: string): void {
  localStorage.setItem(CTY_KEY, text);
}
