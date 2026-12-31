import { t } from './i18n';
/**
 * Consulta de indicativo na internet: QRZ.com (XML, precisa de login; dados completos
 * só com assinatura XML) ou HamQTH (grátis, precisa de login no hamqth.com).
 */

export type LookupService = 'off' | 'qrz' | 'hamqth';

export interface LookupSettings {
  service: LookupService;
  user: string;
  password: string;
  /** Preenche nome, QTH e grid vazios no QSO sendo digitado. */
  fill: boolean;
}

export interface CallData {
  call: string;
  name?: string;
  qth?: string;
  state?: string;
  country?: string;
  grid?: string;
  lat?: number;
  lon?: number;
  email?: string;
  image?: string;
  qslVia?: string;
  lotw?: boolean;
  eqsl?: boolean;
  /** Linha 1 do endereço (rua). */
  street?: string;
  zip?: string;
  county?: string;
  nick?: string;
  born?: string;
  licClass?: string;
  expires?: string;
  url?: string;
  iota?: string;
  cqz?: number;
  ituz?: number;
  aliases?: string;
  /** Página do indicativo no site da consulta. */
  page?: string;
  /** "QRZ.com" ou "HamQTH" */
  source: string;
}

function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&amp;/g, '&')
    .trim();
}

/** Valor da primeira tag <nome> dentro do trecho (XML simples, sem atributos importantes). */
export function tag(xml: string, name: string): string | undefined {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  if (!m) return undefined;
  const v = decode(m[1]);
  return v || undefined;
}

const num = (v?: string) => (v !== undefined && v !== '' && !isNaN(Number(v)) ? Number(v) : undefined);
const yes = (v?: string) => (v === undefined ? undefined : /^(1|y|yes)$/i.test(v));
const join = (...p: (string | undefined)[]) => p.filter(Boolean).join(' ') || undefined;

/** Resposta da sessão do QRZ: a chave ou o erro. */
export function qrzSession(xml: string): { key?: string; error?: string; subExp?: string } {
  const s = tag(xml, 'Session') ?? '';
  return { key: tag(s, 'Key'), error: tag(s, 'Error'), subExp: tag(s, 'SubExp') };
}

export function qrzCallsign(xml: string): CallData | undefined {
  const c = tag(xml, 'Callsign');
  if (!c) return undefined;
  const call = tag(c, 'call');
  if (!call) return undefined;
  const fname = tag(c, 'fname');
  const name = tag(c, 'name');
  return {
    call: call.toUpperCase(),
    name: join(fname, name),
    qth: tag(c, 'addr2'),
    state: tag(c, 'state'),
    country: tag(c, 'country') ?? tag(c, 'land'),
    grid: tag(c, 'grid'),
    lat: num(tag(c, 'lat')),
    lon: num(tag(c, 'lon')),
    email: tag(c, 'email'),
    image: tag(c, 'image'),
    qslVia: tag(c, 'qslmgr'),
    lotw: yes(tag(c, 'lotw')),
    eqsl: yes(tag(c, 'eqsl')),
    street: tag(c, 'addr1'),
    zip: tag(c, 'zip'),
    county: tag(c, 'county'),
    nick: tag(c, 'nickname'),
    born: tag(c, 'born'),
    licClass: tag(c, 'class'),
    expires: tag(c, 'expdate'),
    url: tag(c, 'url'),
    iota: tag(c, 'iota'),
    cqz: num(tag(c, 'cqzone')),
    ituz: num(tag(c, 'ituzone')),
    aliases: tag(c, 'aliases'),
    page: `https://www.qrz.com/db/${call.toUpperCase()}`,
    source: 'QRZ.com',
  };
}

export function hamqthSession(xml: string): { key?: string; error?: string } {
  const s = tag(xml, 'session') ?? '';
  return { key: tag(s, 'session_id'), error: tag(s, 'error') };
}

export function hamqthCallsign(xml: string): CallData | undefined {
  const c = tag(xml, 'search');
  if (!c) return undefined;
  const call = tag(c, 'callsign');
  if (!call) return undefined;
  return {
    call: call.toUpperCase(),
    name: tag(c, 'adr_name') ?? tag(c, 'nick'),
    qth: tag(c, 'qth') ?? tag(c, 'adr_city'),
    state: tag(c, 'us_state'),
    country: tag(c, 'country'),
    grid: tag(c, 'grid'),
    lat: num(tag(c, 'latitude')),
    lon: num(tag(c, 'longitude')),
    email: tag(c, 'email'),
    image: tag(c, 'picture'),
    qslVia: tag(c, 'qsl_via'),
    lotw: yes(tag(c, 'lotw')),
    eqsl: yes(tag(c, 'eqsl')),
    street: tag(c, 'adr_street1'),
    zip: tag(c, 'adr_zip'),
    county: tag(c, 'us_county'),
    nick: tag(c, 'nick'),
    born: tag(c, 'birth_year'),
    url: tag(c, 'web'),
    iota: tag(c, 'iota'),
    cqz: num(tag(c, 'cq')),
    ituz: num(tag(c, 'itu')),
    page: `https://www.hamqth.com/${call.toUpperCase()}`,
    source: 'HamQTH',
  };
}

