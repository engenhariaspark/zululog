/** ClubLog e logbook do QRZ.com: montar o que se envia e ler o que eles respondem. */
import { qsoToRecord } from './adif';
import type { Qso } from './types';
import { t } from './i18n';

/** Resposta de um serviço. `fatal`: conta, chave ou endereço errado — não adianta mandar os outros QSOs. */
export interface SendReply {
  res: 'ok' | 'dup' | 'erro';
  message: string;
  fatal?: boolean;
}

const yes = (s: string | undefined) => (s ?? '').toUpperCase() === 'Y';
const ignore = (s: string | undefined) => (s ?? '').toUpperCase() === 'I'; // ADIF: "não mandar"
/**
 * Falta mandar ao LoTW/eQSL? A fila e o painel usam a mesma regra. No LoTW, confirmado prova que o QSO já
 * está lá. No eQSL não: receber o cartão do outro não quer dizer que o nosso foi.
 */
export const lotwPending = (q: Qso) => !yes(q.lotwSent) && !ignore(q.lotwSent) && !yes(q.lotwRcvd);
export const eqslPending = (q: Qso) => !yes(q.eqslSent) && !ignore(q.eqslSent);

/** Já foi para o ClubLog? (o Log4OM e outros gravam CLUBLOG_QSO_UPLOAD_STATUS). */
export const clublogSent = (q: Qso) => (q.extra.CLUBLOG_QSO_UPLOAD_STATUS ?? '').toUpperCase() === 'Y';
/** Já foi para o logbook do QRZ.com? */
export const qrzlogSent = (q: Qso) => (q.extra.QRZCOM_QSO_UPLOAD_STATUS ?? '').toUpperCase() === 'Y';
/** Falta mandar? "Não enviar" (escolhido no Gerenciador) fica fora da fila. */
export const clublogPending = (q: Qso) => !clublogSent(q) && !ignore(q.extra.CLUBLOG_QSO_UPLOAD_STATUS);
export const qrzlogPending = (q: Qso) => !qrzlogSent(q) && !ignore(q.extra.QRZCOM_QSO_UPLOAD_STATUS);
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

/** A resposta diz que o QSO já estava lá? "Not a duplicate" e "no duplicate found" dizem o contrário. */
function saysDuplicate(text: string, re: RegExp): boolean {
  // "Duplicate check failed", "could not check for duplicates": a checagem falhou, não diz que o QSO estava lá
  if (/\bdup\w*[\s-]+(?:check|test|verif|detect|lookup|search)\w*|\b(?:check|test|verif|detect|look|search)\w*\s+(?:for\s+)?(?:a\s+|any\s+)?dup\w*/i.test(text)) return false;
  const s = text.replace(/\b(?:not|no|non|never|isn't|wasn't|without)[\s-]+(?:(?:a|an|any|the|is|be|been|considered|as)\s+)*(?:dup\w*|already\s+\w+)/gi, ' ');
  return re.test(s);
}

/** O INSERT deu certo, ou o QSO já estava lá (conta como enviado). */
export function qrzlogInsertOk(r: Record<string, string>): 'ok' | 'dup' | 'erro' {
  if (r.RESULT === 'OK' || r.RESULT === 'REPLACE') return 'ok';
  if (saysDuplicate(r.REASON ?? '', /duplicate/i)) return 'dup';
  return 'erro';
}

/** O motivo do QRZ é da conta (chave, assinatura), não deste QSO? */
export const qrzlogFatal = (r: Record<string, string>): boolean => /invalid api key|not authorized|auth|subscription|xml/i.test(r.REASON ?? r.RESULT ?? '');

/** Traduz os motivos mais comuns do QRZ. */
export function qrzlogReason(r: Record<string, string>): string {
  const why = r.REASON ?? r.RESULT ?? t('resposta inesperada');
  if (/invalid api key|not authorized|auth/i.test(why)) return t('chave de API do logbook não aceita (veja em qrz.com → Logbook → Settings)');
  if (/station_callsign|wrong station/i.test(why)) return t('o indicativo da estação no QSO não é o do logbook dessa chave');
  if (/subscription|xml/i.test(why)) return t('o logbook do QRZ pede assinatura para usar a API');
  return why;
}

/** O QRZ diz que não há nada novo (FAIL com COUNT=0)? Chave recusada, assinatura ou outro erro também podem vir com COUNT=0. */
export function qrzlogNothing(r: Record<string, string>): boolean {
  const why = (r.REASON ?? '').trim();
  if (why && (qrzlogFatal(r) || /error|denied|limit|expired|fail|timeout|unavailable|suspend/i.test(why))) return false;
  // só frases que dizem "não há registros": "No permission…" também começa com "no"
  const none = /\bno\s+(?:log\s+)?(?:entries|records|qsos?|results|matches|matching\s+(?:records|entries|qsos?))\b|\b(?:records|entries|qsos?)\s+not\s+found\b|\bnothing\s+(?:new|found)\b/i;
  return /no log entries/i.test(why) || (r.COUNT === '0' && (!why || none.test(why)));
}

