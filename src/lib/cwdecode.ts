/**
 * Decodificador de CW (vários sinais ao mesmo tempo), feito para o áudio real do rádio.
 *
 * Caminho do áudio:
 *  1. reduz para ~8 kHz (FIR passa-baixa + decimação);
 *  2. ACHAR OS SINAIS — espectro (FFT 512) guardado por ~3 s. Em cada faixa de 15 Hz compara o
 *     nível "aceso" (percentil 90 no tempo) com o ruído DAQUELE PEDAÇO do espectro (mediana dos
 *     vizinhos no percentil 30). Assim o formato do filtro do rádio (500 Hz, 2,4 kHz) e o AGC não
 *     viram "sinal"; portadora parada (acesa o tempo todo) também é ignorada;
 *  3. CANAL — mistura para 0 Hz, filtro de 70 Hz, amostra a cada ~4 ms e filtro casado (média do
 *     tamanho de meio ponto), que acompanha a velocidade;
 *  4. CHAVE — para cada amostra calcula a chance de "tom" contra "ruído" (Rice × Rayleigh, com o
 *     nível do sinal e do ruído medidos ali mesmo, a cada 0,1 s — aguenta QSB). Sem sinal no
 *     canal, ele fica mudo. Um Viterbi com duração mínima escolhe a sequência liga/desliga mais
 *     provável (estalos curtos não viram ponto);
 *  5. LETRAS — os tempos viram probabilidades (ponto/traço; espaço entre sinais, letras e
 *     palavras, com os tempos de quem está mandando, inclusive "mão torta" e traço comprido), e
 *     uma busca em feixe escolhe o texto mais provável: só aceita códigos Morse que existem e usa
 *     a frequência das letras no CW de radioamador (CQ, DE, 5NN, TU, indicativos…);
 *  6. só mostra o texto de canais que estão decodificando bem; indicativos viram spots.
 *
 * Nada aqui depende do navegador: os testes usam áudio simulado (cwsim.ts, cwbench.test.ts).
 */
import { MORSE } from './cw';

const DECODE: Record<string, string> = Object.fromEntries(Object.entries(MORSE).map(([c, m]) => [m, c]));
// sinais de procedimento mais comuns
Object.assign(DECODE, { '-.--.': '<KN>', '...-.-': '<SK>', '.-...': '<AS>', '-.-.-': '<KA>', '...-.': '<SN>' });
/** começos de código que ainda podem virar uma letra */
const PREFIX = new Set<string>();
for (const code of Object.keys(DECODE)) for (let i = 1; i <= code.length; i++) PREFIX.add(code.slice(0, i));

/** Código Morse → letra ('*' quando não existe). */
export function morseChar(code: string): string {
  return DECODE[code] ?? '*';
}

// ------------------------------------------------------------------ peças de DSP

/** FFT complexa in-place, raiz 2. */
function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}

