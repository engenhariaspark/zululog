/**
 * Completar QSOs antigos com a ficha do QRZ.com/HamQTH: só preenche o que está vazio
 * (nome, QTH, grid, estado, condado dos EUA, QSL via, IOTA). Nunca apaga nem troca o que já tem.
 */
import { baseCall } from './clubs';
import { isGrid } from './geo';
import type { CallData } from './qrz';
import type { Qso } from './types';

/** DXCC dos EUA (continental, Alasca, Havaí): só eles levam CNTY "UF,Condado". */
const US_DXCC = new Set([291, 6, 110]);

export type FillField = 'name' | 'qth' | 'grid' | 'state' | 'county' | 'qslVia' | 'iota';

export const FILL_FIELDS: FillField[] = ['name', 'qth', 'grid', 'state', 'county', 'qslVia', 'iota'];

export interface FillResult {
  qso: Qso;
  /** campos preenchidos */
  fields: FillField[];
}

/** O indicativo que se consulta: sem /P, /M, /QRP…; com prefixo de outro país fica o indicativo da pessoa. */
export const lookupCall = (call: string) => baseCall(call);

/**
 * A ficha vale para o lugar deste QSO? De PY2XX/P ou CT/PY2XX a ficha é a de casa: nome e QSL via servem,
 * QTH, grid, estado, condado e IOTA não. /QRP é só potência.
 */
const atHome = (call: string, ficha: string) => {
  const c = call.toUpperCase().trim().replace(/\/QRPP?$/, '');
  return c === ficha.toUpperCase().trim();
};

export function completeFromLookup(q: Qso, d: CallData | undefined, only: FillField[] = FILL_FIELDS): FillResult {
  if (!d) return { qso: q, fields: [] };
  const want = new Set(atHome(q.call, d.call) ? only : only.filter((f) => f === 'name' || f === 'qslVia'));
  const fields: FillField[] = [];
  const out: Qso = { ...q, extra: { ...q.extra } };
  const set = (f: FillField, ok: boolean, apply: () => void) => {
    if (want.has(f) && ok) {
      apply();
      fields.push(f);
    }
  };
  const first = (d.name ?? '').trim().split(/\s+/)[0];
  set('name', !q.name?.trim() && !!first, () => (out.name = first));
  set('qth', !q.qth?.trim() && !!d.qth?.trim(), () => (out.qth = d.qth!.trim()));
  set('grid', !q.grid?.trim() && isGrid(d.grid), () => (out.grid = d.grid!.trim().slice(0, 4).toUpperCase() + d.grid!.trim().slice(4).toLowerCase()));
  const st = (d.state ?? '').trim().toUpperCase();
  set('state', !q.extra.STATE?.trim() && /^[A-Z]{2,3}$/.test(st), () => (out.extra.STATE = st));
  const isUs = q.dxcc ? US_DXCC.has(q.dxcc) : false;
  const cty = (d.county ?? '').trim().replace(/\s+county$/i, '');
  const stFor = (out.extra.STATE ?? st).toUpperCase();
  set('county', isUs && !q.extra.CNTY?.trim() && !!cty && /^[A-Z]{2}$/.test(stFor), () => (out.extra.CNTY = `${stFor},${cty}`));
  set('qslVia', !q.extra.QSL_VIA?.trim() && !!d.qslVia?.trim(), () => (out.extra.QSL_VIA = d.qslVia!.trim().toUpperCase()));
  const iota = (d.iota ?? '').trim().toUpperCase();
  set('iota', !q.extra.IOTA?.trim() && /^[A-Z]{2}-\d{3}$/.test(iota), () => (out.extra.IOTA = iota));
  return fields.length ? { qso: out, fields } : { qso: q, fields };
}

/** O QSO precisa de alguma coisa que a ficha pode trazer? (para pular os completos) */
export function needsFill(q: Qso, only: FillField[] = FILL_FIELDS): boolean {
  // portátil: a consulta é pelo indicativo-base, então só o que a ficha de casa pode dar
  const w = new Set(atHome(q.call, lookupCall(q.call)) ? only : only.filter((f) => f === 'name' || f === 'qslVia'));
  const isUs = q.dxcc ? US_DXCC.has(q.dxcc) : false;
  return (
    (w.has('name') && !q.name?.trim()) ||
    (w.has('qth') && !q.qth?.trim()) ||
    (w.has('grid') && !q.grid?.trim()) ||
    (w.has('state') && !q.extra.STATE?.trim()) ||
    (w.has('county') && isUs && !q.extra.CNTY?.trim()) ||
    (w.has('qslVia') && !q.extra.QSL_VIA?.trim()) ||
    (w.has('iota') && !q.extra.IOTA?.trim())
  );
}
