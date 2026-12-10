/** Confirmações do LoTW e do eQSL: achar o QSO do log que corresponde a cada confirmação. */
import { parseAdif, recordToQso, qsoToRecord } from './adif';
import { modeGroup } from './bands';
import type { Qso } from './types';

export interface QslSettings {
  lotwUser: string;
  lotwPassword: string;
  tqslPath: string;
  location: string;
  /** última data (AAAA-MM-DD) em que baixamos confirmações do LoTW */
  lotwSince: string;
  eqslUser: string;
  eqslPassword: string;
  eqslNick: string;
  eqslSince: string;
  /** token pessoal do Club Log (cl_…), criado em Settings → API */
  clublogToken: string;
  /** indicativo do log no ClubLog (vazio = o da estação) */
  clublogCall: string;
  /** o Club Log recusou o token ou o indicativo: não manda mais até trocar (texto do erro) */
  clublogStop: string;
  /** limite de pedidos: não manda nada antes deste instante (ms) */
  clublogWait: number;
  /** chave de API do logbook do QRZ.com (não é a senha) */
  qrzlogKey: string;
  qrzlogSince: string;
  /** Wavelog/Cloudlog no servidor do próprio radioamador */
  wavelogUrl: string;
  wavelogKey: string;
  wavelogStation: string;
  /** HRDlog.net: indicativo e código de envio (upload code) */
  hrdlogCall: string;
  hrdlogCode: string;
}

export const emptyQsl: QslSettings = {
  lotwUser: '',
  lotwPassword: '',
  tqslPath: '',
  location: '',
  lotwSince: '',
  eqslUser: '',
  eqslPassword: '',
  eqslNick: '',
  eqslSince: '',
  clublogToken: '',
  clublogCall: '',
  clublogStop: '',
  clublogWait: 0,
  qrzlogKey: '',
  qrzlogSince: '',
  wavelogUrl: '',
  wavelogKey: '',
  wavelogStation: '1',
  hrdlogCall: '',
  hrdlogCode: '',
};

export type QslService = 'lotw' | 'eqsl' | 'qrz';

export interface Confirmation {
  call: string;
  start: string;
  band: string;
  mode: string;
  /** data da confirmação AAAAMMDD */
  date?: string;
  /** campos que a confirmação traz e o QSO pode não ter */
  fields: Record<string, string>;
}

/** Lê o ADIF de confirmações (LoTW lotwreport.adi ou eQSL inbox). */
export function parseConfirmations(adif: string, which: QslService): Confirmation[] {
  const out: Confirmation[] = [];
  for (const r of parseAdif(adif).records) {
    if (which === 'lotw' && r.QSL_RCVD && r.QSL_RCVD.toUpperCase() !== 'Y') continue;
    const q = recordToQso(r);
    if (!q) continue;
    const fields: Record<string, string> = {};
    for (const k of ['STATE', 'CNTY', 'IOTA', 'GRIDSQUARE', 'CQZ', 'ITUZ', 'DXCC']) if (r[k]) fields[k] = r[k];
    out.push({
      call: q.call,
      start: q.start,
      band: q.band,
      mode: q.mode,
      date: which === 'lotw' ? r.QSLRDATE : r.QSLRDATE ?? r.RCVD_DATE,
      fields,
    });
  }
  return out;
}

const base = (c: string) => {
  const parts = c.toUpperCase().split('/');
  return parts.reduce((a, b) => (b.length > a.length ? b : a), '');
};

/**
 * Acha no log o QSO da confirmação: mesmo indicativo (sem /P etc.), mesma banda,
 * mesmo grupo de modo e horário com diferença de até 30 minutos.
 */
export function matchConfirmation(log: Qso[], c: Confirmation, byCall?: Map<string, Qso[]>): Qso | undefined {
  const list = byCall?.get(base(c.call)) ?? log.filter((q) => base(q.call) === base(c.call));
  const t = Date.parse(c.start);
  let best: Qso | undefined;
  let bestDiff = 30 * 60_000 + 1;
  for (const q of list) {
    if (q.band !== c.band || modeGroup(q.mode) !== modeGroup(c.mode)) continue;
    const d = Math.abs(Date.parse(q.start) - t);
    if (d < bestDiff) {
      bestDiff = d;
      best = q;
    }
  }
  return best;
}

export function indexByCall(log: Qso[]): Map<string, Qso[]> {
  const m = new Map<string, Qso[]>();
  for (const q of log) {
    const k = base(q.call);
    const l = m.get(k);
    if (l) l.push(q);
    else m.set(k, [q]);
  }
  return m;
}

