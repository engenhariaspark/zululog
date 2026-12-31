/** Bandas de radioamador (limites em MHz, faixa larga de todas as regiões). */
export const BANDS: { band: string; lo: number; hi: number; dial: number }[] = [
  { band: '2190m', lo: 0.1357, hi: 0.1378, dial: 0.1365 },
  { band: '630m', lo: 0.472, hi: 0.479, dial: 0.4742 },
  { band: '160m', lo: 1.8, hi: 2.0, dial: 1.84 },
  { band: '80m', lo: 3.5, hi: 4.0, dial: 3.573 },
  { band: '60m', lo: 5.06, hi: 5.45, dial: 5.357 },
  { band: '40m', lo: 7.0, hi: 7.3, dial: 7.074 },
  { band: '30m', lo: 10.1, hi: 10.15, dial: 10.136 },
  { band: '20m', lo: 14.0, hi: 14.35, dial: 14.074 },
  { band: '17m', lo: 18.068, hi: 18.168, dial: 18.1 },
  { band: '15m', lo: 21.0, hi: 21.45, dial: 21.074 },
  { band: '12m', lo: 24.89, hi: 24.99, dial: 24.915 },
  { band: '10m', lo: 28.0, hi: 29.7, dial: 28.074 },
  { band: '6m', lo: 50.0, hi: 54.0, dial: 50.313 },
  { band: '4m', lo: 70.0, hi: 71.0, dial: 70.154 },
  { band: '2m', lo: 144.0, hi: 148.0, dial: 144.174 },
  { band: '1.25m', lo: 222.0, hi: 225.0, dial: 222.065 },
  { band: '70cm', lo: 420.0, hi: 450.0, dial: 432.174 },
  { band: '33cm', lo: 902.0, hi: 928.0, dial: 902.1 },
  { band: '23cm', lo: 1240.0, hi: 1300.0, dial: 1296.174 },
  { band: '13cm', lo: 2300.0, hi: 2450.0, dial: 2304.1 },
  { band: '9cm', lo: 3300.0, hi: 3500.0, dial: 3400.1 },
  { band: '6cm', lo: 5650.0, hi: 5925.0, dial: 5760.1 },
  { band: '3cm', lo: 10000.0, hi: 10500.0, dial: 10368.1 },
  { band: '1.25cm', lo: 24000.0, hi: 24250.0, dial: 24048.1 },
  { band: '6mm', lo: 47000.0, hi: 47200.0, dial: 47088.1 },
  { band: '4mm', lo: 75500.0, hi: 81000.0, dial: 76032.1 },
  { band: '2.5mm', lo: 119980.0, hi: 123000.0, dial: 122250.1 },
  { band: '2mm', lo: 134000.0, hi: 149000.0, dial: 134928.1 },
  { band: '1mm', lo: 241000.0, hi: 250000.0, dial: 241000.0 },
];

/** Bandas do ADIF que o Papa Yankee Logger não oferece, mas que existem num log importado. */
const OTHER_BANDS = ['560m', '8m', '5m', 'submm'];
/** A banda existe? "2OM" (letra O) não. */
export const knownBand = (b: string): boolean => OTHER_BANDS.includes(b) || BANDS.some((x) => x.band === b);

/** Bandas que aparecem no quadro de "já trabalhado" (HF + 6 m + 2 m). */
export const MATRIX_BANDS = ['160m', '80m', '60m', '40m', '30m', '20m', '17m', '15m', '12m', '10m', '6m', '2m'];

export function bandOf(mhz: number | undefined): string | undefined {
  if (mhz === undefined || !isFinite(mhz)) return undefined;
  return BANDS.find((b) => mhz >= b.lo && mhz <= b.hi)?.band;
}

/** Frequência como foi gravada: 3 casas no mínimo (14.200), até 6 quando há (14.074025). */
export function fmtMhz(mhz: number | undefined): string {
  if (mhz === undefined || !isFinite(mhz)) return '';
  return mhz.toFixed(6).replace(/0{1,3}$/, '');
}

