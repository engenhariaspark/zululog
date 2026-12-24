/**
 * Faróis NCDXF/IARU: 18 estações pelo mundo que se revezam em cinco frequências. Cada uma manda 10 s em 14.100 e passa
 * para a frequência seguinte; o ciclo inteiro leva 3 minutos, contado da hora cheia. Tabela: ncdxf.org/beacon.
 */
export const BEACON_BANDS: { band: string; mhz: number }[] = [
  { band: '20m', mhz: 14.1 },
  { band: '17m', mhz: 18.11 },
  { band: '15m', mhz: 21.15 },
  { band: '12m', mhz: 24.93 },
  { band: '10m', mhz: 28.2 },
];

export interface Beacon {
  call: string;
  /** cidade e, quando ajuda, o país; nome próprio, igual em todos os idiomas */
  place: string;
  grid: string;
}

/** Na ordem em que entram em 14.100. */
export const BEACONS: Beacon[] = [
  { call: '4U1UN', place: 'New York (ONU/UN)', grid: 'FN30as' },
  { call: 'VE8AT', place: 'Inuvik, Canada', grid: 'CP38gh' },
  { call: 'W6WX', place: 'California, USA', grid: 'CM97bd' },
  { call: 'KH6RS', place: 'Maui, Hawaii', grid: 'BL10ts' },
  { call: 'ZL6B', place: 'Masterton, New Zealand', grid: 'RE78tw' },
  { call: 'VK6RBP', place: 'Perth, Australia', grid: 'OF87av' },
  { call: 'JA2IGY', place: 'Mt. Asama, Japan', grid: 'PM84jk' },
  { call: 'RR9O', place: 'Novosibirsk, Russia', grid: 'NO14kx' },
  { call: 'VR2B', place: 'Hong Kong', grid: 'OL72bg' },
  { call: '4S7B', place: 'Colombo, Sri Lanka', grid: 'MJ96wv' },
  { call: 'ZS6DN', place: 'Pretoria, South Africa', grid: 'KG33xi' },
  { call: '5Z4B', place: 'Kimathi, Kenya', grid: 'KI88kv' },
  { call: '4X6TU', place: 'Tel Aviv, Israel', grid: 'KM72jb' },
  { call: 'OH2B', place: 'Lohja, Finland', grid: 'KP20eh' },
  { call: 'CS3B', place: 'Madeira', grid: 'IM12jt' },
  { call: 'LU4AA', place: 'Buenos Aires', grid: 'GF05tj' },
  { call: 'OA4B', place: 'Lima, Peru', grid: 'FH17mw' },
  { call: 'YV5B', place: 'Caracas, Venezuela', grid: 'FK60nd' },
];

const SLOT = 10_000;
export const CYCLE = BEACONS.length * SLOT;

/** Quem transmite na frequência `band` (0–4) neste instante. */
export const beaconAt = (ms: number, band: number): number => {
  const slot = Math.floor(ms / SLOT) - band;
  return ((slot % BEACONS.length) + BEACONS.length) % BEACONS.length;
};

/** Milissegundos até a próxima troca. */
export const slotLeft = (ms: number): number => SLOT - (ms % SLOT);

/** Em qual das cinco frequências o farol está agora; undefined = calado. */
export function bandOfBeacon(ms: number, beacon: number): number | undefined {
  const i = BEACON_BANDS.findIndex((_, b) => beaconAt(ms, b) === beacon);
  return i < 0 ? undefined : i;
}

/** Quanto falta para o farol entrar nesta frequência (0 = está nela). */
export function waitFor(ms: number, beacon: number, band: number): number {
  if (beaconAt(ms, band) === beacon) return 0;
  const start = (beacon + band) * SLOT;
  return (((start - (ms % CYCLE)) % CYCLE) + CYCLE) % CYCLE;
}
