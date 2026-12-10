/** ClubLog e logbook do QRZ.com: montar o que se envia e ler o que eles respondem. */
import { parseAdif, qsoToRecord } from './adif';
import type { Qso } from './types';
import { t } from './i18n';

/** Já foi para o ClubLog? (o Log4OM e outros gravam CLUBLOG_QSO_UPLOAD_STATUS). */
export const clublogSent = (q: Qso) => (q.extra.CLUBLOG_QSO_UPLOAD_STATUS ?? '').toUpperCase() === 'Y';
/** Já foi para o logbook do QRZ.com? */
export const qrzlogSent = (q: Qso) => (q.extra.QRZCOM_QSO_UPLOAD_STATUS ?? '').toUpperCase() === 'Y';
/** Confirmado no logbook do QRZ.com? */
export const qrzlogConfirmed = (q: Qso) => (q.extra.QRZCOM_QSO_DOWNLOAD_STATUS ?? '').toUpperCase() === 'Y';

const field = (k: string, v: string) => `<${k}:${[...v].length}>${v}`;

/** Um registro ADIF numa linha, sem cabeçalho (o QRZ recebe um QSO por vez). */
export function adifLine(q: Qso, myCall?: string): string {
  const r = qsoToRecord(q);
  if (myCall && !r.STATION_CALLSIGN) r.STATION_CALLSIGN = myCall.toUpperCase();
  // campos de controle de outros serviços não interessam a quem recebe
  const skip = /^(APP_|CLUBLOG_|QRZCOM_|HRDLOG_|HAMLOGEU_)/;
  return (
    Object.entries(r)
      .filter(([k, v]) => v !== '' && v !== undefined && !skip.test(k))
      .map(([k, v]) => field(k, String(v)))
      .join(' ') + ' <EOR>'
  );
}

/** Resposta do QRZ Logbook: "RESULT=OK&LOGID=123&COUNT=1" (o ADIF vem no fim, à parte). */
export function qrzlogReply(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  const at = text.indexOf('ADIF=');
  const head = at >= 0 ? text.slice(0, at) : text;
  for (const part of head.split('&')) {
    const i = part.indexOf('=');
    if (i <= 0) continue;
    const k = part.slice(0, i).trim().toUpperCase();
    let v = part.slice(i + 1);
    try {
      v = decodeURIComponent(v.replace(/\+/g, ' '));
    } catch {
      /* fica como veio */
    }
    out[k] = v.trim();
  }
  if (at >= 0) out.ADIF = qrzlogAdif(text.slice(at + 5));
  return out;
}

/** O ADIF que o QRZ devolve no FETCH vem com &lt; &gt; (e às vezes codificado como URL). */
export function qrzlogAdif(raw: string): string {
  let s = raw;
  if (/%3C/i.test(s) && !s.includes('<') && !/&lt;/i.test(s)) {
    try {
      s = decodeURIComponent(s.replace(/\+/g, ' '));
    } catch {
      /* segue */
    }
  }
  return s.replace(/&lt;/gi, '<').replace(/&gt;/gi, '>').replace(/&amp;/gi, '&');
}

/** O INSERT deu certo, ou o QSO já estava lá (conta como enviado). */
export function qrzlogInsertOk(r: Record<string, string>): 'ok' | 'dup' | 'erro' {
  if (r.RESULT === 'OK' || r.RESULT === 'REPLACE') return 'ok';
  if (/duplicate/i.test(r.REASON ?? '')) return 'dup';
  return 'erro';
}

/** Traduz os motivos mais comuns do QRZ. */
export function qrzlogReason(r: Record<string, string>): string {
  const why = r.REASON ?? r.RESULT ?? t('resposta inesperada');
  if (/invalid api key|not authorized|auth/i.test(why)) return t('chave de API do logbook não aceita (veja em qrz.com → Logbook → Settings)');
  if (/station_callsign|wrong station/i.test(why)) return t('o indicativo da estação no QSO não é o do logbook dessa chave');
  if (/subscription|xml/i.test(why)) return t('o logbook do QRZ pede assinatura para usar a API');
  return why;
}

