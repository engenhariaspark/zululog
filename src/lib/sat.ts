/** Satélites e modos de propagação (campos PROP_MODE, SAT_NAME, SAT_MODE do ADIF). */
import { t } from './i18n';

/** Modos de propagação do ADIF mais usados (vazio = não informado). */
export const PROP_MODES: [string, string][] = [
  ['', '—'],
  ['SAT', 'Satélite'],
  ['EME', 'Lua (EME)'],
  ['ES', 'Esporádica E'],
  ['F2', 'F2'],
  ['TEP', 'Transequatorial'],
  ['TR', 'Tropo'],
  ['MS', 'Meteoros'],
  ['AUR', 'Aurora'],
  ['RPT', 'Repetidora'],
  ['ION', 'Ionosfera'],
  ['GWAVE', 'Onda terrestre'],
  ['LOS', 'Visada direta'],
  ['INTERNET', 'Internet (EchoLink…)'],
];

/** Nomes que o LoTW aceita em SAT_NAME (os mais ativos). */
export const SATS: [string, string][] = [
  ['SO-50', 'SaudiSat-1C (FM)'],
  ['AO-91', 'Fox-1B (FM)'],
  ['AO-27', 'AMRAD-OSCAR 27 (FM)'],
  ['PO-101', 'Diwata-2 (FM)'],
  ['ISS', t('Estação Espacial (FM/APRS)')],
  ['IO-117', 'GreenCube (digipeater)'],
  ['QO-100', t("Es'hail-2 (geoestacionário)")],
  ['RS-44', 'DOSAAF-85 (linear)'],
  ['AO-7', 'AMSAT-OSCAR 7 (linear)'],
  ['FO-29', 'JAS-2 (linear)'],
  ['JO-97', 'JY1Sat (linear)'],
  ['CAS-4A', 'CAS-4A (linear)'],
  ['CAS-4B', 'CAS-4B (linear)'],
  ['XW-2B', 'XW-2B (linear)'],
  ['TO-108', 'CAS-6 (linear)'],
  ['AO-73', 'FUNcube-1 (linear)'],
  ['EO-88', 'Nayif-1 (linear)'],
  ['LO-90', 'LilacSat-1'],
  ['HO-113', 'CAS-9 (linear)'],
  ['AO-123', 'ASRTU-1 (FM)'],
];

/** Modo do satélite (SAT_MODE): banda de subida/descida, ex. "V/U" ou "U/V". */
export const SAT_MODES = ['V/U', 'U/V', 'U/S', 'S/X', 'V/V', 'L/U', 'U/U', 'H/U', 'A', 'B', 'J', 'LS'];

/** Campos ADIF de satélite / propagação. Nome do satélite sem modo vira PROP_MODE=SAT. */
export function satExtra(propMode: string, satName: string, satMode: string): Record<string, string> {
  const x: Record<string, string> = {};
  const name = satName.trim().toUpperCase();
  const pm = propMode.trim().toUpperCase() || (name ? 'SAT' : '');
  if (pm) x.PROP_MODE = pm;
  if (pm === 'SAT' && name) x.SAT_NAME = name;
  if (pm === 'SAT' && satMode.trim()) x.SAT_MODE = satMode.trim().toUpperCase();
  return x;
}