/**
 * Frequência escrita sem dizer a unidade: MHz ("14.074") ou kHz ("14074"). Um número grande é kHz,
 * a não ser que só caia numa banda de micro-ondas em MHz ("2400.05", "10489.6") ou que a banda já escolhida
 * seja a dele em MHz: 10136 com 3 cm é 10136 MHz, não 10,136 MHz. O pequeno é MHz, menos o que só existe em kHz (475, 137).
 */
export function toMhz(n: number, band?: string): number {
  if (band && bandOf(n) === band) return n;
  if (n <= 1000) return !bandOf(n) && bandOf(n / 1000) ? n / 1000 : n;
  return !bandOf(n / 1000) && bandOf(n) ? n : n / 1000;
}

export interface ModeDef {
  mode: string;
  /** Modo e submodo como vão para o ADIF. */
  adifMode: string;
  adifSubmode?: string;
  /** Grupo para o quadro e para as estatísticas. */
  group: 'PHONE' | 'CW' | 'DIGI';
  rst: string;
}

export const MODES: ModeDef[] = [
  { mode: 'SSB', adifMode: 'SSB', group: 'PHONE', rst: '59' },
  { mode: 'CW', adifMode: 'CW', group: 'CW', rst: '599' },
  { mode: 'FT8', adifMode: 'FT8', group: 'DIGI', rst: '-10' },
  { mode: 'FT4', adifMode: 'MFSK', adifSubmode: 'FT4', group: 'DIGI', rst: '-10' },
  { mode: 'RTTY', adifMode: 'RTTY', group: 'DIGI', rst: '599' },
  { mode: 'PSK31', adifMode: 'PSK', adifSubmode: 'PSK31', group: 'DIGI', rst: '599' },
  { mode: 'JS8', adifMode: 'MFSK', adifSubmode: 'JS8', group: 'DIGI', rst: '-10' },
  { mode: 'Q65', adifMode: 'MFSK', adifSubmode: 'Q65', group: 'DIGI', rst: '-10' },
  { mode: 'JT65', adifMode: 'JT65', group: 'DIGI', rst: '-10' },
  { mode: 'MSK144', adifMode: 'MSK144', group: 'DIGI', rst: '+00' },
  { mode: 'AM', adifMode: 'AM', group: 'PHONE', rst: '59' },
  { mode: 'FM', adifMode: 'FM', group: 'PHONE', rst: '59' },
  { mode: 'DIGITALVOICE', adifMode: 'DIGITALVOICE', group: 'PHONE', rst: '59' },
];

export function modeDef(mode: string): ModeDef | undefined {
  return MODES.find((m) => m.mode === mode.toUpperCase());
}

/** Voz digital anotada pelo nome do sistema: é fonia, não modo digital. */
export const DIGITAL_VOICE = /^(C4FM|DMR|D-?STAR|FREEDV|FUSION|M17|NXDN|P25)$/;

/** Grupo do modo (PHONE, CW ou DIGI); modo desconhecido conta como digital. */
export function modeGroup(mode: string): 'PHONE' | 'CW' | 'DIGI' {
  const up = mode.toUpperCase();
  const def = modeDef(up);
  if (def) return def.group;
  if (['USB', 'LSB', 'PHONE', 'PH'].includes(up) || DIGITAL_VOICE.test(up)) return 'PHONE';
  return 'DIGI';
}

/** Submodos do ADIF que aparecem como nome do modo (PSK63, MFSK16, FST4…): de quem são. */
const MFSK_SUB = /^(FSQCALL|FST4W?|FT[24]|JS8|JTMS|MFSK\d+L?|Q65)$/;
const PSK_SUB = /^(8PSK\d\w*|Q?PSK\d\w*|PSKAM\d+|PSKFEC31|FSK31|SIM31)$/;
function parentMode(sub: string): string | undefined {
  return MFSK_SUB.test(sub) ? 'MFSK' : PSK_SUB.test(sub) ? 'PSK' : undefined;
}

