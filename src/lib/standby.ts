/**
 * Quando o Papa Yankee Logger segue a frequência do WSJT-X/JTDX no lugar do CAT.
 * 'auto': o CAT não respondeu e o WSJT-X está aberto. 'manual': o operador soltou a porta para ele.
 */
export type Standby = 'none' | 'auto' | 'manual';

/** CAT mudo por este tempo, com o WSJT-X aberto: segue o WSJT-X (um tropeço na leitura não conta). */
export const CAT_OFF_MS = 4_000;
/** WSJT-X fechado por este tempo: volta ao CAT. Ele fecha e abre de novo ao trocar de configuração. */
export const WSJTX_BACK_MS = 10_000;

export interface StandbyInput {
  now: Standby;
  catOk: boolean;
  /** Há quanto tempo o CAT está sem resposta. */
  catOffMs: number;
  /** Frequência do WSJT-X aberto; 0 = fechado ou ainda sem frequência. */
  wsjtxHz: number;
  wsjtxOpen: boolean;
  /** Há quanto tempo o WSJT-X fechou; undefined = não apareceu desde que a porta foi solta. */
  wsjtxGoneMs?: number;
}

export function nextStandby(i: StandbyInput): Standby {
  if (i.now === 'none') return !i.catOk && i.catOffMs >= CAT_OFF_MS && i.wsjtxOpen && i.wsjtxHz > 0 ? 'auto' : 'none';
  if (i.catOk) return 'none';
  return !i.wsjtxOpen && i.wsjtxGoneMs !== undefined && i.wsjtxGoneMs >= WSJTX_BACK_MS ? 'none' : i.now;
}