/** Biquad passa-baixa (RBJ). */
class LowPass {
  private b0 = 0;
  private b1 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(fc: number, fs: number, q: number) {
    const w = (2 * Math.PI * fc) / fs;
    const alpha = Math.sin(w) / (2 * q);
    const cw = Math.cos(w);
    const a0 = 1 + alpha;
    this.b0 = (1 - cw) / 2 / a0;
    this.b1 = (1 - cw) / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  run(x: number): number {
    const y = this.b0 * (x + this.x2) + this.b1 * this.x1 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Biquad passa-faixa (RBJ, ganho 1 no centro). */
class BandPass {
  private b0: number;
  private a1: number;
  private a2: number;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(fc: number, fs: number, q: number) {
    const w = (2 * Math.PI * fc) / fs;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0;
    this.a1 = (-2 * Math.cos(w)) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  run(x: number): number {
    const y = this.b0 * (x - this.x2) - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** ln I0(x) (função de Bessel modificada), para a chance de Rice */
function logI0(x: number): number {
  if (x < 3.75) {
    const t = (x / 3.75) ** 2;
    return Math.log(1 + t * (3.5156229 + t * (3.0899424 + t * (1.2067492 + t * (0.2659732 + t * (0.0360768 + t * 0.0045813))))));
  }
  return x - 0.5 * Math.log(2 * Math.PI * x) + Math.log(1 + 1 / (8 * x) + 9 / (128 * x * x));
}

const median = (a: ArrayLike<number>) => {
  const s = Array.from(a).sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/** k-médias de 1 dimensão (em log), com os centros já ordenados */
function kmeans1(v: number[], init: number[], iters = 10): { c: number[]; n: number[]; sd: number } {
  const c = [...init];
  let n = c.map(() => 0);
  let sse = 0;
  for (let it = 0; it < iters; it++) {
    const s = c.map(() => 0);
    n = c.map(() => 0);
    sse = 0;
    for (const x of v) {
      let k = 0;
      for (let j = 1; j < c.length; j++) if (Math.abs(x - c[j]) < Math.abs(x - c[k])) k = j;
      s[k] += x;
      n[k]++;
      sse += (x - c[k]) ** 2;
    }
    for (let j = 0; j < c.length; j++) if (n[j]) c[j] = s[j] / n[j];
  }
  return { c, n, sd: Math.sqrt(sse / Math.max(1, v.length)) };
}

// ------------------------------------------------------------------ modelo de linguagem

/**
 * Frequência de pares de letras no CW de radioamador (chamadas, concurso, QSO). Só um empurrão:
 * qualquer sequência continua possível (indicativos são letras sorteadas).
 */
const LM_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/?. ';
const LM = (() => {
  const words =
    'CQ CQ CQ DE K KN SK BK R RR TU TNX TKS FER CALL UR RST 5NN 599 579 559 589 449 NAME QTH HW ? OM YL FB ES 73 GL GM GA GE GN QRZ AGN PSE QSL RIG ANT WX HR TEST NR QSO CU BURO LOTW PWR W WATTS DIPOLE YAGI VERT SUNNY CLOUDY RAIN TEMP C HI ABT AGE YRS INFO BEST DX UP QRS QRQ QRM QRN QSB QRP QRO TU EE TTT NICE MEET U FIRST TIME HOPE SEE AGAIN SOON WILL VIA MY IN ON AT TO THE AND IS HERE VERY GOOD SIGS OK SRI ALL BACK SO 1 2 3 4 5 6 7 8 9 0 14 15 25 30 100'.split(' ');
  const pfx = 'PY PR PU PP PT ZY ZZ K W N AA AB KA KB KC KD WA WB DL DJ DK EA EA8 F G M I IK IZ JA JH JR VK ZL LU CE CX OH SM LA OZ SP UA RA RW HA OK OM 9A S5 CT ZS VE VA XE YB HL OE ON PA YO LZ SV TA UR EU YU 4X'.split(' ');
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const call = () => {
    let s = pfx[Math.floor(rnd() * pfx.length)] + Math.floor(rnd() * 10);
    const n = 1 + Math.floor(rnd() * 3);
    for (let i = 0; i < n; i++) s += L[Math.floor(rnd() * 26)];
    return s;
  };
  let text = '';
  for (let i = 0; i < 6000; i++) text += (rnd() < 0.3 ? call() : words[Math.floor(rnd() * words.length)]) + ' ';
  const idx = (c: string) => {
    const i = LM_CHARS.indexOf(c);
    return i < 0 ? LM_CHARS.length - 1 : i;
  };
  const K = LM_CHARS.length;
  const cnt = Array.from({ length: K }, () => new Float64Array(K).fill(0.5));
  for (let i = 1; i < text.length; i++) cnt[idx(text[i - 1])][idx(text[i])]++;
  const lp = cnt.map((row) => {
    const tot = row.reduce((a, b) => a + b, 0);
    return Float64Array.from(row, (x) => Math.log(x / tot) + Math.log(K / 2.2));
  });
  return (prev: string, c: string) => lp[idx(prev.slice(-1) || ' ')][idx(c.length > 1 ? 'K' : c)];
})();

// ------------------------------------------------------------------ tempos → letras

interface Hyp {
  /** texto ainda não confirmado */
  txt: string;
  /** código da letra em andamento ('#' = já não existe letra com esse começo) */
  code: string;
  score: number;
}

/** chance (log) de uma duração com média `mu` (log) e desvio `sd` (log): log-normal */
const lnorm = (d: number, mu: number, sd: number) => -0.5 * ((Math.log(d) - mu) / sd) ** 2 - Math.log(sd);

/**
 * Transforma marcas (tom) e espaços (silêncio), com duração em segundos, em texto.
 * Mede sozinho a velocidade e o jeito de manipular (traço comprido, espaços largos) e decide as
 * letras por busca em feixe com o modelo de linguagem.
 */
export class MorseTimer {
  /** duração do ponto, traço e espaços (s) */
  dot = 0.05;
  dash = 0.15;
  gapEl = 0.05;
  gapCh = 0.15;
  gapWd = 0.35;
  /** espalhamento dos tempos (log) */
  sdMark = 0.25;
  sdGap = 0.3;
  private locked = false;
  private marks: number[] = [];
  private gaps: number[] = [];
  private early: [boolean, number][] = [];
  private beam: Hyp[] = [{ txt: '', code: '', score: 0 }];
  /** o silêncio atual já fechou a palavra (pelo idle) */
  private flushed = false;
  private sinceEst = 0;
  /** últimas letras confirmadas (para medir a qualidade) */
  private recent = '';
  out = '';
  /** chamado a cada letra/espaço novo */
  onText: ((s: string) => void) | null = null;
  /** peso do modelo de linguagem */
  lmWeight = 0.7;

  get wpm() {
    return 1.2 / this.dot;
  }
  get confident() {
    return this.locked && this.quality > 0.7 && !this.junk;
  }
  /** só E, I, S, T (ruído picado vira isso); texto de verdade tem no máximo ~40% delas */
  get junk() {
    const r = this.recent.replace(/[\s*]/g, '').slice(-24);
    if (r.length < 8) return false;
    return r.replace(/[EIST]/g, '').length < r.length * 0.3;
  }
  /** fração das últimas letras que são letras de verdade (não '*') */
  get quality() {
    const r = this.recent.replace(/\s/g, '');
    if (r.length < 4) return this.locked ? 0.75 : 0;
    return 1 - (r.split('*').length - 1) / r.length;
  }

  reset() {
    this.locked = false;
    this.marks = [];
    this.gaps = [];
    this.early = [];
    this.beam = [{ txt: '', code: '', score: 0 }];
    this.recent = '';
  }

  private emit(s: string) {
    if (!s) return;
    // nada de espaço duplo nem espaço no começo
    if (s.startsWith(' ') && (this.out.endsWith(' ') || !this.out)) s = s.slice(1);
    s = s.replace(/ {2,}/g, ' ');
    if (!s) return;
    this.out = (this.out + s).slice(-400);
    this.recent = (this.recent + s).slice(-40);
    this.onText?.(s);
  }

  /** Mede a velocidade e os tempos pelas últimas marcas/espaços. Devolve false se ainda não dá. */
  private estimate(): boolean {
    const m = this.marks.slice(-30).map(Math.log);
    if (m.length < 6) return false;
    const lo = Math.min(...m);
    const hi = Math.max(...m);
    let dot: number;
    let dash: number;
    let sd = 0.25;
    const k = kmeans1(m, [lo, hi]);
    const ratio = Math.exp(k.c[1] - k.c[0]);
    if (k.n[0] >= 2 && k.n[1] >= 2 && ratio > 1.9 && ratio < 6) {
      // mediana de cada grupo: um traço partido pelo ruído não puxa a velocidade
      const cut = (k.c[0] + k.c[1]) / 2;
      dot = Math.exp(median(m.filter((x) => x < cut)));
      dash = Math.exp(median(m.filter((x) => x >= cut)));
      sd = k.sd;
    } else if (m.length >= 10) {
      // só um tipo de marca: os espaços entre sinais dizem se são pontos ou traços
      const mm = Math.exp(median(m));
      const g = this.gaps.slice(-30);
      const short = g.length >= 4 ? Math.exp(median(g.map(Math.log).sort((a, b) => a - b).slice(0, Math.ceil(g.length / 2)))) : mm;
      if (mm > 2 * short) {
        dash = mm;
        dot = mm / 3;
      } else {
        dot = mm;
        dash = 3 * mm;
      }
    } else return false;
    if (dot < 0.018 || dot > 0.25) return false;
    // espaços: entre sinais (~1), entre letras (~3), entre palavras (~7)
    const g = this.gaps.slice(-40).map(Math.log);
    let gEl = dot;
    let gCh = 3 * dot;
    let gWd = 7 * dot;
    let sdg = 0.3;
    if (g.length >= 6) {
      const kg = kmeans1(g, [Math.log(dot), Math.log(3 * dot), Math.log(7 * dot)]);
      if (kg.n[0] >= 2) gEl = Math.exp(kg.c[0]);
      if (kg.n[1] >= 2) gCh = Math.exp(kg.c[1]);
      if (kg.n[2] >= 2) gWd = Math.exp(kg.c[2]);
      sdg = kg.sd;
    }
    // limites de bom senso (mão torta sim, absurdo não)
    gEl = Math.min(Math.max(gEl, 0.5 * dot), 1.8 * dot);
    gCh = Math.min(Math.max(gCh, Math.max(2 * gEl, 2 * dot)), 6 * dot);
    gWd = Math.min(Math.max(gWd, 1.7 * gCh), 14 * dot);
    const a = this.locked ? 0.35 : 1;
    const mix = (o: number, n: number) => Math.exp(Math.log(o) * (1 - a) + Math.log(n) * a);
    this.dot = mix(this.dot, dot);
    this.dash = mix(this.dash, Math.min(Math.max(dash, 2 * dot), 5.5 * dot));
    this.gapEl = mix(this.gapEl, gEl);
    this.gapCh = mix(this.gapCh, gCh);
    this.gapWd = mix(this.gapWd, gWd);
    this.sdMark = Math.min(0.4, Math.max(0.16, sd * 1.3));
    this.sdGap = Math.min(0.45, Math.max(0.2, sdg * 1.3));
    return true;
  }

  /** marca terminou: `d` segundos de tom */
  mark(d: number) {
    this.flushed = false;
    if (!this.locked) {
      this.early.push([true, d]);
      this.marks.push(d);
      if (!this.estimate()) {
        if (this.early.length > 200) this.early = this.early.slice(-100);
        return;
      }
      this.locked = true;
      const early = this.early;
      this.early = [];
      for (const [on, x] of early) (on ? this.markLocked(x) : this.spaceLocked(x));
      return;
    }
    this.marks.push(d);
    if (this.marks.length > 60) this.marks.splice(0, 30);
    if (++this.sinceEst >= 4) {
      this.sinceEst = 0;
      this.estimate();
    }
    this.markLocked(d);
  }

  /** espaço terminou (o tom voltou) depois de `d` segundos de silêncio */
  space(d: number) {
    if (this.flushed) {
      this.flushed = false;
      return;
    }
    if (d < 3 * this.dot * 7) {
      this.gaps.push(d);
      if (this.gaps.length > 80) this.gaps.splice(0, 40);
    }
    if (!this.locked) {
      if (this.early.length) this.early.push([false, d]);
      return;
    }
    this.spaceLocked(d);
  }

  /** silêncio em andamento há `d` segundos: fecha a palavra sem esperar o próximo tom */
  idle(d: number) {
    if (!this.locked || this.flushed) return;
    if (d >= Math.max(this.gapWd * 1.05, 0.25)) {
      this.spaceLocked(d);
      this.commit(true);
      this.flushed = true;
    }
  }

  private markLocked(d: number) {
    if (d > Math.max(3 * this.dash, 0.6)) {
      // portadora / sintonia: esquece a letra em andamento
      for (const h of this.beam) h.code = '';
      return;
    }
    const ld = lnorm(d, Math.log(this.dot), this.sdMark);
    const lh = lnorm(d, Math.log(this.dash), this.sdMark);
    const next: Hyp[] = [];
    for (const h of this.beam) {
      for (const [s, l] of [['.', ld], ['-', lh]] as const) {
        if (l < Math.max(ld, lh) - 9) continue;
        const nc = h.code === '#' || !PREFIX.has(h.code + s) ? '#' : h.code + s;
        next.push({ txt: h.txt, code: nc, score: h.score + l - (nc === '#' ? 3 : 0) });
      }
    }
    this.prune(next);
  }

  private spaceLocked(d: number) {
    const le = lnorm(d, Math.log(this.gapEl), this.sdGap);
    const lc = lnorm(d, Math.log(this.gapCh), this.sdGap);
    // espaço de palavra: daqui para cima tudo é palavra
    const lw = d > this.gapWd ? lnorm(this.gapWd, Math.log(this.gapWd), this.sdGap) : lnorm(d, Math.log(this.gapWd), this.sdGap);
    const best = Math.max(le, lc, lw);
    const next: Hyp[] = [];
    for (const h of this.beam) {
      if (!h.code) {
        next.push(h);
        continue;
      }
      if (le > best - 9) next.push({ txt: h.txt, code: h.code, score: h.score + le });
      const ch = h.code === '#' ? '*' : DECODE[h.code] ?? '*';
      const pen = ch === '*' ? -6 : 0;
      const ctx = (this.out + h.txt).slice(-1);
      const lmc = this.lmWeight * LM(ctx, ch);
      if (lc > best - 9) next.push({ txt: h.txt + ch, code: '', score: h.score + lc + pen + lmc });
      if (lw > best - 9) next.push({ txt: h.txt + ch + ' ', code: '', score: h.score + lw + pen + lmc + this.lmWeight * LM(ch, ' ') });
    }
    this.prune(next);
    this.commit(false);
  }

  private prune(next: Hyp[]) {
    // hipóteses que terminam igual seguem iguais daqui para frente: fica a melhor
    const seen = new Map<string, Hyp>();
    for (const h of next) {
      const key = h.code + '|' + h.txt.slice(-2) + '|' + h.txt.length;
      const o = seen.get(key);
      if (!o || h.score > o.score) seen.set(key, h);
    }
    const arr = [...seen.values()].sort((a, b) => b.score - a.score).slice(0, 24);
    const top = arr[0]?.score ?? 0;
    this.beam = arr.filter((h) => h.score > top - 25).map((h) => ({ ...h, score: h.score - top }));
    if (!this.beam.length) this.beam = [{ txt: '', code: '', score: 0 }];
  }

  /** confirma o começo comum a todas as hipóteses (ou, se demorar, o da melhor) */
  private commit(all: boolean) {
    const b = this.beam;
    if (all) {
      const best = b[0];
      this.emit(best.txt);
      this.beam = [{ txt: '', code: best.code, score: 0 }];
      return;
    }
    let n = 0;
    const first = b[0].txt;
    while (n < first.length && b.every((h) => h.txt[n] === first[n])) n++;
    if (first.length - n > 6) n = first.length - 3;
    if (!n) return;
    const p = first.slice(0, n);
    this.emit(p);
    this.beam = b.filter((h) => h.txt.startsWith(p)).map((h) => ({ ...h, txt: h.txt.slice(n) }));
  }
}

// ------------------------------------------------------------------ indicativos

const CALL_RE = /^(?:[A-Z0-9]{1,4}\/)?([A-Z0-9]{1,3}[0-9][A-Z]{1,4})(?:\/[A-Z0-9]{1,4})?$/;

/** A palavra parece um indicativo? (devolve sem /P etc. quando for o caso) */
export function asCall(word: string): string | null {
  const w = word.replace(/[^A-Z0-9/]/g, '');
  const m = CALL_RE.exec(w);
  if (!m) return null;
  const base = m[1];
  // o prefixo (antes do último número) sempre tem letra: PR8, K1, 2E0, 9A1, 3D2
  const prefix = base.replace(/[A-Z]{1,4}$/, '').slice(0, -1);
  if (!/[A-Z]/.test(prefix)) return null;
  if (/^(5NN|TU|599|73|QRZ|CQ|TEST|DE)$/.test(base)) return null;
  return w.length >= 3 ? w : null;
}

export interface CallHit {
  call: string;
  cq: boolean;
}

/**
 * Indicativos que valem spot no texto de um canal: depois de CQ/DE/TEST, antes de TEST,
 * ou o mesmo indicativo duas vezes. `valid` confere o prefixo (base de países).
 */
export function findCalls(text: string, valid: (c: string) => boolean = () => true): CallHit[] {
  const words = text.toUpperCase().split(/[\s*]+/).filter(Boolean);
  const count = new Map<string, number>();
  const strong = new Map<string, boolean>();
  words.forEach((w, i) => {
    const c = asCall(w);
    if (!c || !valid(c)) return;
    count.set(c, (count.get(c) ?? 0) + 1);
    const prev = words.slice(Math.max(0, i - 3), i);
    const next = words[i + 1];
    const cq = prev.includes('CQ') || prev.includes('TEST') || next === 'TEST';
    if (cq || prev[prev.length - 1] === 'DE') strong.set(c, strong.get(c) || cq);
  });
  const out: CallHit[] = [];
  for (const [c, n] of count) {
    // pedaço de outro indicativo do mesmo texto (PY2X de PY2XB, cortado pelo QSB): fica de fora
    if ([...count.keys()].some((o) => o !== c && o.startsWith(c))) continue;
    if (strong.has(c) || n >= 2) out.push({ call: c, cq: strong.get(c) ?? false });
  }
  return out;
}

// ------------------------------------------------------------------ frequência real

/**
 * Frequência no ar (Hz) de um tom ouvido no áudio. Em CW o rádio mostra a frequência
 * que soa no tom do CW (pitch); em CW-R e LSB o áudio é invertido.
 */
export function rfFreqHz(dialHz: number, mode: string, toneHz: number, pitchHz: number): number {
  const m = mode.toUpperCase();
  if (m === 'CW-R' || m === 'CWR') return dialHz - (toneHz - pitchHz);
  if (m.startsWith('CW')) return dialHz + (toneHz - pitchHz);
  if (m === 'LSB' || m === 'DATA-L' || m === 'RTTY') return dialHz - toneHz;
  return dialHz + toneHz;
}

// ------------------------------------------------------------------ canal

export interface ChannelInfo {
  id: number;
  /** tom no áudio (Hz) */
  hz: number;
  text: string;
  wpm: number;
  /** sinal/ruído em 500 Hz (dB) */
  snr: number;
  key: boolean;
  /** último sinal (marca) há quantos segundos */
  quiet: number;
  /** decodificando bem: o texto vale a pena mostrar */
  confident: boolean;
}

/** duração mínima de uma marca/espaço no Viterbi (amostras de ~4 ms) */
const MIN_RUN = 3;
/** atraso da decisão liga/desliga (amostras) */
const LAG = 50;

class Channel {
  readonly timer = new MorseTimer();
  private phRe = 1;
  private phIm = 0;
  private stepRe = 1;
  private stepIm = 0;
  private lpI: LowPass[];
  private lpQ: LowPass[];
  private decN = 0;
  /** média do filtro casado (I/Q) */
  private boxI: Float64Array = new Float64Array(32);
  private boxQ: Float64Array = new Float64Array(32);
  private boxPos = 0;
  private boxLen = 6;
  /** envelope dos últimos ~1,6 s (para medir sinal e ruído) */
  private env = new Float64Array(400);
  private envPos = 0;
  private envFill = 0;
  private statN = 0;
  /** nível do sinal (A) e do ruído (σ do Rayleigh) */
  private A = 0;
  private sig = 0;
  private present = false;
  private sigHist: number[] = [];
  /** nível do tom pela janela e pelas marcas */
  private aWin = 0;
  private aDD = 0;
  // Viterbi liga/desliga: estados 0..MIN_RUN-1 = tom há k+1 amostras; MIN_RUN.. = silêncio
  private vs = new Float64Array(2 * MIN_RUN);
  private bp: Int8Array[] = Array.from({ length: LAG + 1 }, () => new Int8Array(2 * MIN_RUN));
  private bpPos = 0;
  private ticks = 0;
  /** estado decidido (atrasado LAG amostras) e há quantas amostras */
  private on = false;
  private run = 0;
  /** marcas/espaços decididos esperando (para juntar estalos) */
  private q: [boolean, number][] = [];
  /** liga/desliga mais recente (sem atraso), para a luzinha */
  liveKey = false;
  lastMark = 0;
  /** sinal sobre o ruído (dB em 500 Hz) */
  snrDb = -99;
  lastSeen = 0;
  born = 0;
  /** texto novo: (canal, Hz, texto) */
  onText: ((id: number, hz: number, s: string) => void) | null = null;
  /** texto decodificado antes do canal ficar confiável */
  private pending = '';

  constructor(
    readonly id: number,
    public hz: number,
    private fs: number,
    private dec: number,
    private tick: number,
    now: number,
  ) {
    this.tune(hz);
    this.lpI = [new LowPass(70, fs, 0.541), new LowPass(70, fs, 1.307)];
    this.lpQ = [new LowPass(70, fs, 0.541), new LowPass(70, fs, 1.307)];
    this.lastSeen = now;
    this.lastMark = now;
    this.born = now;
    for (let i = 0; i < this.vs.length; i++) this.vs[i] = i === 2 * MIN_RUN - 1 ? 0 : -50;
    // o texto só sai quando o canal está decodificando bem (o que veio antes sai junto)
    this.timer.onText = (s) => {
      this.pending = (this.pending + s).slice(-400);
      if (!this.timer.confident) return;
      const p = this.pending;
      this.pending = '';
      this.onText?.(this.id, this.hz, p);
    };
  }

  tune(hz: number) {
    this.hz = hz;
    const w = (2 * Math.PI * hz) / this.fs;
    this.stepRe = Math.cos(w);
    this.stepIm = -Math.sin(w);
  }

  get key() {
    return this.liveKey;
  }

  /** uma amostra (já em ~8 kHz); `t` = tempo em segundos */
  sample(x: number, t: number) {
    const r = this.phRe * this.stepRe - this.phIm * this.stepIm;
    this.phIm = this.phRe * this.stepIm + this.phIm * this.stepRe;
    this.phRe = r;
    const i = this.lpI[1].run(this.lpI[0].run(x * this.phRe));
    const q = this.lpQ[1].run(this.lpQ[0].run(x * this.phIm));
    if (++this.decN < this.dec) return;
    this.decN = 0;
    // corrige a amplitude do oscilador de vez em quando (erro de arredondamento)
    if ((this.ticks & 255) === 0) {
      const m = Math.hypot(this.phRe, this.phIm);
      this.phRe /= m;
      this.phIm /= m;
    }
    this.boxI[this.boxPos] = i;
    this.boxQ[this.boxPos] = q;
    this.boxPos = (this.boxPos + 1) & 31;
    let si = 0;
    let sq = 0;
    for (let k = 1; k <= this.boxLen; k++) {
      si += this.boxI[(this.boxPos - k + 32) & 31];
      sq += this.boxQ[(this.boxPos - k + 32) & 31];
    }
    this.tickEnv(Math.hypot(si, sq) / this.boxLen, t);
  }

  /** estalo na faixa toda agora (o decodificador avisa): a amostra não vale */
  blank = false;

  /** só aprendendo o nível (áudio guardado), sem decodificar */
  warming = false;

  /** um valor do envelope a cada ~4 ms */
  private tickEnv(e: number, t: number) {
    if (this.warming) {
      if (this.blank) return;
      this.env[this.envPos] = e;
      this.envPos = (this.envPos + 1) % this.env.length;
      if (this.envFill < this.env.length) this.envFill++;
      if (++this.statN >= 25 && this.envFill >= 100) {
        this.statN = 0;
        this.levels();
      }
      return;
    }
    this.ticks++;
    if (this.blank) {
      // sem informação: o Viterbi segue o que vinha
      this.viterbi(0, t);
      return;
    }
    this.env[this.envPos] = e;
    this.envPos = (this.envPos + 1) % this.env.length;
    if (this.envFill < this.env.length) this.envFill++;
    if (++this.statN >= 25 && this.envFill >= 100) {
      this.statN = 0;
      this.levels();
    }
    // chance de "tom" contra "ruído"
    let llr = -2;
    if (this.present) {
      const s2 = this.sig * this.sig;
      llr = (-(this.A * this.A) / (2 * s2) + logI0((e * this.A) / s2)) / Math.max(1, this.boxLen * 0.6);
      llr = Math.max(-8, Math.min(8, llr));
    }
    this.liveKey = llr > 0;
    // nível do tom acompanhado pelas próprias marcas (QSB rápido)
    if (llr > 1) this.aDD = this.aDD ? this.aDD + (e - this.aDD) * 0.08 : e;
    if (this.present && this.aDD && this.aWin && this.statN % 5 === 0) this.A = Math.max(3 * this.sig, Math.sqrt(this.aDD * this.aWin));
    this.viterbi(llr, t);
  }

  /** mede o sinal e o ruído do canal pelo envelope recente */
  private levels() {
    const n = this.envFill;
    const L = this.env.length;
    const s = Array.from(this.env.subarray(0, n)).sort((a, b) => a - b);
    // ruído: o percentil 20 de um Rayleigh é 0,668 σ. Traço comprido (um "0" de bug) enche a janela
    // de tom: por isso vale o menor valor dos últimos ~4 s
    const now = s[Math.floor(n * 0.2)] / 0.668;
    const typ = this.sigHist.length ? median(this.sigHist) : now;
    // áudio mudo (rádio transmitindo) ou quase: não mede nada e fica calado
    if (now < 0.2 * typ) {
      this.present = false;
      this.A = 1e9;
      return;
    }
    this.sigHist.push(now);
    if (this.sigHist.length > 40) this.sigHist.shift();
    const sig = Math.max(Math.min(...this.sigHist), 0.5 * median(this.sigHist)) * 1.05;
    // sinal: o que sobra de potência nos 15% mais fortes (Rice: E[e²] = A² + 2σ²)
    const top = (v: number[]) => {
      const k0 = Math.floor(v.length * 0.85);
      let p = 0;
      for (let k = k0; k < v.length; k++) p += v[k] * v[k];
      return Math.sqrt(Math.max(0, p / (v.length - k0) - 2 * sig * sig));
    };
    const aLong = top(s);
    // janela curta (~0,4 s) acompanha o QSB
    const m = Math.min(n, 100);
    const sh: number[] = [];
    for (let k = 1; k <= m; k++) sh.push(this.env[(this.envPos - k + L) % L]);
    const aShort = top(sh.sort((a, b) => a - b));
    this.sig = sig || 1e-12;
    // só ruído dá A ≈ 1,95 σ; com sinal (mesmo fraco) fica bem acima
    this.present = sig > 1e-9 && aLong > 3.4 * sig;
    // com manipulação recente, o nível acompanha o QSB; parado, espera o sinal voltar inteiro
    // (assim o ruído depois que a estação para não vira "E E E")
    this.aWin = aShort > 3.4 * sig ? Math.max(aShort, 3 * sig) : Math.max(aLong, 3 * sig);
    this.A = this.aDD > 0 && aShort > 3.4 * sig ? Math.max(3 * sig, Math.sqrt(this.aDD * this.aWin)) : this.aWin;
    if (this.present) {
      const T = this.boxLen * this.tick;
      this.snrDb = 10 * Math.log10((aLong * aLong) / (sig * sig * 1000 * T));
    }
    // filtro casado: média de ~meio ponto
    this.boxLen = Math.max(2, Math.min(24, Math.round((0.5 * this.timer.dot) / this.tick)));
  }

  /** Viterbi com duração mínima: decide liga/desliga com LAG amostras de atraso */
  private viterbi(llr: number, t: number) {
    const R = MIN_RUN;
    const v = this.vs;
    const nv = new Float64Array(2 * R);
    const bp = this.bp[this.bpPos];
    // trocar de estado custa (≈ 1 troca por ponto)
    const sw = Math.log(Math.min(0.5, this.tick / this.timer.dot));
    const half = llr / 2;
    // tom
    nv[0] = v[2 * R - 1] + sw + half;
    bp[0] = 2 * R - 1;
    for (let k = 1; k < R; k++) {
      nv[k] = v[k - 1] + half;
      bp[k] = k - 1;
    }
    if (v[R - 1] + half > nv[R - 1]) {
      nv[R - 1] = v[R - 1] + half;
      bp[R - 1] = R - 1;
    }
    // silêncio
    nv[R] = v[R - 1] + sw - half;
    bp[R] = R - 1;
    for (let k = 1; k < R; k++) {
      nv[R + k] = v[R + k - 1] - half;
      bp[R + k] = R + k - 1;
    }
    if (v[2 * R - 1] - half > nv[2 * R - 1]) {
      nv[2 * R - 1] = v[2 * R - 1] - half;
      bp[2 * R - 1] = 2 * R - 1;
    }
    let best = 0;
    for (let k = 1; k < 2 * R; k++) if (nv[k] > nv[best]) best = k;
    const top = nv[best];
    for (let k = 0; k < 2 * R; k++) v[k] = nv[k] - top;
    // volta LAG passos pelo caminho do melhor estado
    let s = best;
    let p = this.bpPos;
    for (let k = 0; k < LAG; k++) {
      s = this.bp[p][s];
      p = (p - 1 + this.bp.length) % this.bp.length;
    }
    this.bpPos = (this.bpPos + 1) % this.bp.length;
    if (this.ticks <= LAG) return;
    this.decided(s < R, t - LAG * this.tick);
  }

  /** estado decidido para a amostra do tempo `t` */
  private decided(on: boolean, t: number) {
    if (on === this.on) {
      this.run++;
      if (!on && this.run % 10 === 0) {
        // silêncio longo: solta o que está guardado e fecha a palavra
        if (this.run * this.tick > 2.2 * this.timer.dot) this.flushQ();
        this.silence(this.run * this.tick);
      }
      return;
    }
    this.pushSeg(this.on, this.run * this.tick);
    if (this.on) this.lastMark = t;
    this.on = on;
    this.run = 1;
  }

  /** junta estalos (pedaço curtíssimo no meio de outro) antes de passar adiante */
  private pushSeg(on: boolean, d: number) {
    if (d <= 0) return;
    this.q.push([on, d]);
    const g = 0.3 * this.timer.dot;
    while (this.q.length >= 3) {
      if (this.q[1][1] < g && this.q[0][0] === this.q[2][0]) {
        this.q.splice(0, 3, [this.q[0][0], this.q[0][1] + this.q[1][1] + this.q[2][1]]);
        continue;
      }
      this.out(this.q.shift()!);
    }
  }

  private flushQ() {
    // o último pode receber um estalo ainda; os anteriores já podem sair
    while (this.q.length) this.out(this.q.shift()!);
  }

  /** silêncio antes da marca guardada */
  private prevGap = 99;
  /** marca solta depois de um silêncio de palavra, esperando para ver se vem mais coisa */
  private lone = 0;
  /**
   * Depois de um silêncio longo, o que chega fica guardado até parecer CW de verdade
   * (3 marcas com um traço, ou 5 marcas): estalos e ruído soltos não viram "E E I".
   */
  private held: [boolean, number][] | null = null;

  private out(seg: [boolean, number]) {
    const T = this.timer;
    const [on, d] = seg;
    if (on && !this.held && this.prevGap >= Math.max(1.5, 3 * T.gapWd)) this.held = [];
    if (this.held) {
      this.held.push(seg);
      const marks = this.held.filter((x) => x[0]);
      const dash = marks.some((x) => x[1] > 2 * T.dot);
      if ((marks.length >= 3 && dash) || marks.length >= 5) {
        const h = this.held;
        this.held = null;
        this.prevGap = 0;
        for (const x of h) this.out2(x);
      }
      if (!on) this.prevGap = d;
      return;
    }
    this.out2(seg);
  }

  private out2([on, d]: [boolean, number]) {
    const T = this.timer;
    if (on) {
      // ponto sozinho entre silêncios de palavra (estalo, ruído) não vira "E"
      if (this.prevGap >= 0.8 * T.gapWd && d < 1.6 * T.dot) {
        this.lone = d;
        return;
      }
      T.mark(d);
      return;
    }
    this.prevGap = d;
    if (this.lone) {
      const m = this.lone;
      this.lone = 0;
      if (d >= 0.8 * T.gapWd) {
        // continua o silêncio: a marca era lixo
        this.prevGap = 99;
        return;
      }
      T.mark(m);
    }
    T.space(d);
  }

  /** silêncio em andamento (s) */
  private silence(d: number) {
    const long = Math.max(1.5, 3 * this.timer.gapWd);
    if (this.held && d >= long) {
      // não virou CW: era lixo
      this.held = null;
      this.prevGap = 99;
      return;
    }
    if (this.held) return;
    if (this.lone && d >= 0.8 * this.timer.gapWd) {
      this.lone = 0;
      this.prevGap = 99;
    }
    if (!this.lone) this.timer.idle(d);
  }

  info(now: number): ChannelInfo {
    return {
      id: this.id,
      hz: this.hz,
      text: this.timer.out,
      wpm: Math.round(this.timer.wpm),
      snr: Math.round(this.snrDb),
      key: this.liveKey,
      quiet: now - this.lastMark,
      confident: this.timer.confident && this.snrDb > -99,
    };
  }
}

// ------------------------------------------------------------------ decodificador

export interface CwDecodeOptions {
  /** faixa do áudio que é varrida (Hz) */
  lowHz: number;
  highHz: number;
  /** quanto o sinal precisa passar do ruído (dB) para abrir um canal */
  thresholdDb: number;
  /** canais ao mesmo tempo */
  maxChannels: number;
}

export const CW_DECODE_DEFAULTS: CwDecodeOptions = { lowHz: 250, highHz: 2700, thresholdDb: 6, maxChannels: 24 };

export interface CwSpot {
  call: string;
  hz: number;
  wpm: number;
  snr: number;
  cq: boolean;
}

const N = 512;
const HOP = 256;
/** quadros de espectro guardados (~3 s) */
const HIST = 96;
/** P90/P30 de uma faixa só com ruído (medido): o limiar do usuário é acima disto */
const NOISE_RATIO = 2.4;

export class CwDecoder {
  readonly fs: number;
  readonly fsd: number;
  private dec: number;
  private taps: Float64Array;
  private hist: Float64Array;
  private hpos = 0;
  private phase = 0;
  private buf = new Float64Array(N);
  private bpos = 0;
  private sinceHop = 0;
  private win = new Float64Array(N);
  private re = new Float64Array(N);
  private im = new Float64Array(N);
  /** potência (suavizada) por faixa nos últimos HIST quadros */
  private pw: Float64Array[] = [];
  private pwPos = 0;
  private pwFill = 0;
  /** ruído local por faixa (para a cascata e os canais) */
  private noise = new Float64Array(N / 2);
  private p90 = new Float64Array(N / 2);
  /** quantas avaliações seguidas a faixa passou do limiar */
  private hits = new Uint8Array(N / 2);
  private frames = 0;
  /** nível típico da faixa por quadro (para ignorar quadro mudo ou com estalo) */
  private frameRef = 0;
  // supressor de estalos
  private nbDelay: Float64Array;
  private nbW = 0;
  private nbEnv = 0;
  private nbRef = 0;
  private nbStart = -1;
  private nbTail = 0;
  private nbDecay: number;
  private nbRate: number;
  private nbMax: number;
  private chDec: number;
  private tick: number;
  // detector de estalo: 4 faixas que sobem juntas (CW sobe numa só)
  private crashBp: BandPass[][] = [];
  private crashAcc = new Float64Array(4);
  private crashQ = new Float64Array(4);
  private crashN = 0;
  private crashLen: number;
  /** até que amostra os canais ignoram o áudio */
  private crashUntil = -1;
  private crashFrom = 0;
  private crashHist = Array.from({ length: 4 }, () => new Float64Array(16));
  private crashT = 0;
  /** último ~1,5 s de áudio (8 kHz): canal novo começa por ele e não perde o começo */
  private back: Float64Array;
  /** estalo em cada amostra guardada */
  private backBlank: Uint8Array;
  private backPos = 0;
  private n = 0;
  private nextId = 1;
  private reported = new Map<string, number>();
  channels: Channel[] = [];
  opts: CwDecodeOptions;
  /** espectro em dB da faixa varrida, a cada ~32 ms (para a cascata) */
  onSpectrum: ((db: Float32Array, binHz: number, firstHz: number) => void) | null = null;
  /** indicativo achado */
  onSpot: ((s: CwSpot) => void) | null = null;
  /** texto novo em algum canal */
  onText: ((id: number, hz: number, s: string) => void) | null = null;
  /** confere o prefixo do indicativo */
  validCall: (c: string) => boolean = () => true;
  /** o meu indicativo, para não virar spot */
  myCall = '';

  constructor(sampleRate: number, opts: Partial<CwDecodeOptions> = {}) {
    this.fs = sampleRate;
    this.dec = Math.max(1, Math.round(sampleRate / 8000));
    this.fsd = sampleRate / this.dec;
    this.opts = { ...CW_DECODE_DEFAULTS, ...opts };
    // passa-baixa de decimação (sinc com janela de Hamming)
    const nt = this.dec > 1 ? 8 * this.dec + 1 : 1;
    this.taps = new Float64Array(nt);
    const fc = Math.min(3400, this.fsd * 0.43) / sampleRate;
    let sum = 0;
    for (let i = 0; i < nt; i++) {
      const k = i - (nt - 1) / 2;
      const s = k === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * k) / (Math.PI * k);
      const w = nt > 1 ? 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (nt - 1)) : 1;
      this.taps[i] = s * w;
      sum += this.taps[i];
    }
    for (let i = 0; i < nt; i++) this.taps[i] /= sum;
    this.hist = new Float64Array(nt);
    for (let i = 0; i < N; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
    this.pw = Array.from({ length: HIST }, () => new Float64Array(N / 2));
    this.chDec = Math.max(1, Math.round(this.fsd / 250));
    this.nbDelay = new Float64Array(Math.round(this.fsd * 0.016));
    this.back = new Float64Array(Math.round(this.fsd * 1.5));
    this.backBlank = new Uint8Array(this.back.length);
    this.crashLen = Math.max(8, Math.round(this.fsd * 0.004));
    for (const [f, q] of [[550, 1.1], [1100, 1.8], [1700, 2.8], [2350, 3.4]]) this.crashBp.push([new BandPass(f, this.fsd, q), new BandPass(f, this.fsd, q)]);
    this.nbDecay = Math.exp(-1 / (0.003 * this.fsd));
    this.nbRate = 1 / (1 * this.fsd);
    this.nbMax = Math.round(this.fsd * 0.012);
    this.tick = this.chDec / this.fsd;
  }

  get binHz() {
    return this.fsd / N;
  }
  /** segundos de áudio processados */
  get time() {
    return this.n / this.fsd;
  }

  reset() {
    this.channels = [];
    this.pwFill = 0;
    this.frames = 0;
    this.hits.fill(0);
    this.frameRef = 0;
    this.reported.clear();
  }

  /** áudio cru na taxa original (mono, -1..1) */
  feed(samples: ArrayLike<number>) {
    const nt = this.taps.length;
    for (let s = 0; s < samples.length; s++) {
      this.hist[this.hpos] = samples[s];
      this.hpos = (this.hpos + 1) % nt;
      if (++this.phase < this.dec) continue;
      this.phase = 0;
      let y = 0;
      for (let k = 0, p = this.hpos; k < nt; k++, p = (p + 1) % nt) y += this.taps[k] * this.hist[p];
      this.nbIn(y);
    }
  }

  /**
   * Supressor de estalos (QRN): atrasa o áudio ~16 ms e apaga a rajada que passa muito do nível
   * normal e acaba em até 12 ms. Tom de CW (ponto de 50 PPM = 24 ms) dura mais e passa inteiro.
   */
  private nbIn(y: number) {
    const D = this.nbDelay.length;
    const a = Math.abs(y);
    this.nbEnv = Math.max(a, this.nbEnv * this.nbDecay);
    const i = this.nbW;
    this.nbDelay[i % D] = y;
    if (this.nbRef === 0) this.nbRef = this.nbEnv + 1e-9;
    if (this.nbStart < 0) {
      if (this.nbEnv > 8 * this.nbRef && this.nbW > this.fsd * 0.05) this.nbStart = i;
      else this.nbRef += (this.nbEnv - this.nbRef) * this.nbRate;
    } else if (this.nbEnv < (8 * this.nbRef) / 3 || i - this.nbStart > this.nbMax) {
      if (i - this.nbStart <= this.nbMax) {
        // rajada curta: apaga (com folga de 1 ms de cada lado)
        const pad = Math.round(this.fsd * 0.001);
        for (let k = Math.max(this.nbW - D + 1, this.nbStart - pad); k <= i + pad && k <= i; k++) this.nbDelay[k % D] = 0;
        this.nbTail = pad;
      }
      this.nbStart = -1;
    }
    if (this.nbTail > 0) {
      this.nbTail--;
      this.nbDelay[i % D] = 0;
    }
    this.nbW++;
    if (this.nbW < D) return;
    this.sampleDec(this.nbDelay[(this.nbW - D + D) % D]);
  }

  /** estalo: as faixas dentro do filtro do rádio passam juntas 10 dB do normal delas */
  private crash(y: number) {
    for (let b = 0; b < 4; b++) {
      const v = this.crashBp[b][1].run(this.crashBp[b][0].run(y));
      this.crashAcc[b] += v * v;
    }
    if (++this.crashN < this.crashLen) return;
    this.crashN = 0;
    const rise: number[] = [];
    const jump: number[] = [];
    let qmax = -Infinity;
    const H = this.crashHist;
    for (let b = 0; b < 4; b++) {
      const l = Math.log(this.crashAcc[b] + 1e-20);
      this.crashAcc[b] = 0;
      // acompanha o percentil 30 de cada faixa (em log)
      if (!this.crashQ[b]) this.crashQ[b] = l;
      this.crashQ[b] += l > this.crashQ[b] ? 0.3 * 0.05 : -0.7 * 0.05;
      rise.push(l - this.crashQ[b]);
      // salto contra 12–32 ms atrás (o AGC voltando sobe devagar; estalo sobe de uma vez)
      let base = 0;
      for (let k = 3; k <= 8; k++) base += H[b][(this.crashT - k + 16) & 15];
      jump.push(l - base / 6);
      H[b][this.crashT & 15] = l;
      qmax = Math.max(qmax, this.crashQ[b]);
    }
    this.crashT++;
    if (this.n < this.fsd * 0.15) return;
    // continua o estalo enquanto as faixas seguem lá em cima (até 40 ms)
    if (this.n < this.crashUntil && this.n - this.crashFrom < this.fsd * 0.04 && Math.min(...rise) > 1.4) {
      this.crashUntil = this.n + Math.round(this.fsd * 0.02);
      return;
    }
    // só com filtro largo (as 4 faixas vivas, até 20 dB da mais forte): no filtro estreito o
    // vazamento de um CW forte confunde
    if (this.crashQ.some((q) => q < qmax - 4.6)) return;
    // estalo sobe (de uma vez) 3 ou 4 faixas; CW, mesmo forte, sobe uma ou duas
    const up = rise.filter((r, b) => r > 1.6 && jump[b] > 1.0).length;
    if (up >= 3 && Math.min(...rise) > 1.0) {
      this.crashFrom = this.n;
      this.crashUntil = this.n + Math.round(this.fsd * 0.02);
    }
  }

  private sampleDec(y: number) {
    const t = this.n / this.fsd;
    this.n++;
    this.crash(y);
    const blank = this.n < this.crashUntil;
    for (const c of this.channels) {
      c.blank = blank;
      c.sample(y, t);
    }
    this.back[this.backPos] = y;
    this.backBlank[this.backPos] = blank ? 1 : 0;
    this.backPos = (this.backPos + 1) % this.back.length;
    this.buf[this.bpos] = y;
    this.bpos = (this.bpos + 1) % N;
    if (++this.sinceHop >= HOP) {
      this.sinceHop = 0;
      this.spectrum(t);
    }
  }

  private range() {
    const lo = Math.max(3, Math.floor(this.opts.lowHz / this.binHz));
    const hi = Math.min(N / 2 - 4, Math.ceil(this.opts.highHz / this.binHz));
    return [lo, hi] as const;
  }

  private spectrum(now: number) {
    for (let i = 0; i < N; i++) {
      this.re[i] = this.buf[(this.bpos + i) % N] * this.win[i];
      this.im[i] = 0;
    }
    fft(this.re, this.im);
    const [lo, hi] = this.range();
    const raw = new Float64Array(N / 2);
    for (let b = lo - 3; b <= hi + 3; b++) raw[b] = this.re[b] * this.re[b] + this.im[b] * this.im[b] + 1e-14;
    // quadro mudo (rádio transmitindo) ou com estalo forte na faixa toda: fica fora das estatísticas
    const fm = median(raw.subarray(lo, hi + 1));
    if (this.frameRef && (fm < this.frameRef / 30 || fm > this.frameRef * 6)) {
      if (fm < this.frameRef / 30) this.frameRef *= 0.995;
      else this.frameRef *= 1.01;
      this.housekeep(now);
      return;
    }
    this.frameRef = this.frameRef ? this.frameRef * 0.97 + fm * 0.03 : fm;
    // guarda a potência suavizada (3 faixas) para as estatísticas
    const row = this.pw[this.pwPos];
    for (let b = lo - 2; b <= hi + 2; b++) row[b] = 0.25 * raw[b - 1] + 0.5 * raw[b] + 0.25 * raw[b + 1];
    this.pwPos = (this.pwPos + 1) % HIST;
    if (this.pwFill < HIST) this.pwFill++;
    this.frames++;
    if (this.onSpectrum) {
      const db = new Float32Array(hi - lo + 1);
      const fallback = median(raw.subarray(lo, hi + 1));
      for (let b = lo; b <= hi; b++) db[b - lo] = 10 * Math.log10(raw[b] / (this.noise[b] || fallback || 1e-12));
      this.onSpectrum(db, this.binHz, lo * this.binHz);
    }
    // estatística e procura de sinais a cada 4 quadros (~128 ms), com ~0,8 s de história
    if (this.frames % 4 === 0 && this.pwFill >= 24) this.detect(lo, hi, now);
    this.housekeep(now);
  }

  private detect(lo: number, hi: number, now: number) {
    const n = this.pwFill;
    const col = new Float64Array(n);
    const p30 = new Float64Array(N / 2);
    for (let b = lo - 2; b <= hi + 2; b++) {
      for (let f = 0; f < n; f++) col[f] = this.pw[f][b];
      col.sort();
      p30[b] = col[Math.floor(n * 0.3)];
      // percentil 75: CW fica aceso ~45% do tempo; estalos (~10% dos quadros) não chegam lá
      this.p90[b] = col[Math.floor(n * 0.75)];
    }
    // ruído local: mediana do percentil 30 dos vizinhos (±150 Hz), que acompanha o filtro do rádio
    const W = Math.max(4, Math.round(150 / this.binHz));
    for (let b = lo - 2; b <= hi + 2; b++) {
      const a = Math.max(lo - 2, b - W);
      const z = Math.min(hi + 2, b + W);
      this.noise[b] = median(p30.subarray(a, z + 1)) || 1e-14;
    }
    const thr = NOISE_RATIO * Math.pow(10, this.opts.thresholdDb / 10);
    for (let b = lo; b <= hi; b++) {
      const m = this.p90[b] / this.noise[b];
      if (m < thr) {
        this.hits[b] = 0;
        continue;
      }
      // pico local (±3 faixas)
      let peak = true;
      for (let k = -3; k <= 3 && peak; k++) if (k && this.p90[b + k] > this.p90[b]) peak = false;
      if (!peak) {
        this.hits[b] = 0;
        continue;
      }
      // portadora parada: acesa também no percentil 30
      if (p30[b] / this.noise[b] > 8) continue;
      // "sombra" de um sinal muito forte ao lado (lóbulos, cliques): ignora
      let shadow = false;
      for (let k = -8; k <= 8 && !shadow; k++) if (Math.abs(k) > 3 && this.p90[b + k] > this.p90[b] * 300) shadow = true;
      if (shadow) continue;
      const a = Math.log(this.p90[b - 1]);
      const c = Math.log(this.p90[b + 1]);
      const mm = Math.log(this.p90[b]);
      const den = a - 2 * mm + c;
      const off = den ? (0.5 * (a - c)) / den : 0;
      const hz = (b + Math.max(-0.5, Math.min(0.5, off))) * this.binHz;
      const near = this.channels.find((ch) => Math.abs(ch.hz - hz) < 40);
      if (near) {
        near.lastSeen = now;
        if (Math.abs(near.hz - hz) > 2) near.tune(near.hz + (hz - near.hz) * 0.25);
        continue;
      }
      // precisa aparecer em 2 avaliações seguidas
      if (++this.hits[b] < 2) continue;
      if (this.channels.length >= this.opts.maxChannels) continue;
      const B = this.back.length;
      const filled = Math.min(B, this.n);
      const t0 = (this.n - filled) / this.fsd;
      const ch = new Channel(this.nextId++, hz, this.fsd, this.chDec, this.tick, t0);
      ch.onText = (id, h, s) => this.onText?.(id, h, s);
      // começa pelo áudio guardado (o sinal já estava lá antes de ser achado): primeiro só mede
      // o nível do sinal e do ruído, depois decodifica desde o começo
      const replay = () => {
        for (let k = 0; k < filled; k++) {
          const p = (this.backPos - filled + k + B) % B;
          ch.blank = this.backBlank[p] === 1;
          ch.sample(this.back[p], t0 + k / this.fsd);
        }
        ch.blank = false;
      };
      ch.warming = true;
      replay();
      ch.warming = false;
      replay();
      ch.lastSeen = now;
      this.channels.push(ch);
    }
    // canal que ainda aparece um pouco acima do ruído continua vivo
    for (const ch of this.channels) {
      const b = Math.round(ch.hz / this.binHz);
      if (b >= lo && b <= hi && this.p90[b] / this.noise[b] > thr * 0.5) ch.lastSeen = now;
    }
  }

  private housekeep(now: number) {
    this.channels = this.channels.filter((c) => now - c.lastSeen < 15);
    // dois canais no mesmo sinal: fica o mais antigo
    this.channels.sort((a, b) => a.hz - b.hz);
    this.channels = this.channels.filter((c, i, arr) => !(i > 0 && c.hz - arr[i - 1].hz < 35 && c.born > arr[i - 1].born));
    for (const c of this.channels) {
      if (!c.timer.confident) continue;
      // só palavras completas (a última pode estar chegando ainda: "PY2X" de "PY2XB")
      const text = c.timer.out.slice(-120);
      const done = text.slice(0, text.lastIndexOf(' ') + 1);
      for (const hit of findCalls(done, this.validCall)) {
        if (hit.call === this.myCall.toUpperCase()) continue;
        const key = `${hit.call}@${Math.round(c.hz / 100)}`;
        const last = this.reported.get(key);
        if (last !== undefined && now - last < 600) continue;
        this.reported.set(key, now);
        this.onSpot?.({ call: hit.call, hz: c.hz, wpm: Math.round(c.timer.wpm), snr: Math.round(c.snrDb), cq: hit.cq });
      }
    }
  }

  info(): ChannelInfo[] {
    const now = this.time;
    return this.channels.map((c) => c.info(now));
  }
}
