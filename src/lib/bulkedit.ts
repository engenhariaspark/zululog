/** Trocar um campo em muitos QSOs (Gerenciador de QSOs): confere o valor antes e aplica. */
import { bandOf } from './bands';
import { isGrid } from './geo';
import type { Qso } from './types';

export type FieldId = 'band' | 'mode' | 'rstSent' | 'rstRcvd' | 'comment' | 'stationCall' | 'myGrid' | 'txPwr' | 'qslSent' | 'qslRcvd' | 'lotwSent' | 'eqslSent' | 'QSL_VIA' | 'OPERATOR' | 'CONTEST_ID' | 'MY_RIG' | 'MY_ANTENNA' | 'QRZCOM_QSO_UPLOAD_STATUS' | 'CLUBLOG_QSO_UPLOAD_STATUS';

const EXTRA = new Set<FieldId>(['QSL_VIA', 'OPERATOR', 'CONTEST_ID', 'MY_RIG', 'MY_ANTENNA', 'QRZCOM_QSO_UPLOAD_STATUS', 'CLUBLOG_QSO_UPLOAD_STATUS']);
/** Situação do envio a um serviço: na tela é uma lista (a enviar, enviado, não enviar). */
export const SEND_FIELDS = new Set<FieldId>(['lotwSent', 'eqslSent', 'QRZCOM_QSO_UPLOAD_STATUS', 'CLUBLOG_QSO_UPLOAD_STATUS']);
const STATUS: Partial<Record<FieldId, RegExp>> = { qslSent: /^[YNRQI]$/, qslRcvd: /^[YNRIV]$/, lotwSent: /^[YNRQI]$/, eqslSent: /^[YNRQI]$/, QRZCOM_QSO_UPLOAD_STATUS: /^[YNI]$/, CLUBLOG_QSO_UPLOAD_STATUS: /^[YNI]$/ };

/** O valor serve para o campo? Vazio apaga o campo (menos banda e modo, que não ficam sem valor). */
export function fieldOk(f: FieldId, v: string): boolean {
  const val = v.trim();
  if (f === 'band' || f === 'mode') return !!val;
  if (!val) return true;
  if (f === 'txPwr') return Number(val.replace(',', '.')) > 0 && isFinite(Number(val.replace(',', '.')));
  if (f === 'myGrid') return isGrid(val);
  if (f === 'stationCall' || f === 'OPERATOR') return /^[A-Z0-9/]{3,}$/i.test(val) && /\d/.test(val);
  return STATUS[f]?.test(val.toUpperCase()) ?? true;
}

/** Troca o modo; o submodo (USB, LSB…) é do modo antigo e sai junto. */
export function withMode(q: Qso, mode: string): Qso {
  return q.mode === mode ? q : { ...q, mode, submode: undefined };
}

export function setField(q: Qso, f: FieldId, v: string): Qso {
  const val = v.trim();
  if (EXTRA.has(f)) {
    const extra = { ...q.extra };
    if (val) extra[f] = f === 'QSL_VIA' || f === 'OPERATOR' || f in STATUS ? val.toUpperCase() : val;
    else delete extra[f];
    // a data do envio era do envio que deixou de valer
    if (f in STATUS && val.toUpperCase() !== 'Y') delete extra[f.replace('_STATUS', '_DATE')];
    return { ...q, extra };
  }
  if (f === 'txPwr') return { ...q, txPwr: val ? Number(val.replace(',', '.')) : undefined };
  if (f === 'stationCall' || f in STATUS) return { ...q, [f]: val.toUpperCase() || undefined };
  if (f === 'mode') return val ? withMode(q, val) : q;
  // frequência de outra banda não fica: o QSO sairia do lugar no próximo programa
  if (f === 'band') return val ? { ...q, band: val, freq: q.freq !== undefined && bandOf(q.freq) !== val ? undefined : q.freq } : q;
  return { ...q, [f]: val || undefined };
}
