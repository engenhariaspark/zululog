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

/** O que pode vir depois de um alias: (zona CQ) [zona ITU] <lat/lon> {continente} ~fuso~. */
const QUALIFIERS = /^(?:\(\d+\)|\[\d+\]|<-?[\d.]+\/-?[\d.]+>|\{[A-Z]{2}\}|~-?[\d.]+~)*$/;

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
    if (this.bad || this.clash) return false;
    const used = new Set([...this.exact.values(), ...this.prefixes.values()].map((a) => a.entity));
    // país sem nenhum indicativo que leve a ele (os do WAE podem perder o seu para o país)
    if (this.entities.some((e) => !e.waeOnly && !used.has(e))) return false;
    const zone = (n: number | undefined, max: number) => n === undefined || (Number.isInteger(n) && n >= 1 && n <= max);
    const cont = (c: string | undefined) => c === undefined || /^(AF|AN|AS|EU|NA|OC|SA)$/.test(c);
    const ok = (e: Entity) =>
      !!e.name && zone(e.cqz, 40) && zone(e.ituz, 90) && cont(e.cont) && Math.abs(e.lat) <= 90 && Math.abs(e.lon) <= 180 && Math.abs(e.tz) <= 15;
    if (new Set(this.entities.map((e) => e.prefix)).size !== this.entities.length) return false;
    // o número é o do ADIF; só as entidades do WAE (IT9, GM/s…) repetem o do país delas (0.48.3)
    const nums = this.entities.filter((e) => !e.waeOnly && e.dxcc !== undefined).map((e) => e.dxcc!);
    if (new Set(nums).size !== nums.length || this.entities.some((e) => !zone(e.dxcc, 999))) return false;
    // ou todos os países têm número (cty.csv) ou nenhum tem (cty.dat): faltar em um é linha estragada (0.48.7)
    if (nums.length && nums.length < this.entities.filter((e) => !e.waeOnly).length) return false;
    const upTo = (n: number | undefined, max: number) => n === undefined || Math.abs(n) <= max;
    const alias = (a: Alias) => zone(a.cqz, 40) && zone(a.ituz, 90) && cont(a.cont) && upTo(a.lat, 90) && upTo(a.lon, 180) && upTo(a.tz, 15);
    return this.entities.every(ok) && [...this.exact.values(), ...this.prefixes.values()].every(alias);
  }

  /** Linhas que não deu para entender. */
  bad = 0;
  /** O mesmo alias em dois países do DXCC (nos do WAE, como IT9, é normal). */
  private clash = false;

  /** Os países da base atual continuam aqui, com o próprio prefixo levando a eles? Uns poucos mudam de verdade (0.48.4). */
  covers(old: CtyDb): boolean {
    const home = (db: CtyDb, p: string) => db.lookup(p)?.prefix === p;
    if (old.entities.filter((e) => home(old, e.prefix) && !home(this, e.prefix)).length > 5) return false;
    // o número DXCC de um país não muda nunca: outro número é arquivo errado (0.48.6)
    const nums = new Map(old.entities.map((e) => [e.prefix, e.dxcc]));
    if (this.entities.some((e) => e.dxcc !== undefined && (nums.get(e.prefix) ?? e.dxcc) !== e.dxcc)) return false;
    // nem um país perde de uma vez metade dos prefixos: PR8, PU2… ficariam sem país (0.48.6)
    const all = new Map<string, number>();
    const lost = new Map<string, number>();
    for (const [p, a] of old.prefixes) {
      const k = a.entity.prefix;
      all.set(k, (all.get(k) ?? 0) + 1);
      if (this.longest(p)?.entity.prefix !== k) lost.set(k, (lost.get(k) ?? 0) + 1);
    }
    return ![...lost].some(([k, n]) => n >= 3 && n * 2 > all.get(k)!);
  }

  static parse(text: string): CtyDb {
    const db = new CtyDb();
    text = text.replace(/^\uFEFF/, '').trimStart();
    // pelos separadores, e não pelos valores: um campo estragado na primeira linha não muda o formato (0.48.4)
    const c = (/^[^\r\n]{0,2000}/.exec(text)?.[0] ?? '').split(',');
    if (c.length >= 9 && !c.slice(0, 9).join().includes(':')) db.loadCsv(text);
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
      // alias com algo que não é zona, posição, continente ou fuso: linha estragada (0.48.6)
      if (!m || !QUALIFIERS.test(m[3])) this.bad++;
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
      const had = (m[1] === '=' ? this.exact : this.prefixes).get(m[2]);
      if (had && had.entity !== entity && !had.entity.waeOnly && !entity.waeOnly) this.clash = true;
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

  /** Uma entidade por ";": 8 campos separados por ":" e a lista de aliases. Lido de uma vez só: a busca de antes travava a tela com um arquivo errado (0.48.4). */
  private loadDat(text: string) {
    const int = /^\d+$/;
    const num = /^-?[\d.]+$/;
    for (const part of text.split(';')) {
      if (!part.trim()) continue;
      const c = part.split(':', 10).map((x) => x.trim());
      if (c.length !== 9 || !c[0] || !int.test(c[1]) || !int.test(c[2]) || !/^[A-Z]{2}$/.test(c[3]) || !c.slice(4, 7).every((x) => num.test(x)) || !/^\*?[A-Za-z0-9/]+$/.test(c[7])) {
        this.bad++;
        continue;
      }
      const e = this.pushEntity({ name: c[0], cqz: Number(c[1]), ituz: Number(c[2]), cont: c[3], lat: Number(c[4]), lon: -Number(c[5]), tz: -Number(c[6]), prefix: c[7] });
      if (e) this.addAliases(e, c[8].replace(/\s+/g, '').split(','));
    }
  }

  private loadCsv(text: string) {
    for (const line of text.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const c = line.split(',');
      if (c.length < 10) {
        this.bad++;
        continue;
      }
      // a linha estragada não entra, e conta: a base com ela não serve para trocar a boa (0.48.4)
      if (!/^\*?[A-Z0-9/]+$/i.test(c[0]) || !c[1] || !/^\d+$/.test(c[2]) || !/^[A-Z]{2}$/.test(c[3]) || !c.slice(4, 9).every((x) => x.trim() !== '' && isFinite(Number(x)))) {
        this.bad++;
        continue;
      }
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
