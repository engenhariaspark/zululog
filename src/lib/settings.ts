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

const CTY_AUTO_KEY = 'zululog.cty.auto';
const CTY_TRY_KEY = 'zululog.cty.try';
export const CTY_DAYS = 30;

/** Atualizar a base de países sozinho; ligado, a não ser que o operador desligue ou abra um arquivo dele. */
export const loadCtyAuto = (): boolean => localStorage.getItem(CTY_AUTO_KEY) !== 'off';
export const saveCtyAuto = (on: boolean): void => localStorage.setItem(CTY_AUTO_KEY, on ? 'on' : 'off');
export const loadCtyTry = (): number => Number(localStorage.getItem(CTY_TRY_KEY)) || 0;
export const saveCtyTry = (ms: number): void => localStorage.setItem(CTY_TRY_KEY, String(ms));

/**
 * Está na hora de buscar a base nova? Passou um mês da que está em uso; se a última tentativa falhou, espera um dia.
 * Data ou tentativa no futuro foi gravada com o relógio do PC adiantado, e não segura a busca.
 */
export function ctyDue(date: string, lastTry: number, now: number): boolean {
  const DAY = 86_400_000;
  const age = (now - Date.parse(date)) / DAY;
  if (age >= -1 && age < CTY_DAYS) return false;
  return lastTry > now || now - lastTry >= DAY;
}
