/**
 * País (entidade DXCC) pelo indicativo, usando a base cty de AD1C
 * (country-files.com). Aceita o cty.dat e o cty.csv; só o cty.csv traz
 * o número DXCC do ADIF.
 *
 * Na base, longitude e fuso vêm com oeste positivo; aqui viram leste positivo.
 */
import type { CallInfo, Entity } from './types';

interface Alias {
  entity: Entity;
  cqz?: number;
  ituz?: number;
  lat?: number;
  lon?: number;
  cont?: string;
  tz?: number;
}

/** Sufixos que não mudam o país. */
const IGNORE_SUFFIX = new Set(['P', 'M', 'QRP', 'QRPP', 'A', 'R', 'B', 'LH', 'J', 'JOTA', 'POTA', 'SOTA', 'IOTA', 'WWFF', 'LGT']);
/** Argentina: a letra depois da barra é a província (LU1ABC/D), não um país; /Z é a Antártida. */
const LU_CALL = /^(L[2-9O-W]|A[YZ])\d/;
/** Alasca, Havaí, Porto Rico…: com /número estão no continente dos EUA. */
const US_ISLES = /^[AKNW][HLP]\d/;
/** Só KG4 com duas letras (KG4AA) é Guantánamo; com uma ou três é dos EUA. A base deixa essa regra para o programa. */
const KG4_US = /^KG4(?:[A-Z]|[A-Z]{3,})$/;
/** Marítimo e aeronáutico móvel: não contam país. */
const NO_ENTITY_SUFFIX = new Set(['MM', 'AM']);

export class CtyDb {
  readonly entities: Entity[] = [];
  private prefixes = new Map<string, Alias>();
  private exact = new Map<string, Alias>();
  private maxPrefix = 0;
  /** Versão da base, quando o arquivo traz (entidade VERSION). */
  version?: string;

  get size(): number {
    return this.entities.length;
  }

  /** Zonas, continentes e coordenadas possíveis, e nenhum país repetido: contar as entidades não basta para trocar a base boa (0.48.1). */
  get sane(): boolean {
    const zone = (n: number | undefined, max: number) => n === undefined || (Number.isInteger(n) && n >= 1 && n <= max);
    const cont = (c: string | undefined) => c === undefined || /^(AF|AN|AS|EU|NA|OC|SA)$/.test(c);
    const ok = (e: Entity) =>
      !!e.name && zone(e.cqz, 40) && zone(e.ituz, 90) && cont(e.cont) && Math.abs(e.lat) <= 90 && Math.abs(e.lon) <= 180 && Math.abs(e.tz) <= 15;
    if (new Set(this.entities.map((e) => e.prefix)).size !== this.entities.length) return false;
    // o número é o do ADIF; só as entidades do WAE (IT9, GM/s…) repetem o do país delas (0.48.3)
    const nums = this.entities.filter((e) => !e.waeOnly && e.dxcc !== undefined).map((e) => e.dxcc!);
    if (new Set(nums).size !== nums.length || this.entities.some((e) => !zone(e.dxcc, 999))) return false;
    const upTo = (n: number | undefined, max: number) => n === undefined || Math.abs(n) <= max;
    const alias = (a: Alias) => zone(a.cqz, 40) && zone(a.ituz, 90) && cont(a.cont) && upTo(a.lat, 90) && upTo(a.lon, 180) && upTo(a.tz, 15);
    return this.entities.every(ok) && [...this.exact.values(), ...this.prefixes.values()].every(alias);
  }

  static parse(text: string): CtyDb {
    const db = new CtyDb();
    const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
    if (/^[^:]+,[^,]+,\d+,[A-Z]{2},/.test(firstLine)) db.loadCsv(text);
    else db.loadDat(text);
    return db;
  }

  /** Completa o número DXCC de quem não tem, pelo prefixo principal da outra base. */
  numbersFrom(ref: CtyDb): this {
    const by = new Map(ref.entities.map((e) => [e.prefix, e.dxcc]));
    for (const e of this.entities) e.dxcc ??= by.get(e.prefix);
    return this;
  }

  private addAliases(entity: Entity, list: string[]) {
    for (const raw of list) {
      const tok = raw.trim();
      if (!tok) continue;
      const m = /^(=?)([A-Z0-9/]+)(.*)$/.exec(tok.toUpperCase());
      if (!m) continue;
      const rest = m[3];
      const a: Alias = { entity };
      const cq = /\((\d+)\)/.exec(rest);
      const itu = /\[(\d+)\]/.exec(rest);
      const ll = /<(-?[\d.]+)\/(-?[\d.]+)>/.exec(rest);
      const ct = /\{([A-Z]{2})\}/.exec(rest);
      const tz = /~(-?[\d.]+)~/.exec(rest);
      if (cq) a.cqz = Number(cq[1]);
      if (itu) a.ituz = Number(itu[1]);
      if (ll) {
        a.lat = Number(ll[1]);
        a.lon = -Number(ll[2]);
      }
      if (ct) a.cont = ct[1];
      if (tz) a.tz = -Number(tz[1]);
      if (m[1] === '=') this.exact.set(m[2], a);
      else {
        // o primeiro que aparece vale (igual aos outros logs)
        if (!this.prefixes.has(m[2])) this.prefixes.set(m[2], a);
        this.maxPrefix = Math.max(this.maxPrefix, m[2].length);
      }
    }
  }

