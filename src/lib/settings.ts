/** Configurações da estação e base de países, guardadas no próprio app. */
import type { Station } from './types';

const KEY = 'zululog.station';
const CTY_KEY = 'zululog.cty';

export const emptyStation: Station = {
  call: '', name: '', qth: '', grid: '', txPwr: 100, operator: '', owner: '',
  street: '', city: '', state: '', zip: '', county: '',
  country: '', dxcc: '', cqz: '', ituz: '', cont: '',
  iota: '', sota: '', pota: '', wwff: '', sig: '', sigInfo: '', rig: '', antenna: '', email: '',
};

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

const CTY_DATE_KEY = 'zululog.cty.date';

/** Base de países que vem com o programa (Big CTY do AD1C). */
export const BUNDLED_CTY_DATE = '2026-12-07';

/** Base de países atualizada pelo usuário (texto e data); null = usa a do programa. */
export function loadCtyText(): { text: string; date: string } | null {
  const text = localStorage.getItem(CTY_KEY);
  if (!text) return null;
  return { text, date: localStorage.getItem(CTY_DATE_KEY) ?? '' };
}

export function saveCtyText(text: string, date: string): void {
  localStorage.setItem(CTY_KEY, text);
  localStorage.setItem(CTY_DATE_KEY, date);
}