type Fetch = (url: string) => Promise<string>;

/** Cliente com sessão e cache. `get` faz o pedido HTTP (no app, pelo plugin http). */
export class CallLookup {
  private key: string | undefined;
  private cache = new Map<string, CallData | null>();
  constructor(
    private cfg: LookupSettings,
    private get: Fetch,
  ) {}

  private async login(): Promise<string> {
    const u = encodeURIComponent(this.cfg.user.trim());
    const p = encodeURIComponent(this.cfg.password);
    if (this.cfg.service === 'qrz') {
      const s = qrzSession(await this.get(`https://xmldata.qrz.com/xml/current/?username=${u};password=${p};agent=Papa Yankee Logger`));
      if (!s.key) throw new Error(s.error ?? t('o QRZ.com não aceitou o login'));
      return s.key;
    }
    const s = hamqthSession(await this.get(`https://www.hamqth.com/xml.php?u=${u}&p=${p}`));
    if (!s.key) throw new Error(s.error ?? t('o HamQTH não aceitou o login'));
    return s.key;
  }

  private async ask(call: string, key: string): Promise<{ data?: CallData; error?: string }> {
    const c = encodeURIComponent(call);
    if (this.cfg.service === 'qrz') {
      const xml = await this.get(`https://xmldata.qrz.com/xml/current/?s=${key};callsign=${c}`);
      return { data: qrzCallsign(xml), error: qrzSession(xml).error };
    }
    const xml = await this.get(`https://www.hamqth.com/xml.php?id=${key}&callsign=${c}&prg=Papa Yankee Logger`);
    return { data: hamqthCallsign(xml), error: hamqthSession(xml).error };
  }

  /** Esquece as fichas guardadas e a sessão; devolve quantas fichas havia. */
  clearCache(): number {
    const n = this.cache.size;
    this.cache.clear();
    this.key = undefined;
    return n;
  }

  /** Testa o login. Devolve um texto para mostrar (ex.: validade da assinatura). */
  async test(): Promise<string> {
    this.key = undefined;
    this.key = await this.login();
    return this.cfg.service === 'qrz' ? t('Login aceito no QRZ.com') : t('Login aceito no HamQTH');
  }

  async lookup(call: string): Promise<CallData | undefined> {
    call = call.trim().toUpperCase();
    if (this.cfg.service === 'off' || !this.cfg.user || call.length < 3) return undefined;
    if (this.cache.has(call)) return this.cache.get(call) ?? undefined;
    let refused = '';
    for (let attempt = 0; attempt < 2; attempt++) {
      this.key ??= await this.login();
      const r = await this.ask(call, this.key);
      if (r.data) {
        this.cache.set(call, r.data);
        return r.data;
      }
      const err = (r.error ?? '').toLowerCase();
      if (err.includes('not found') || err.includes('callsign not found')) {
        this.cache.set(call, null);
        return undefined;
      }
      // sessão vencida: entra de novo e tenta mais uma vez
      if (err.includes('session') || err.includes('timeout') || err.includes('invalid')) {
        this.key = undefined;
        refused = r.error ?? '';
        continue;
      }
      if (r.error) throw new Error(r.error);
      this.cache.set(call, null);
      return undefined;
    }
    // sessão recusada duas vezes é falha da consulta, não "indicativo não encontrado"
    throw new Error(refused);
  }
}

/** Completa nome (só o primeiro), QTH e grid do QSO com a ficha do QRZ/HamQTH, sem apagar o que já veio. */
export function fillQsoFromLookup<T extends { call: string; name?: string; qth?: string; grid?: string }>(q: T, d: CallData | undefined): T {
  if (!d || d.call.toUpperCase() !== q.call.toUpperCase()) return q;
  const first = (d.name || '').trim().split(/\s+/)[0];
  return {
    ...q,
    name: q.name || first || undefined,
    qth: q.qth || d.qth || undefined,
    grid: q.grid || d.grid || undefined,
  };
}
