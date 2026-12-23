/** Lê o texto de uma linha do FT8/FT4 ("CQ DX PY2AA GG66", "K1ABC PY2AA -12"...) e diz o que ela vale. */
import { isGrid } from './geo';
import { alertFor, type Matrix } from './worked';
import type { Qso } from './types';

export interface Ft8Msg {
  /** Chamada geral (CQ, QRZ). */
  cq: boolean;
  /** Modificador do CQ: DX, NA, POTA, TEST... */
  cqMod: string;
  /** Quem transmitiu. */
  call: string;
  /** Para quem (vazio no CQ). */
  to: string;
  grid: string;
  /** -12, R-12, RRR, RR73, 73. */
  extra: string;
}

const CALL = /^[A-Z0-9]{1,3}[0-9][A-Z0-9]*[A-Z](\/[A-Z0-9]+)?$|^[A-Z0-9]+\/[A-Z0-9]{1,3}[0-9][A-Z0-9]*[A-Z]$/;
const clean = (s: string) => s.replace(/^<|>$/g, '');

export function looksLikeCall(s: string): boolean {
  const c = clean(s);
  return c.length >= 3 && c !== '...' && CALL.test(c);
}

export function parseFt8(text: string): Ft8Msg | null {
  const tk = text.trim().toUpperCase().split(/\s+/).filter(Boolean);
  if (tk.length < 2) return null;
  const out: Ft8Msg = { cq: false, cqMod: '', call: '', to: '', grid: '', extra: '' };
  let i = 0;
  if (tk[0] === 'CQ' || tk[0] === 'QRZ') {
    out.cq = true;
    i = 1;
    // "CQ DX PY2AA GG66": o segundo é modificador quando o terceiro é o indicativo
    if (tk.length >= 3 && !looksLikeCall(tk[1]) && looksLikeCall(tk[2])) {
      out.cqMod = tk[1];
      i = 2;
    }
    out.call = clean(tk[i] ?? '');
    const g = tk[i + 1] ?? '';
    if (isGrid(g) && g.length === 4 && g !== 'RR73') out.grid = g;
  } else {
    out.to = clean(tk[0]);
    out.call = clean(tk[1]);
    const r = tk[2] ?? '';
    if (r && isGrid(r) && r.length === 4 && r !== 'RR73') out.grid = r;
    else out.extra = r;
  }
  if (!looksLikeCall(out.call)) return null;
  return out;
}

/** O que a estação vale, do mais importante para o menos. */
export type Worth = 'ME' | 'NEW_ONE' | 'NEW_BAND' | 'NEW_MODE' | 'NEW_SLOT' | 'NEW_GRID' | 'NEW_CALL' | 'B4' | 'WORKED' | 'CONFIRMED';

export const WORTH_ORDER: Worth[] = ['ME', 'NEW_ONE', 'NEW_BAND', 'NEW_MODE', 'NEW_SLOT', 'NEW_GRID', 'NEW_CALL', 'B4', 'WORKED', 'CONFIRMED'];

/** Vale aviso? (os três últimos são só informativos) */
export function isNeeded(w: Worth | undefined): boolean {
  return !!w && WORTH_ORDER.indexOf(w) <= WORTH_ORDER.indexOf('NEW_CALL');
}

export interface WorthInput {
  msg: Ft8Msg;
  myCall: string;
  band: string;
  mode: string;
  matrix: Matrix | undefined;
  /** Indicativo já trabalhado nesta banda e modo. */
  workedB4: boolean;
  /** Indicativo já trabalhado em qualquer banda. */
  workedEver: boolean;
  /** Grid nunca trabalhado nesta banda. */
  gridNew: boolean;
}

export function worthOf(x: WorthInput): Worth | undefined {
  const me = x.myCall.toUpperCase();
  if (me && x.msg.to === me) return 'ME';
  if (x.workedB4) return 'B4';
  if (x.matrix) {
    const a = alertFor(x.matrix, x.band, x.mode);
    if (a === 'NEW_ONE' || a === 'NEW_BAND' || a === 'NEW_MODE' || a === 'NEW_SLOT') return a;
  }
  if (x.gridNew) return 'NEW_GRID';
  if (!x.workedEver) return 'NEW_CALL';
  if (!x.matrix) return undefined;
  return x.matrix.entity === 'confirmed' ? 'CONFIRMED' : 'WORKED';
}

/** Lugares escondidos nos Alertas FT8. */
export interface HidePlaces {
  /** O meu próprio país. */
  hideMine: boolean;
  /** Continentes (AF, AS, EU, NA, OC, SA). */
  hideConts: string[];
}

/**
 * A linha é de um lugar escondido? Quem está chamando você e país novo aparecem sempre: esconder a América do Sul
 * não pode esconder o país que falta nela. País desconhecido também aparece.
 */
export function hiddenPlace(worth: Worth | undefined, place: { dxcc?: number; cont?: string }, h: HidePlaces, myDxcc: number | undefined): boolean {
  if (worth === 'ME' || worth === 'NEW_ONE') return false;
  return (h.hideMine && !!myDxcc && place.dxcc === myDxcc) || (!!place.cont && h.hideConts.includes(place.cont));
}

/** Índice "indicativo|banda|modo" e "indicativo" do log (montado uma vez). */
export function callIndex(log: Qso[]): { b4: Set<string>; ever: Set<string>; grids: Set<string> } {
  const b4 = new Set<string>();
  const ever = new Set<string>();
  const grids = new Set<string>();
  for (const q of log) {
    b4.add(`${q.call}|${q.band}|${q.mode}`);
    ever.add(q.call);
    if (q.grid && q.grid.length >= 4) grids.add(`${q.grid.slice(0, 4).toUpperCase()}|${q.band}`);
  }
  return { b4, ever, grids };
}