/** Aplica as confirmações; devolve só os QSOs que mudaram (cópias novas). */
/** O QSO já estava confirmado por este serviço? */
export function confirmedBy(q: Qso, which: QslService): boolean {
  if (which === 'lotw') return q.lotwRcvd === 'Y';
  if (which === 'eqsl') return q.eqslRcvd === 'Y';
  return q.extra?.QRZCOM_QSO_DOWNLOAD_STATUS === 'Y';
}

export function applyConfirmations(
  log: Qso[],
  confs: Confirmation[],
  which: QslService,
): { changed: Qso[]; unmatched: number; fresh: Qso[]; missing: Confirmation[] } {
  const idx = indexByCall(log);
  const changed = new Map<Qso, Qso>();
  const missing: Confirmation[] = [];
  for (const c of confs) {
    const orig = matchConfirmation(log, c, idx);
    if (!orig) {
      missing.push(c);
      continue;
    }
    const cur = changed.get(orig) ?? { ...orig, extra: { ...orig.extra } };
    if (which === 'lotw') {
      cur.lotwRcvd = 'Y';
      cur.lotwSent = 'Y';
      if (c.date) cur.extra.LOTW_QSLRDATE = c.date;
    } else if (which === 'qrz') {
      cur.extra.QRZCOM_QSO_UPLOAD_STATUS = 'Y';
      cur.extra.QRZCOM_QSO_DOWNLOAD_STATUS = 'Y';
      if (c.date) cur.extra.QRZCOM_QSO_DOWNLOAD_DATE = c.date;
    } else {
      cur.eqslRcvd = 'Y';
      cur.eqslSent = 'Y';
      if (c.date) cur.extra.EQSL_QSLRDATE = c.date;
    }
    if (c.fields.STATE && !cur.extra.STATE) cur.extra.STATE = c.fields.STATE;
    if (c.fields.CNTY && !cur.extra.CNTY) cur.extra.CNTY = c.fields.CNTY;
    if (c.fields.IOTA && !cur.extra.IOTA) cur.extra.IOTA = c.fields.IOTA;
    if (c.fields.GRIDSQUARE && !cur.grid) cur.grid = c.fields.GRIDSQUARE;
    const same =
      orig.lotwRcvd === cur.lotwRcvd &&
      orig.eqslRcvd === cur.eqslRcvd &&
      orig.grid === cur.grid &&
      JSON.stringify(orig.extra) === JSON.stringify(cur.extra) &&
      orig.lotwSent === cur.lotwSent &&
      orig.eqslSent === cur.eqslSent;
    if (!same) changed.set(orig, cur);
  }
  const all = [...changed.entries()];
  // confirmados agora: não estavam confirmados por este serviço antes
  const fresh = all.filter(([o]) => !confirmedBy(o, which)).map(([, n]) => n);
  return { changed: all.map(([, n]) => n), unmatched: missing.length, fresh, missing };
}

/** ADIF enxuto para o eQSL (só o que ele usa). */
export function eqslAdif(qsos: Qso[], nick: string): string {
  const f = (k: string, v: string) => `<${k}:${[...v].length}>${v}`;
  const keep = ['CALL', 'QSO_DATE', 'TIME_ON', 'BAND', 'MODE', 'SUBMODE', 'RST_SENT', 'FREQ', 'PROP_MODE', 'SAT_NAME', 'COMMENT'];
  const lines = [f('PROGRAMID', 'ZuluLog'), '<EOH>'];
  for (const q of qsos) {
    const r = qsoToRecord(q);
    const parts = keep.filter((k) => r[k]).map((k) => f(k === 'COMMENT' ? 'QSLMSG' : k, r[k]));
    if (nick) parts.push(f('APP_EQSL_QTH_NICKNAME', nick));
    lines.push(parts.join(' ') + ' <EOR>');
  }
  return lines.join('\n');
}

/** Lê a resposta do eQSL: quantos entraram e se houve erro. */
export function eqslResult(html: string): { added: number; dups: number; error?: string } {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  const m = /Result:\s*(\d+)\s+out of\s+(\d+)\s+records added/i.exec(text);
  const dups = (text.match(/Duplicate/gi) ?? []).length;
  if (m) return { added: Number(m[1]), dups };
  const err = /Error:\s*([^.]+)/i.exec(text);
  return { added: 0, dups, error: err ? err[1].trim() : text.slice(0, 160) };
}

/** Link do arquivo .adi na página de download do eQSL. */
export function eqslDownloadLink(html: string): string | undefined {
  const m = /downloadedfiles[\\/]+([^"'\s>]+\.adi)/i.exec(html);
  return m ? `https://www.eqsl.cc/downloadedfiles/${m[1]}` : undefined;
}