  private pushEntity(e: Entity) {
    if (e.prefix.startsWith('*')) {
      e.prefix = e.prefix.slice(1);
      e.waeOnly = true;
    }
    if (e.name.toUpperCase() === 'VERSION' || e.prefix === 'VERSION') {
      this.version = e.prefix;
      return undefined;
    }
    this.entities.push(e);
    return e;
  }

  private loadDat(text: string) {
    // cada entidade: linha de cabeçalho com 8 campos ":" e lista de aliases até ";"
    const re = /([^:\r\n][^:]*):\s*(\d+):\s*(\d+):\s*([A-Z]{2}):\s*(-?[\d.]+):\s*(-?[\d.]+):\s*(-?[\d.]+):\s*(\*?[A-Za-z0-9/]+):\s*([^;]*);/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      const e = this.pushEntity({
        name: m[1].trim(),
        cqz: Number(m[2]),
        ituz: Number(m[3]),
        cont: m[4],
        lat: Number(m[5]),
        lon: -Number(m[6]),
        tz: -Number(m[7]),
        prefix: m[8],
      });
      if (e) this.addAliases(e, m[9].replace(/\s+/g, '').split(','));
    }
  }

  private loadCsv(text: string) {
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const c = line.split(',');
      if (c.length < 10) continue;
      const e = this.pushEntity({
        prefix: c[0],
        name: c[1],
        dxcc: Number(c[2]) || undefined,
        cont: c[3],
        cqz: Number(c[4]),
        ituz: Number(c[5]),
        lat: Number(c[6]),
        lon: -Number(c[7]),
        tz: -Number(c[8]),
      });
      if (e) this.addAliases(e, c.slice(9).join(',').replace(/;\s*$/, '').split(/\s+/));
    }
  }

  private longest(s: string): Alias | undefined {
    for (let i = Math.min(s.length, this.maxPrefix); i > 0; i--) {
      const a = this.prefixes.get(s.slice(0, i));
      if (a) return a;
    }
    return undefined;
  }

  private byPrefix(s: string): Alias | undefined {
    return this.longest(KG4_US.test(s) ? 'K4' : s);
  }

  /** Parte do indicativo que define o país (ex.: PY8/PR8EP → PY8; W1ABC/4 → W4ABC). */
  static basePart(call: string): string | undefined {
    const parts = call.split('/').filter(Boolean);
    if (parts.length <= 1) return parts[0];
    if (parts.slice(1).some((p) => NO_ENTITY_SUFFIX.has(p))) return undefined;
    // sufixo só depois da barra: antes dela, "G" ou "K" é prefixo de país
    let rest = parts.filter((p, i) => i === 0 || !IGNORE_SUFFIX.has(p));
    if (rest.length === 0) return parts[0];
    const digit = rest.find((p) => /^\d$/.test(p));
    if (digit) {
      const main = rest.find((p) => p !== digit) ?? parts[0];
      // o número da área é o último antes das letras finais: 9A1AA/3 é 9A3AA (Croácia), não 3A1AA (Mônaco)
      const at = /\d(?=\D*$)/.exec(main)?.index;
      if (at === undefined || main[at] === digit) return main;
      // KG6AA/4 opera nos EUA: montado como KG4AA, seria Guantánamo
      if (US_ISLES.test(main) || (digit === '4' && /^KG\d/.test(main))) return 'W' + digit + main.slice(at + 1);
      return main.slice(0, at) + digit + main.slice(at + 1);
    }
    if (rest.length === 1) return rest[0];
    if (LU_CALL.test(rest[0]) && /^[A-Z]$/.test(rest[1])) return rest[1] === 'Z' ? undefined : rest[0];
    rest = rest.slice(0, 2);
    // a parte mais curta é o prefixo; empate: a primeira
    return rest[1].length < rest[0].length ? rest[1] : rest[0];
  }

  lookup(callIn: string): CallInfo | undefined {
    const call = callIn.trim().toUpperCase();
    if (!call || !this.entities.length) return undefined;
    let a = this.exact.get(call);
    if (!a) {
      const base = CtyDb.basePart(call);
      if (!base) return undefined;
      a = this.exact.get(base) ?? this.byPrefix(base);
      // sufixo que não é país nenhum (/5 fora das áreas, /TEST…): vale o indicativo
      if (!a) {
        const main = call.split('/').reduce((x, y) => (y.length > x.length ? y : x), '');
        if (main !== base) a = this.exact.get(main) ?? this.byPrefix(main);
      }
    }
    if (!a) return undefined;
    const e = a.entity;
    return {
      ...e,
      call,
      cqz: a.cqz ?? e.cqz,
      ituz: a.ituz ?? e.ituz,
      lat: a.lat ?? e.lat,
      lon: a.lon ?? e.lon,
      cont: a.cont ?? e.cont,
      tz: a.tz ?? e.tz,
    };
  }
}
