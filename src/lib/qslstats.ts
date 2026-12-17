/** Números do QSL Manager: quanto foi enviado, falta enviar e voltou confirmado em cada meio. */
import type { Qso } from './types';
import { clublogPending, clublogSent, eqslPending, lotwPending, qrzlogConfirmed, qrzlogPending, qrzlogSent } from './online';

export interface QslLine {
  id: 'papel' | 'lotw' | 'eqsl' | 'clublog' | 'qrz';
  name: string;
  sent: number;
  /** Falta enviar (para o papel: cartões pedidos ou recebidos sem resposta). */
  pending: number;
  /** Confirmações recebidas; undefined quando o serviço não confirma (ClubLog). */
  confirmed?: number;
}

const up = (s: string | undefined) => (s ?? '').toUpperCase();

/** `foreign`: feito com outro indicativo seu, que não é o da conta do serviço: ele não vai por ela.
 * `noCert`: o LoTW não aceita esse QSO (fora das datas do certificado), então ele não conta como a enviar. */
export function qslSummary(log: Qso[], noCert: (q: Qso) => boolean = () => false, foreign: (s: 'eqsl' | 'clublog', q: Qso) => boolean = () => false): QslLine[] {
  const z = (id: QslLine['id'], name: string, conf = true): QslLine => ({ id, name, sent: 0, pending: 0, confirmed: conf ? 0 : undefined });
  const papel = z('papel', 'QSL');
  const lotw = z('lotw', 'LoTW');
  const eqsl = z('eqsl', 'eQSL');
  const club = z('clublog', 'ClubLog', false);
  const qrz = z('qrz', 'QRZ.com');
  for (const q of log) {
    const ps = up(q.qslSent);
    if (ps === 'Y') papel.sent++;
    else if (ps === 'R' || ps === 'Q' || q.qslRcvd === 'Y') papel.pending++;
    if (q.qslRcvd === 'Y') papel.confirmed!++;
    if (up(q.lotwSent) === 'Y') lotw.sent++;
    if (lotwPending(q) && !noCert(q)) lotw.pending++;
    if (q.lotwRcvd === 'Y') lotw.confirmed!++;
    if (up(q.eqslSent) === 'Y') eqsl.sent++;
    if (eqslPending(q) && !foreign('eqsl', q)) eqsl.pending++;
    if (q.eqslRcvd === 'Y') eqsl.confirmed!++;
    if (clublogSent(q)) club.sent++;
    if (clublogPending(q) && !foreign('clublog', q)) club.pending++;
    if (qrzlogSent(q)) qrz.sent++;
    if (qrzlogPending(q)) qrz.pending++;
    if (qrzlogConfirmed(q)) qrz.confirmed!++;
  }
  return [papel, lotw, eqsl, club, qrz];
}

/** Marca o cartão de papel como recebido hoje (QSL_RCVD=Y e QSL_RDATE). */
export function markReceived(q: Qso, today = new Date()): Qso {
  const d = today.toISOString().slice(0, 10).replace(/-/g, '');
  return { ...q, qslRcvd: 'Y', extra: { ...q.extra, QSL_RDATE: d } };
}