// ---------------------------------------------------------------- Club Log (REST API v1, nov/2026)

/** Endereço da API do Club Log. O putlogs.php/realtime.php antigos não aceitam programas novos. */
export const CLUBLOG_API = 'https://clublog.org/api/v1';

/** Número do QSO no Club Log, guardado quando ele responde (serve para apagar ou corrigir depois). */
export const clublogQsoId = (q: Qso) => q.extra.APP_CLUBLOG_QSOID ?? '';

/** O token pessoal do Club Log começa com cl_ (Settings → API → Create token). */
export const clublogTokenOk = (token: string) => /^cl_\S+$/.test(token.trim());

/** O Club Log exige programa, versão e o indicativo do dono do token: "PapaYankeeLogger/0.24.0 (PR8EP)". */
export const clublogUserAgent = (version: string, call: string) => `PapaYankeeLogger/${version} (${call.trim().toUpperCase()})`;

/** Caminho do log no endereço: o indicativo vai como está, com a barra (VP8/G7VJR), sem %2F. */
export const clublogLogPath = (call: string) => `/logs/${call.trim().toUpperCase()}`;

/** Texto da resposta de erro do Club Log: {"error":{"code":"…","message":"…","details":…}}. */
function clublogMessage(text: string): { code: string; message: string; retry: number } {
  try {
    const e = (JSON.parse(text) as { error?: { code?: string; message?: string; details?: { retry_after?: number } | null } }).error;
    if (e) return { code: e.code ?? '', message: e.message ?? '', retry: Number(e.details?.retry_after) || 0 };
  } catch {
    /* não é JSON */
  }
  return { code: '', message: text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200), retry: 0 };
}

/**
 * O que fazer quando o Club Log recusa um pedido. Ele bane quem insiste, então:
 * - `token`: parar até o usuário trocar o token ou o indicativo (401, 403, 404);
 * - `wait`: não mandar nada até `until` (429 com Retry-After, 444, 5xx, sem resposta);
 * - `run`: parar só este envio (422 e outros).
 */
export interface ClublogFail {
  stop: 'token' | 'wait' | 'run';
  /** quando pode tentar de novo (ms desde 1970), só em `wait` */
  until: number;
  message: string;
}

/** `drops` = quantas vezes seguidas, antes desta, o pedido ficou sem resposta. */
export function clublogFail(status: number, text: string, retryAfter: string | null, now = Date.now(), drops = 0): ClublogFail {
  const m = clublogMessage(text);
  const said = (fallback: string) => (m.message ? `${m.message} (${status})` : `${fallback} (${status})`);
  if (status === 401) return { stop: 'token', until: 0, message: t('token do Club Log não aceito: crie outro em Settings → API e cole aqui') + ` (${status})` };
  if (status === 403) return { stop: 'token', until: 0, message: said(t('o Club Log recusou: confira se o indicativo do log é desta conta')) };
  if (status === 404) return { stop: 'token', until: 0, message: said(t('o Club Log não conhece este indicativo')) };
  if (status === 429) {
    const sec = Number(retryAfter) || m.retry || 60;
    return { stop: 'wait', until: now + sec * 1000, message: t('limite de pedidos do Club Log; o Papa Yankee Logger espera {0} min', Math.ceil(sec / 60)) };
  }
  if (status === 0) {
    // quase sempre é a internet que caiu; pode ser o Club Log fechando a conexão de quem insiste:
    // por isso a espera dobra a cada vez (15 min, 30 min, 1 h… até 4 h)
    const min = Math.min(240, 15 * 2 ** Math.min(drops, 8));
    return { stop: 'wait', until: now + min * 60_000, message: t('sem resposta do Club Log (confira a internet); o Papa Yankee Logger tenta de novo em {0} min', min) };
  }
  if (status === 444) {
    const midnight = new Date(now);
    midnight.setUTCHours(24, 0, 0, 0);
    return { stop: 'wait', until: midnight.getTime(), message: t('o Club Log fechou a conexão por excesso de pedidos; o Papa Yankee Logger só tenta de novo depois de 00:00 UTC') };
  }
  if (status >= 500) return { stop: 'wait', until: now + 15 * 60_000, message: said(t('erro no servidor do Club Log; o Papa Yankee Logger tenta de novo em 15 min')) };
  return { stop: 'run', until: 0, message: said(t('o Club Log recusou o pedido')) };
}

