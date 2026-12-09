/** O que mudou entre duas versões de um QSO (histórico na janela Editar QSO). */
import type { Qso } from './types';

export interface FieldChange {
  field: string;
  before: string;
  after: string;
}

const show = (v: unknown): string => (v === undefined || v === null || v === '' ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Campos diferentes entre `before` e `after` (ignora o id), em ordem alfabética. */
export function diffQso(before: Qso, after: Qso): FieldChange[] {
  const a = before as unknown as Record<string, unknown>;
  const b = after as unknown as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => k !== 'id').sort();
  const out: FieldChange[] = [];
  for (const k of keys) {
    const x = show(a[k]);
    const y = show(b[k]);
    if (x !== y) out.push({ field: k, before: x, after: y });
  }
  return out;
}

/** Nome do campo como aparece na tela (o resto mostra o nome interno). */
export const FIELD_LABEL: Record<string, string> = {
  call: 'Indicativo',
  start: 'Data/hora UTC',
  band: 'Banda',
  mode: 'Modo',
  freq: 'Frequência',
  rstSent: 'RST env',
  rstRcvd: 'RST rec',
  name: 'Nome',
  qth: 'QTH',
  grid: 'Grid',
  comment: 'Comentário',
  txPwr: 'Potência',
  lotwRcvd: 'LoTW recebido',
  qslRcvd: 'QSL recebido',
  qslSent: 'QSL enviado',
  eqslRcvd: 'eQSL recebido',
  country: 'País',
};
