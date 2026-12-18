/**
 * A regra única de "é o mesmo contato?". Importação, repetidos, confirmações, marcas de envio e o complemento que vem
 * do WSJT-X perguntam aqui, para não darem respostas diferentes.
 *
 * Cada aspecto responde `sim`, `talvez` (um dos dois não diz, ou só diz a família do modo) ou `nao`.
 * Quem pergunta decide o que fazer com o `talvez`; um `nao` sempre quer dizer dois contatos.
 */
import { DIGITAL_VOICE, modeGroup, modesAgree, submodesClash } from './bands';
import { satKey } from './satname';
import type { Qso } from './types';

export type Same = 'sim' | 'talvez' | 'nao';

/** O que identifica um contato, além de indicativo, hora e banda. Vazio (ou 0) = não diz. */
export interface Ident {
  mode: string;
  submode?: string;
  /** o seu indicativo */
  station: string;
  /** propagação (TR, EME, SAT…) */
  prop: string;
  sat: string;
  dxcc: number;
}

const up = (s: string | undefined) => (s ?? '').trim().toUpperCase();

/** Propagação; só o nome do satélite já diz que foi por satélite. */
export const propOf = (q: Qso): string => up(q.extra?.PROP_MODE) || (q.extra?.SAT_NAME?.trim() ? 'SAT' : '');

export const ident = (q: Qso): Ident => ({ mode: q.mode, submode: q.submode, station: up(q.stationCall), prop: propOf(q), sat: satKey(q.extra?.SAT_NAME), dxcc: q.dxcc ?? 0 });

const one = (a: string | number, b: string | number): Same => (a === b ? 'sim' : !a || !b ? 'talvez' : 'nao');

/** Nome mais exato do modo: JT65 + JT65B → JT65B. As bandas laterais são todas SSB, e BPSK31 é o PSK31. */
const modeName = (m: { mode: string; submode?: string }) => (up(m.submode) || up(m.mode)).replace(/^(USB|LSB)$/, 'SSB').replace(/^BPSK(?=\d)/, 'PSK').replace(/^D-STAR$/, 'DSTAR').replace(/^FUSION$/, 'C4FM');

/** Pode ser o mesmo modo? Nos digitais vale também o submodo: JT65A não é JT65B, mas JT65 pode ser qualquer um dos dois. */
export function compareMode(a: { mode: string; submode?: string }, b: { mode: string; submode?: string }): Same {
  if (modeName(a) === modeName(b)) return 'sim';
  if (!modesAgree(a.mode, b.mode)) return 'nao';
  if (modeGroup(a.mode) !== 'DIGI') {
    // voz digital: DMR não é C4FM; as bandas laterais de fonia não importam
    const [x, y] = [a, b].map((z) => up(z.submode || z.mode));
    return DIGITAL_VOICE.test(x) && DIGITAL_VOICE.test(y) && !modesAgree(x, y) ? 'nao' : 'talvez';
  }
  const [x, y] = [a, b].map((z) => ({ mode: up(z.mode), sub: up(z.submode) }));
  if (x.sub && y.sub) return modesAgree(x.sub, y.sub) ? 'talvez' : 'nao';
  // só um diz o submodo: serve se o outro só diz a família (JT65), não se diz outro (JT65B)
  const [sub, other] = x.sub ? [x.sub, y.mode] : [y.sub, x.mode];
  return !sub || x.mode === y.mode || modesAgree(sub, other) ? 'talvez' : 'nao';
}

/**
 * A propagação anotada pelos dois operadores. Entre as terrestres (TR, ES, F2…) cada um anota a sua opinião; satélite, lua
 * e repetidora são caminhos diferentes, e um não confirma o outro.
 */
const pathOf = (prop: string) => (!prop ? '' : prop === 'SAT' || prop === 'EME' ? prop : /^(RPT|ECH|IRL|INTERNET)$/.test(prop) ? 'RPT' : 'TERRA');

/** Compara aspecto por aspecto. `others`: um dos lados é o que o outro operador anotou (confirmação). */
export function compare(a: Ident, b: Ident, others = false): { mode: Same; station: Same; prop: Same; sat: Same; dxcc: Same } {
  return {
    mode: compareMode(a, b),
    station: one(a.station, b.station),
    prop: others ? one(pathOf(a.prop), pathOf(b.prop)) : one(a.prop, b.prop),
    sat: one(a.sat, b.sat),
    dxcc: one(a.dxcc, b.dxcc),
  };
}

/** São dois contatos com certeza: algum aspecto diz "não". */
export const differ = (a: Ident, b: Ident, others = false): boolean => Object.values(compare(a, b, others)).includes('nao');

/** Feitos com indicativos seus diferentes (PR8EP e PR8EP/P) são dois QSOs; se um deles não diz, pode ser o mesmo. */
export const sameStation = (a: Qso, b: Qso): boolean => compare(ident(a), ident(b)).station !== 'nao';

/**
 * Propagação ou satélite diferentes são dois QSOs, mesmo na mesma hora. Se um deles não diz, pode ser o mesmo
 * (digitado à mão, e depois chega do WSJT-X). "AO-91" e "RADFXSAT" são o mesmo satélite.
 */
export const sameSat = (a: Qso, b: Qso): boolean => {
  const c = compare(ident(a), ident(b));
  return c.prop !== 'nao' && c.sat !== 'nao';
};

/**
 * Dois registros do seu log: pode ser o mesmo contato? (além de indicativo, minuto, banda e modo). O país não entra: quem
 * corrigiu o país no log e importa o arquivo de novo não ganha um QSO repetido.
 */
export const sameQso = (a: Qso, b: Qso): boolean => sameStation(a, b) && sameSat(a, b) && !submodesClash(a, b);

/** Os dois são contatos diferentes, contando o modo? (FT8 e FT4 no mesmo minuto) */
export const twoContacts = (a: Qso, b: Qso): boolean => !sameQso(a, b) || compareMode(a, b) === 'nao';

/**
 * Este QSO continua sendo o contato que era? Indicativo, hora, banda, modo, submodo, estação ou satélite diferentes, ou
 * que passaram a existir: o que foi enviado, confirmado ou completado era de outro.
 */
export function sameContact(a: Qso, b: Qso): boolean {
  const k = (q: Qso) => [q.call, q.start, q.band, q.mode].join('|').toUpperCase();
  const c = compare(ident(a), ident(b));
  return k(a) === k(b) && c.station === 'sim' && c.prop === 'sim' && c.sat === 'sim' && sameSubmode(a, b);
}

/**
 * Submodo igual, contando quando ele aparece ou some (JT65 × JT65B). Só a banda lateral do SSB (USB/LSB) não muda o
 * contato: ela não vai para o LoTW nem para o QRZ como modo.
 */
function sameSubmode(a: Qso, b: Qso): boolean {
  const [x, y] = [a, b].map((q) => (q.submode ?? '').trim().toUpperCase());
  if (x === y) return true;
  if (submodesClash(a, b)) return false;
  if (x && y) return true;
  return /^(USB|LSB)$/.test(x || y) && (a.mode ?? '').toUpperCase() === 'SSB';
}