/** Resultado de um QSO em POST /qso/batch. */
export interface ClublogItem {
  ok: boolean;
  /** token de teste: conferiu e não gravou */
  test: boolean;
  qsoid: string;
  message: string;
}

/** Lê a resposta de POST /qso/batch: {"results":[{status, qsoid, message, test_mode}, …]} na ordem enviada. */
export function clublogBatchItems(text: string): ClublogItem[] {
  let results: unknown[] = [];
  try {
    const j = JSON.parse(text) as { results?: unknown[] };
    results = Array.isArray(j.results) ? j.results : [];
  } catch {
    return [];
  }
  return results.map((r) => {
    const o = (r ?? {}) as { status?: string; qsoid?: number | string | null; message?: string; warning?: string; test_mode?: boolean };
    const status = String(o.status ?? '').toLowerCase();
    const message = String(o.message ?? o.warning ?? '');
    // "dropped" na mensagem: o Club Log não guardou o QSO
    const ok = ['created', 'duplicate', 'updated'].includes(status) && !/dropped/i.test(message);
    return { ok, test: !!o.test_mode, qsoid: o.qsoid == null ? '' : String(o.qsoid), message: message || status };
  });
}

/** Situação de um arquivo enviado (GET /logs/{call}/uploads/{id}). */
export interface ClublogUpload {
  id: string;
  status: string;
  finished: boolean;
  accepted: number;
  duplicates: number;
  faults: number;
}

export function clublogUpload(text: string): ClublogUpload {
  let o: Record<string, unknown> = {};
  try {
    o = JSON.parse(text) as Record<string, unknown>;
  } catch {
    /* fica vazio */
  }
  const status = String(o.status ?? '').toLowerCase();
  const n = (k: string) => Number(o[k]) || 0;
  return { id: o.upload_id == null ? '' : String(o.upload_id), status, finished: status === 'finished', accepted: n('accepted'), duplicates: n('duplicates'), faults: n('faults') };
}

/**
 * O que marcar depois que o Club Log processa um arquivo de `sent` QSOs. Ele só diz quantos recusou:
 * - `all`: entraram todos (ou já estavam lá);
 * - `none`: recusou todos, continuam pendentes;
 * - `check`: recusou alguns (ou a conta não fecha): conferir QSO a QSO pelos lotes.
 */
export function clublogFileOutcome(st: ClublogUpload, sent: number): 'all' | 'none' | 'check' {
  const inside = st.accepted + st.duplicates;
  // conta que não fecha (mais aceitos do que enviados) não é prova de entrega: conferir (0.34.3)
  if (!st.faults && inside === sent) return 'all';
  if (!inside && st.faults >= sent) return 'none';
  return 'check';
}

// ---------------------------------------------------------------- Wavelog / Cloudlog e HRDlog

/**
 * Destino do envio ao Wavelog/Cloudlog: servidor + perfil de estação, num código curto (a marca vai no QSO
 * e no ADIF exportado, e o endereço do servidor não é assunto de quem recebe o arquivo).
 */
