/**
 * A regra única de "a resposta do serviço chegou inteira?" (LoTW, eQSL e QRZ). A data da próxima busca só anda quando
 * `whole` diz que sim: pular uma confirmação que não chegou seria perdê-la para sempre. O que chegou bom vale sempre.
 */
import { parseAdif, recordToQso, type AdifRecord } from './adif';
import { confirmationsOf, type Confirmation, type QslService } from './qsl';

export interface ServiceReply {
  /** as confirmações que dá para usar */
  confs: Confirmation[];
  /** registros no arquivo, e quantos deles têm indicativo, data, banda e modo */
  total: number;
  good: number;
  /** quantos o serviço diz que mandou, se ele diz */
  want?: number;
  /** a conexão caiu: o texto acaba no meio */
  cut: boolean;
  /** veio tudo, e tudo legível */
  whole: boolean;
  /** QRZ: de onde pedir a próxima página */
  maxLogId: number;
}

export function readReply(text: string, which: QslService): ServiceReply {
  const file = parseAdif(text, true);
  const good = (r: AdifRecord) => {
    const q = recordToQso(r);
    return !!q?.band && !!q.mode;
  };
  let { records } = file;
  let cut = file.cut;
  let want: number | undefined;
  let maxLogId = 0;
  const bad = records.filter((r) => !good(r)).length;
  if (which === 'lotw') {
    // a contagem vale só no cabeçalho: a mesma marca dentro de um comentário é texto de alguém
    const n = file.header.APP_LOTW_NUMREC;
    if (n !== undefined) want = /^\d+$/.test(n) ? Number(n) : NaN;
    // ele termina todo arquivo com <APP_LoTW_EOF>, diga a contagem ou não: sem ele, a conexão caiu no meio
    cut ||= file.last !== 'APP_LOTW_EOF';
  } else if (which === 'qrz') {
    // o logbook inteiro vem junto: só os confirmados (C) interessam
    const all = records;
    for (const r of all) maxLogId = Math.max(maxLogId, Number(r.APP_QRZLOG_LOGID) || 0);
    records = all
      .filter((r) => (r.APP_QRZLOG_STATUS ?? '').toUpperCase() === 'C')
      .map((r) => {
        const date = r.QSLRDATE || r.APP_QRZLOG_QSLDATE || r.QRZCOM_QSO_DOWNLOAD_DATE;
        return date ? { ...r, QSLRDATE: date } : r;
      });
  }
  // no LoTW e no QRZ os QSOs são seus, e todos têm banda e modo. No eQSL o cartão é do outro operador, que pode ter
  // deixado um campo em branco: esperar por ele prenderia a data para sempre
  const usable = which === 'lotw' ? !bad : which === 'qrz' ? records.every(good) : true;
  return {
    confs: confirmationsOf(records.filter(good), which),
    total: file.records.length,
    good: file.records.length - bad,
    want,
    cut,
    whole: !cut && !file.bad && usable && (want === undefined || want === file.records.length - bad),
    maxLogId,
  };
}