/** Confirmações do FETCH do QRZ (APP_QRZLOG_STATUS = C), no formato do ADIF. */
export function qrzlogConfirmedAdif(adif: string): { adif: string; total: number; maxLogId: number } {
  const recs = parseAdif(adif).records;
  let maxLogId = 0;
  const keep: string[] = [];
  for (const r of recs) {
    const id = Number(r.APP_QRZLOG_LOGID);
    if (id > maxLogId) maxLogId = id;
    if ((r.APP_QRZLOG_STATUS ?? '').toUpperCase() !== 'C') continue;
    const date = r.APP_QRZLOG_QSLDATE ?? r.QRZCOM_QSO_DOWNLOAD_DATE ?? '';
    const parts = Object.entries(r).map(([k, v]) => field(k, v));
    if (date && !r.QSLRDATE) parts.push(field('QSLRDATE', date));
    keep.push(parts.join(' ') + ' <EOR>');
  }
  return { adif: '<EOH>\n' + keep.join('\n'), total: recs.length, maxLogId };
}

/** Resposta do putlogs.php do ClubLog. */
export function clublogReply(status: number, text: string): { ok: boolean; message: string } {
  const txt = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (status === 200) return { ok: true, message: txt || t('arquivo recebido') };
  if (status === 403) {
    if (/api/i.test(txt)) return { ok: false, message: t('chave de API do ClubLog não aceita') };
    return { ok: false, message: t('e-mail ou senha do ClubLog não aceitos (use a senha de aplicativo do ClubLog)') };
  }
  return { ok: false, message: t('{0} (código {1})', txt || 'erro', status) };
}

// ---------------------------------------------------------------- Wavelog / Cloudlog e HRDlog

/** Já foi para o Wavelog/Cloudlog? (marca própria do ZuluLog, não existe campo ADIF oficial) */
export const weblogSent = (q: Qso) => (q.extra.APP_ZULULOG_WAVELOG ?? '').toUpperCase() === 'Y';
/** Já foi para o HRDlog.net? (campo ADIF 3.1) */
export const hrdlogSent = (q: Qso) => (q.extra.HRDLOG_QSO_UPLOAD_STATUS ?? '').toUpperCase() === 'Y';

/** "log.exemplo.com/index.php/dashboard" → "https://log.exemplo.com/index.php/api/qso" */
export function weblogApiUrl(base: string): string {
  let u = base.trim().replace(/\/+$/, '');
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  u = u.replace(/\/index\.php(\/.*)?$/i, '').replace(/\/+$/, '');
  return u + '/index.php/api/qso';
}

/** Corpo do pedido ao Wavelog/Cloudlog (um QSO). */
export function weblogBody(key: string, stationId: string, adif: string): string {
  return JSON.stringify({ key: key.trim(), station_profile_id: stationId.trim(), type: 'adif', string: adif });
}

/** Resposta do Wavelog/Cloudlog. */
export function weblogReply(status: number, text: string): { res: 'ok' | 'dup' | 'erro'; message: string } {
  let j: { status?: string; reason?: string; messages?: unknown } = {};
  try {
    j = JSON.parse(text);
  } catch {
    /* página de erro em HTML */
  }
  const msgs = Array.isArray(j.messages) ? j.messages.map(String).join(' ') : '';
  const why = (j.reason ?? '') + ' ' + msgs;
  if (/duplicate|dupe|already/i.test(why)) return { res: 'dup', message: t('já estava lá') };
  if (status === 401 || /key|auth/i.test(j.reason ?? '')) return { res: 'erro', message: t('chave de API não aceita (crie uma chave com leitura e escrita)') };
  if ((status === 200 || status === 201) && (j.status === 'created' || j.status === 'success' || j.status === 'ok')) return { res: 'ok', message: '' };
  if (status === 404) return { res: 'erro', message: t('endereço não achado (confira o endereço do Wavelog/Cloudlog)') };
  const txt = why.trim() || text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return { res: 'erro', message: t('{0} (código {1})', txt || 'erro', status) };
}

/** Resposta do NewEntry.aspx do HRDlog (XML curto). */
export function hrdlogReply(text: string): { res: 'ok' | 'dup' | 'erro'; message: string } {
  const err = /<error>([^<]*)<\/error>/i.exec(text)?.[1]?.trim();
  if (err) {
    if (/dup/i.test(err)) return { res: 'dup', message: err };
    return { res: 'erro', message: /code|invalid user|unknown user|callsign/i.test(err) ? t('indicativo ou código de envio do HRDlog não aceitos') : err };
  }
  const ins = /<insert>\s*(\d+)\s*<\/insert>/i.exec(text)?.[1];
  if (ins !== undefined) return Number(ins) > 0 ? { res: 'ok', message: '' } : { res: 'dup', message: t('já estava lá') };
  return { res: 'erro', message: t('resposta inesperada do HRDlog') };
}