export function weblogTarget(url: string, stationId: string): string {
  const u = weblogApiUrl(url);
  if (!u) return '';
  // só o servidor não distingue maiúsculas; o caminho (/Radio e /radio) sim
  return hash(u.replace(/^https?:\/\/[^/]+/i, (s) => s.toLowerCase()), stationId);
}
/** A marca até a 0.31.20, com o endereço todo em minúsculas. */
export function weblogOldTarget(url: string, stationId: string): string {
  const u = weblogApiUrl(url);
  return u ? hash(u.toLowerCase(), stationId) : '';
}
function hash(u: string, stationId: string): string {
  let h = 5381;
  for (const c of `${u}|${stationId.trim() || '1'}`) h = (Math.imul(h, 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36).toUpperCase();
}

const weblogMarks = (q: Qso) => (q.extra.APP_ZULULOG_WAVELOG ?? '').toUpperCase().split(',').filter(Boolean);

/**
 * Já foi para este Wavelog/Cloudlog? (marca própria do Papa Yankee Logger, não existe campo ADIF oficial)
 * Até a 0.31.5 a marca era só "Y", sem dizer para onde: vale para `first`, o destino daquele tempo.
 */
export const weblogSent = (q: Qso, target: string, first = '') => {
  const m = weblogMarks(q);
  return m.includes(target) || (m.includes('Y') && (!first || first === target));
};
export const weblogMark = (q: Qso, target: string): string => [...new Set([...weblogMarks(q), target])].join(',');
/** Já foi para o Ham365 (antigo HRDlog.net)? (campo ADIF 3.1 HRDLOG_*) */
export const hrdlogSent = (q: Qso) => (q.extra.HRDLOG_QSO_UPLOAD_STATUS ?? '').toUpperCase() === 'Y';

/** "log.exemplo.com/index.php/dashboard" → "https://log.exemplo.com/index.php/api/qso" */
export function weblogApiUrl(base: string): string {
  let u = base.trim().replace(/\/+$/, '');
  if (!u) return '';
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  u = u.replace(/\/index\.php(\/.*)?$/i, '').replace(/\/+$/, '');
  return u + '/index.php/api/qso';
}

/** Endereço http:// fora do computador e da rede de casa: a chave de API iria aberta pela internet (0.48.7). */
export function weblogOpen(base: string): boolean {
  const m = /^\s*http:\/\/(?:[^/?#]*@)?(\[[^\]]*\]|[^/:?#\s]+)/i.exec(base);
  if (!m) return false;
  const h = m[1].toLowerCase();
  // nome sem ponto (http://servidor) é da rede local
  if (/^\[(::1|f[cd][0-9a-f]{2}:.*|fe80:.*)\]$/.test(h) || (!h.includes('.') && !h.startsWith('['))) return false;
  if (/\.(local|lan|home|internal|localhost|home\.arpa)$/.test(h)) return false;
  return !/^(127|10)(\.\d+){3}$|^192\.168(\.\d+){2}$|^169\.254(\.\d+){2}$|^172\.(1[6-9]|2\d|3[01])(\.\d+){2}$/.test(h);
}

/** Corpo do pedido ao Wavelog/Cloudlog (um QSO). */
export function weblogBody(key: string, stationId: string, adif: string): string {
  return JSON.stringify({ key: key.trim(), station_profile_id: stationId.trim(), type: 'adif', string: adif });
}

const DUPLICATE = /\b(duplicated?|dupe)\b(?! (request|submission|key|id)\b)|\balready (exists?|logged|uploaded|imported|present|in (the |your )?(log|logbook|database))\b/i;

/** Resposta do Wavelog/Cloudlog. */
export function weblogReply(status: number, text: string): SendReply {
  const j = { status: '', reason: '', messages: undefined as unknown };
  try {
    // null, lista, número: é JSON, mas não é a resposta dele
    const o = JSON.parse(text) as Record<string, unknown> | null;
    const str = (v: unknown) => (typeof v === 'string' ? v : '');
    if (o && typeof o === 'object') Object.assign(j, { status: str(o.status), reason: str(o.reason), messages: o.messages });
  } catch {
    /* página de erro em HTML */
  }
  const msgs = Array.isArray(j.messages) ? j.messages.map(String).join(' ') : '';
  const why = j.reason + ' ' + msgs;
  // servidor com defeito não prova nada, diga o texto o que disser
  if (status >= 500) return { res: 'erro', message: t('{0} (código {1})', why.trim().slice(0, 120) || 'erro', status) };
  // estes códigos já dizem o que houve: "already" no texto deles não é do QSO
  if (status === 404 || status === 410) return { res: 'erro', fatal: true, message: t('endereço não achado (confira o endereço do Wavelog/Cloudlog)') };
  if (status === 429) return { res: 'erro', fatal: true, message: t('o servidor pediu para esperar (envios demais); tente mais tarde') };
  // recusa de acesso primeiro: "already" no texto dela não quer dizer que o QSO está lá
  if (status === 401 || status === 403 || /key|auth/i.test(j.reason)) return { res: 'erro', fatal: true, message: t('chave de API não aceita (crie uma chave com leitura e escrita)') };
  // só vale a frase que fala do QSO, e num código que responde sobre ele ("already processing" não prova que entrou)
  if ([200, 201, 400, 409, 422].includes(status) && saysDuplicate(why, DUPLICATE)) return { res: 'dup', message: t('já estava lá') };
  if ((status === 200 || status === 201) && (j.status === 'created' || j.status === 'success' || j.status === 'ok')) return { res: 'ok', message: '' };
  const txt = why.trim() || text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return { res: 'erro', message: t('{0} (código {1})', txt || 'erro', status) };
}

/** Resposta do NewEntry.aspx do Ham365/HRDlog (XML curto). */
export function hrdlogReply(text: string): SendReply {
  const err = /<error>([^<]*)<\/error>/i.exec(text)?.[1]?.trim();
  if (err) {
    if (saysDuplicate(err, /dup/i)) return { res: 'dup', message: err };
    const fatal = /code|invalid user|unknown user|callsign/i.test(err);
    return { res: 'erro', fatal, message: fatal ? t('indicativo ou código de envio do Ham365 não aceitos') : err };
  }
  const ins = /<insert>\s*(\d+)\s*<\/insert>/i.exec(text)?.[1];
  if (ins !== undefined) return Number(ins) > 0 ? { res: 'ok', message: '' } : { res: 'dup', message: t('já estava lá') };
  return { res: 'erro', message: t('resposta inesperada do Ham365') };
}
