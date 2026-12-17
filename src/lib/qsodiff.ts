/** O que mudou entre duas versões de um QSO (histórico na janela Editar QSO). */
import { isSat } from './entity';
import { satKey } from './satname';
import { submodesClash } from './bands';
import type { Qso } from './types';

export interface FieldChange {
  field: string;
  before: string;
  after: string;
}

const empty = (v: unknown) => v === undefined || v === null || v === '';
const show = (v: unknown): string => (empty(v) ? '—' : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** Campos diferentes entre `before` e `after` (ignora o id), em ordem alfabética; os do ADIF (`extra`), um por um. */
export function diffQso(before: Qso, after: Qso): FieldChange[] {
  const flat = (q: Qso): Record<string, unknown> => {
    const { id: _id, extra, ...rest } = q;
    return { ...extra, ...rest };
  };
  const a = flat(before);
  const b = flat(after);
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])].sort();
  const out: FieldChange[] = [];
  for (const k of keys) {
    if (a[k] === b[k] || (empty(a[k]) && empty(b[k]))) continue;
    out.push({ field: k, before: show(a[k]), after: show(b[k]) });
  }
  return out;
}

const TOGETHER = [['band', 'freq'], ['mode', 'submode'], ['call', 'country', 'dxcc', 'cont', 'cqz', 'ituz']];

/**
 * Aplica em `cur` só o que mudou de `base` para `next`. Serve para dois que mexem no mesmo QSO
 * ao mesmo tempo (o operador editando e o envio ao eQSL marcando "enviado"): um não desfaz o outro.
 * Campos que dependem um do outro (banda e frequência; indicativo e país) vão juntos, para não misturar os dois.
 */
export function rebaseQso(base: Qso, next: Qso, cur: Qso): Qso {
  const merge = (b: Record<string, unknown>, n: Record<string, unknown>, c: Record<string, unknown>) => {
    const out = { ...c };
    for (const k of new Set([...Object.keys(b), ...Object.keys(n)])) {
      if (k === 'id' || k === 'extra' || b[k] === n[k]) continue;
      if (n[k] === undefined) delete out[k];
      else out[k] = n[k];
    }
    return out;
  };
  const rec = (q: Qso) => q as unknown as Record<string, unknown>;
  const out = merge(rec(base), rec(next), rec(cur));
  for (const g of TOGETHER) {
    if (g.some((k) => rec(base)[k] !== rec(next)[k]))
      for (const k of g) {
        if (rec(next)[k] === undefined) delete out[k];
        else out[k] = rec(next)[k];
      }
  }
  return { ...out, extra: merge(base.extra ?? {}, next.extra ?? {}, cur.extra ?? {}) } as unknown as Qso;
}

/** Campos de confirmação e de envio (menos o cartão enviado): valem para o QSO como ele estava ao sair daqui. */
const STATUS_EXTRA = /^(CLUBLOG_QSO_|QRZCOM_QSO_|HRDLOG_QSO_|LOTW_QSL|EQSL_QSL|EQSL_AG|QSLRDATE|QSL_RCVD|CREDIT_|APP_ZULULOG_WAVELOG|APP_CLUBLOG_QSOID|APP_LOTW|APP_QRZLOG)/;
export function hasStatus(q: Qso): boolean {
  return [q.lotwRcvd, q.lotwSent, q.eqslRcvd, q.eqslSent, q.qslRcvd].some((v) => v === 'Y') || Object.keys(q.extra ?? {}).some((k) => STATUS_EXTRA.test(k));
}
/** É o mesmo contato? Indicativo, hora, banda, modo, submodo, estação ou satélite diferentes: o que foi enviado ou confirmado era outro. */
export function sameContact(a: Qso, b: Qso): boolean {
  const k = (q: Qso) => [q.call, q.start, q.band, q.mode, q.stationCall ?? '', isSat(q) ? 'SAT' : (q.extra?.PROP_MODE ?? ''), satKey(q.extra?.SAT_NAME)].join('|').toUpperCase();
  return k(a) === k(b) && !submodesClash(a, b);
}

/**
 * Versão antiga `old` com as confirmações e os envios de agora (`cur`): eles chegam sem entrar no
 * histórico, e voltar a uma versão antiga apagaria o LoTW recebido depois dela.
 */
export function keepStatus(old: Qso, cur: Qso): Qso {
  const b = clearStatus(old);
  const st = Object.fromEntries(Object.entries(cur.extra ?? {}).filter(([k]) => STATUS_EXTRA.test(k)));
  return { ...b, lotwRcvd: cur.lotwRcvd, lotwSent: cur.lotwSent, eqslRcvd: cur.eqslRcvd, eqslSent: cur.eqslSent, qslRcvd: cur.qslRcvd, extra: { ...b.extra, ...st } };
}
export function clearStatus(q: Qso): Qso {
  return {
    ...q,
    lotwRcvd: undefined, lotwSent: undefined, eqslRcvd: undefined, eqslSent: undefined, qslRcvd: undefined,
    extra: Object.fromEntries(Object.entries(q.extra ?? {}).filter(([k]) => !STATUS_EXTRA.test(k))),
  };
}

/** Nome do campo como aparece na tela (o resto mostra o nome interno). */
export const FIELD_LABEL: Record<string, string> = {
  call: 'Indicativo',
  start: 'Data/hora UTC',
  end: 'Fim UTC',
  submode: 'Submodo',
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