/** Converte modo/submodo do ADIF para o modo que mostramos. */
export function fromAdifMode(mode: string, submode?: string): { mode: string; submode?: string } {
  const m = mode.trim().toUpperCase();
  const s = submode?.trim().toUpperCase() || undefined;
  // USB/LSB como modo é do ADIF antigo: hoje é SSB com a banda lateral no submodo (0.34.3)
  if (m === 'USB' || m === 'LSB') return { mode: 'SSB', submode: s ?? m };
  if (s) {
    const bySub = MODES.find((d) => d.adifMode === m && d.adifSubmode === s);
    if (bySub) return { mode: bySub.mode };
    // outros submodos conhecidos de MFSK e PSK: o submodo vira o nome do modo (toAdifMode desfaz)
    if (parentMode(s) === m) return { mode: s };
  }
  return { mode: m, submode: s };
}

/** Converte o modo mostrado para o par modo/submodo do ADIF. */
export function toAdifMode(mode: string, submode?: string): { mode: string; submode?: string } {
  const def = modeDef(mode);
  if (def) return { mode: def.adifMode, submode: def.adifSubmode ?? submode };
  const up = mode.toUpperCase();
  const parent = parentMode(up);
  return parent ? { mode: parent, submode: up } : { mode: up, submode };
}

export function defaultRst(mode: string): string {
  return modeDef(mode)?.rst ?? '59';
}

/**
 * Modo para mandar ao rádio (CAT) a partir do modo do log: SSB = LSB abaixo de 10 MHz (fora os 60 m) e USB acima;
 * digitais pela placa de som = DATA-U. `undefined` = não mexer no modo do rádio.
 */
export function rigModeFor(mode: string, mhz: number): string | undefined {
  const up = mode.toUpperCase();
  if (up === 'SSB' || up === 'SSTV') return mhz < 10 && !(mhz >= 5.06 && mhz <= 5.45) ? 'LSB' : 'USB';
  if (up === 'USB' || up === 'LSB' || up === 'AM' || up === 'FM' || up === 'CW') return up;
  if (up === 'DIGITALVOICE') return undefined;
  return modeGroup(up) === 'DIGI' ? 'DATA-U' : undefined;
}

const sameGroup = (a: string, b: string) => modeGroup(a) === modeGroup(b);
/** Modos do ADIF que têm variações com o nome deles na frente (JT65B, OLIVIA 8/250…): sem dizer qual, serve para todas. */
const FAMILY = /^(CHIP|DOMINO|HELL|ISCAT|JT4|JT9|JT65|MFSK|MT63|OLIVIA|OPERA|PSK|QRA64|ROS|RTTY|THOR|THRB|V4)$/;
/**
 * Os dois modos podem ser o mesmo QSO? Iguais, ou um deles só diz a família: DATA serve para qualquer digital, MFSK para
 * FT4, PSK para PSK31, JT65 para JT65B. Nomes parecidos não bastam: PSK31 e QPSK31, FST4 e FST4W são outros modos.
 */
export function modesAgree(a: string, b: string): boolean {
  // BPSK31 é só outro nome do PSK31
  const [x, y] = [a, b].map((m) => m.trim().toUpperCase().replace(/^BPSK(?=\d)/, 'PSK').replace(/^D-STAR$/, 'DSTAR').replace(/^FUSION$/, 'C4FM'));
  if (!sameGroup(x, y)) return false;
  if (x === y) return true;
  const voice = /^(SSB|USB|LSB)$/;
  // a banda lateral anotada errada é comum, e o LoTW e o eQSL só guardam SSB
  if (voice.test(x) && voice.test(y)) return true;
  const fam = (f: string, o: string) => /^(DATA|DIGI(TAL)?)$/.test(f) || toAdifMode(o).mode === f || (FAMILY.test(f) && o.startsWith(f));
  // "voz digital" sem dizer qual serve para D-STAR, C4FM, DMR…
  if ((x === 'DIGITALVOICE' && DIGITAL_VOICE.test(y)) || (y === 'DIGITALVOICE' && DIGITAL_VOICE.test(x))) return true;
  return modeGroup(x) === 'DIGI' && (fam(x, y) || fam(y, x));
}

/** Os dois QSOs dizem o submodo, e são submodos diferentes (JT65A e JT65B, DMR e C4FM)? USB e LSB não contam. */
export function submodesClash(a: { submode?: string }, b: { submode?: string }): boolean {
  const [x, y] = [a, b].map((q) => (q.submode ?? '').trim());
  return !!x && !!y && !modesAgree(x, y);
}
