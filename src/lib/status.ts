/** Campos de QSL e de envio do ADIF: uma letra só, que cada programa grava do seu jeito ("y", " Y "). */
const RCVD = new Set(['qslRcvd', 'lotwRcvd', 'eqslRcvd']);
export const STATUS_FIELDS = ['qslSent', 'qslRcvd', 'lotwSent', 'lotwRcvd', 'eqslSent', 'eqslRcvd'] as const;
const STATUS_EXTRA = /^(QRZCOM|CLUBLOG|HRDLOG)_QSO_(UPLOAD|DOWNLOAD)_STATUS$/;

/** "y" → "Y". Recebido "V" (verificado, antigo no ADIF: já deu crédito) também é confirmado. */
const code = (k: string, v: string) => {
  const s = v.trim().toUpperCase();
  return s === 'V' && RCVD.has(k) ? 'Y' : s;
};

/** Acerta as letras de status de um QSO que acabou de chegar (arquivo ou banco). Muda o próprio objeto. */
export function cleanStatus<T extends { extra: Record<string, string> }>(q: T): T {
  const o = q as unknown as Record<string, unknown>;
  for (const k of STATUS_FIELDS) {
    const v = o[k];
    if (typeof v === 'string') o[k] = code(k, v) || undefined;
  }
  for (const k of Object.keys(q.extra)) if (STATUS_EXTRA.test(k)) q.extra[k] = code(k, q.extra[k]);
  return q;
}
