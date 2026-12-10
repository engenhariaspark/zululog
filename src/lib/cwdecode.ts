/**
 * Decodificador de CW (vários sinais): decodifica vários sinais de CW ao mesmo tempo no áudio do rádio.
 *
 * Caminho do áudio:
 *  1. reduz para ~8 kHz (filtro passa-baixa + decimação);
 *  2. espectro (FFT 512) → cascata na tela e achar os picos (um canal por sinal);
 *  3. cada canal: mistura para 0 Hz, filtro estreito, envelope a cada 2 ms;
 *  4. envelope → chave (com nível do sinal e do ruído que se ajustam sozinhos);
 *  5. tempos das marcas/espaços → velocidade (PPM) → pontos e traços → letras;
 *  6. indicativos achados no texto viram spots.
 *
 * Nada aqui depende do navegador: dá para testar com áudio gerado (cwdecode.test.ts).
 */
import { MORSE } from './cw';

const DECODE: Record<string, string> = Object.fromEntries(Object.entries(MORSE).map(([c, m]) => [m, c]));
// sinais de procedimento mais comuns
Object.assign(DECODE, { '-.--.': '<KN>', '...-.-': '<SK>', '.-...': '<AS>', '-.-.-': '<KA>', '...-.': '<SN>' });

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
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  set(fc: number, fs: number, q = Math.SQRT1_2) {
    const w = (2 * Math.PI * fc) / fs;
    const alpha = Math.sin(w) / (2 * q);
    const cw = Math.cos(w);
    const a0 = 1 + alpha;
    this.b0 = (1 - cw) / 2 / a0;
    this.b1 = (1 - cw) / a0;
    this.b2 = this.b0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
  }
  run(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

// ------------------------------------------------------------------ chave → letras

/** Separa durações em curtas e longas (Otsu em escala log). Devolve o limite ou 0 se não tem dois grupos. */
export function splitShortLong(d: number[]): number {
  if (d.length < 4) return 0;
  const l = d.map((x) => Math.log(x)).sort((a, b) => a - b);
  let best = 0;
  let bestT = 0;
  for (let i = 1; i < l.length; i++) {
    const a = l.slice(0, i);
    const b = l.slice(i);
    const ma = a.reduce((s, x) => s + x, 0) / a.length;
    const mb = b.reduce((s, x) => s + x, 0) / b.length;
    const v = a.length * b.length * (mb - ma) ** 2;
    if (v > best) {
      best = v;
      bestT = i;
    }
  }
  if (!bestT) return 0;
  const sa = Math.exp(l[bestT - 1]);
  const lb = Math.exp(l[bestT]);
  const ratio = Math.exp(l.slice(bestT).reduce((s, x) => s + x, 0) / (l.length - bestT) - l.slice(0, bestT).reduce((s, x) => s + x, 0) / bestT);
  if (ratio < 1.8 || ratio > 5.5) return 0;
  return Math.sqrt(sa * lb);
}

const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

/**
 * Transforma marcas (tom) e espaços (silêncio), com duração em segundos, em texto.
 * A velocidade (o "ponto") é estimada continuamente pelos próprios tempos.
 */
export class MorseTimer {
  /** duração do ponto (s) */
  dot = 0.06;
  private locked = false;
  private marks: number[] = [];
  private units: number[] = [];
  /** marcas/espaços de antes de saber a velocidade */
  private early: [boolean, number][] = [];
  private code = '';
  private spaced = true;
  out = '';
  /** chamado a cada letra/espaço novo */
  onText: ((s: string) => void) | null = null;

  get wpm() {
    return 1.2 / this.dot;
  }
  get confident() {
    return this.locked;
  }

  private emit(s: string) {
    this.out = (this.out + s).slice(-400);
    this.onText?.(s);
  }

  private flushChar() {
    if (!this.code) return;
    this.emit(morseChar(this.code));
    this.code = '';
    this.spaced = false;
  }

  /** marca terminou: `d` segundos de tom */
  mark(d: number) {
    if (!this.locked) {
      this.early.push([true, d]);
      this.marks.push(d);
      const t = this.marks.length >= 6 ? splitShortLong(this.marks) : 0;
      if (t) {
        // ponto = média entre o grupo curto e o longo/3 (uma marca cortada não estraga)
        const short = median(this.marks.filter((x) => x < t));
        const long = median(this.marks.filter((x) => x >= t)) / 3;
        this.dot = Math.abs(short - long) / long < 0.35 ? (short + long) / 2 : Math.min(short, long);
      }
      else if (this.marks.length >= 12) this.dot = median(this.marks); // só um tipo de marca: a mediana é o ponto
      else return; // espera mais marcas para saber a velocidade
      this.locked = true;
      // agora que sabemos a velocidade, decodifica o que estava guardado
      const early = this.early;
      this.early = [];
      this.marks = [];
      for (const [on, x] of early) (on ? this.classify(x) : this.space(x));
      return;
    }
    this.classify(d);
  }

  private classify(d: number) {
    if (d > 12 * this.dot) {
      // portadora / sintonia: descarta
      this.code = '';
      return;
    }
    this.marks.push(d);
    if (this.marks.length > 40) this.marks.shift();
    this.code += d < 2 * this.dot ? '.' : '-';
    if (this.code.length > 8) this.code = '';
    this.learn(d < 2 * this.dot ? d : d / 3);
  }

  /** espaço terminou (o tom voltou) depois de `d` segundos de silêncio */
  space(d: number) {
    if (!this.locked) {
      if (this.early.length) this.early.push([false, d]);
      return;
    }
    if (d < 2 * this.dot) {
      this.learn(d);
      return;
    }
    this.flushChar();
    if (d >= 5 * this.dot && !this.spaced) {
      this.emit(' ');
      this.spaced = true;
    }
  }

  /** silêncio em andamento há `d` segundos: fecha a letra/palavra sem esperar o próximo tom */
  idle(d: number) {
    if (!this.locked) return;
    if (d >= 2.5 * this.dot) this.flushChar();
    if (d >= 6 * this.dot && !this.spaced) {
      this.emit(' ');
      this.spaced = true;
    }
  }

  private learn(unit: number) {
    if (unit < 0.6 * this.dot || unit > 1.6 * this.dot) return;
    this.units.push(unit);
    if (this.units.length > 30) this.units.shift();
    const m = median(this.units);
    this.dot = Math.min(0.2, Math.max(0.022, this.dot * 0.7 + m * 0.3));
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
  for (const [c, n] of count) if (strong.has(c) || n >= 2) out.push({ call: c, cq: strong.get(c) ?? false });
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
  snr: number;
  key: boolean;
  /** último sinal (marca) há quantos segundos */
  quiet: number;
  confident: boolean;
}

class Channel {
  readonly timer = new MorseTimer();
  private phRe = 1;
  private phIm = 0;
  private stepRe = 1;
  private stepIm = 0;
  private lp = [new LowPass(), new LowPass(), new LowPass(), new LowPass()];
  private acc = 0;
  private accN = 0;
  private hi = 0;
  private lo = 0;
  private on = false;
  /** tempo (s) da última troca aceita */
  private edge = 0;
  /** troca candidata: tempo em que começou (ou -1) */
  private pending = -1;
  private lpCut = 0;
  lastMark = 0;
  /** sinal sobre o ruído no espectro (dB, faixa de ~16 Hz) */
  specSnr = 0;
  lastSeen = 0;
  /** idade de criação (s) */
  born = 0;

  constructor(
    readonly id: number,
    public hz: number,
    private fs: number,
    private tickN: number,
    now: number,
  ) {
    this.tune(hz);
    this.setLp(40);
    this.lastSeen = now;
    this.lastMark = now;
    this.born = now;
    this.edge = now;
  }

  tune(hz: number) {
    this.hz = hz;
    const w = (2 * Math.PI * hz) / this.fs;
    this.stepRe = Math.cos(w);
    this.stepIm = -Math.sin(w);
  }

  private setLp(cut: number) {
    if (Math.abs(cut - this.lpCut) < 3) return;
    this.lpCut = cut;
    for (const f of this.lp) f.set(cut, this.fs);
  }

  get snr() {
    return this.specSnr;
  }
  get key() {
    return this.on;
  }

  /** uma amostra (já em ~8 kHz); `t` = tempo em segundos */
  sample(x: number, t: number, tickSec: number) {
    const r = this.phRe * this.stepRe - this.phIm * this.stepIm;
    this.phIm = this.phRe * this.stepIm + this.phIm * this.stepRe;
    this.phRe = r;
    const i = this.lp[1].run(this.lp[0].run(x * this.phRe));
    const q = this.lp[3].run(this.lp[2].run(x * this.phIm));
    this.acc += Math.sqrt(i * i + q * q);
    if (++this.accN >= this.tickN) {
      this.envelope(this.acc / this.accN, t, tickSec);
      this.acc = 0;
      this.accN = 0;
    }
  }

  /** um valor do envelope a cada ~2 ms */
  private envelope(env: number, t: number, tickSec: number) {
    if (this.lo === 0) {
      this.lo = env || 1e-9;
      this.hi = env * 2 || 2e-9;
    }
    // sinal: sobe na hora, desce devagar (~3 s); ruído: desce na hora, sobe devagar (~1,5 s)
    this.hi = env > this.hi ? this.hi + (env - this.hi) * 0.5 : this.hi * (1 - tickSec / 3) + this.lo * (tickSec / 3);
    this.lo = env < this.lo ? this.lo + (env - this.lo) * 0.3 : this.lo + (env - this.lo) * (tickSec / 1.5);
    const span = this.hi - this.lo;
    // só decodifica enquanto o sinal aparece no espectro (depois que ele some, é ruído)
    const valid = this.hi > this.lo * 2.2 && t - this.lastSeen < 1.5;
    const want = valid && (this.on ? env > this.lo + span * 0.4 : env > this.lo + span * 0.6);
    const dot = this.timer.dot;
    const hold = Math.max(0.008, 0.22 * dot);
    if (want !== this.on) {
      if (this.pending < 0) this.pending = t;
      if (t - this.pending >= hold) {
        const d = this.pending - this.edge;
        if (this.on) {
          this.timer.mark(d);
          this.lastMark = this.pending;
        } else this.timer.space(d);
        this.on = want;
        this.edge = this.pending;
        this.pending = -1;
      }
    } else {
      this.pending = -1;
      if (!this.on) this.timer.idle(t - this.edge);
    }
    // filtro do canal acompanha a velocidade
    this.setLp(Math.min(60, Math.max(18, 1.4 / dot)));
  }

  info(now: number): ChannelInfo {
    return {
      id: this.id,
      hz: this.hz,
      text: this.timer.out,
      wpm: Math.round(this.timer.wpm),
      snr: Math.round(this.snr),
      key: this.on,
      quiet: now - this.lastMark,
      confident: this.timer.confident,
    };
  }
}

// ------------------------------------------------------------------ decodificador

export interface CwDecodeOptions {
  /** faixa do áudio que é varrida (Hz) */
  lowHz: number;
  highHz: number;
  /** quanto a média do sinal precisa passar do ruído (dB) para abrir um canal */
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
  private hold: Float64Array;
  private floor = 0;
  /** tempo do começo (ou do último reset) */
  private started = 0;
  private frames = 0;
  private tickN: number;
  private tickSec: number;
  private n = 0;
  private nextId = 1;
  private reported = new Map<string, number>();
  channels: Channel[] = [];
  opts: CwDecodeOptions;
  /** espectro em dB da faixa varrida, a cada ~32 ms (para a cascata) */
  onSpectrum: ((db: Float32Array, binHz: number, firstHz: number) => void) | null = null;
  /** indicativo achado */
  onSpot: ((s: CwSpot) => void) | null = null;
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
    this.hold = new Float64Array(N / 2);
    this.tickN = Math.max(1, Math.round(this.fsd * 0.002));
    this.tickSec = this.tickN / this.fsd;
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
    this.hold.fill(0);
    this.floor = 0;
    this.started = this.time;
    this.frames = 0;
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
      this.sampleDec(y);
    }
  }

  private sampleDec(y: number) {
    const t = this.n / this.fsd;
    this.n++;
    for (const c of this.channels) c.sample(y, t, this.tickSec);
    this.buf[this.bpos] = y;
    this.bpos = (this.bpos + 1) % N;
    if (++this.sinceHop >= HOP) {
      this.sinceHop = 0;
      this.spectrum(t);
    }
  }

  private spectrum(now: number) {
    for (let i = 0; i < N; i++) {
      this.re[i] = this.buf[(this.bpos + i) % N] * this.win[i];
      this.im[i] = 0;
    }
    fft(this.re, this.im);
    const lo = Math.max(1, Math.floor(this.opts.lowHz / this.binHz));
    const hi = Math.min(N / 2 - 2, Math.ceil(this.opts.highHz / this.binHz));
    const pw = new Float64Array(hi - lo + 1);
    // média de ~1 s por faixa: o ruído fica liso e o CW (que liga e desliga) aparece
    // no começo é média simples (assenta rápido), depois média móvel de ~1 s
    this.frames++;
    const a = Math.max(HOP / this.fsd / 1.0, 1 / this.frames);
    const avg: number[] = [];
    for (let b = lo; b <= hi; b++) {
      const p = this.re[b] * this.re[b] + this.im[b] * this.im[b] + 1e-12;
      pw[b - lo] = p;
      this.hold[b] += (p - this.hold[b]) * a;
      avg.push(this.hold[b]);
    }
    this.floor = median(avg);
    if (this.onSpectrum) {
      const db = new Float32Array(pw.length);
      for (let i = 0; i < pw.length; i++) db[i] = 10 * Math.log10(pw[i] / (this.floor || 1e-12));
      this.onSpectrum(db, this.binHz, lo * this.binHz);
    }
    // a média precisa de ~0,6 s para o ruído assentar
    if (now - this.started >= 0.6) this.findPeaks(lo, hi, now);
    this.housekeep(now);
  }

  private findPeaks(lo: number, hi: number, now: number) {
    const thr = this.floor * Math.pow(10, this.opts.thresholdDb / 10);
    for (let b = lo + 2; b <= hi - 2; b++) {
      const h = this.hold[b];
      if (h < thr) continue;
      let peak = true;
      for (let k = -3; k <= 3 && peak; k++) if (k && b + k >= 0 && b + k < this.hold.length && this.hold[b + k] > h) peak = false;
      if (!peak) continue;
      // posição fina pelo ajuste de parábola
      const a = Math.log(this.hold[b - 1]);
      const c = Math.log(this.hold[b + 1]);
      const m = Math.log(h);
      const den = a - 2 * m + c;
      const off = den ? (0.5 * (a - c)) / den : 0;
      const hz = (b + Math.max(-0.5, Math.min(0.5, off))) * this.binHz;
      const near = this.channels.find((ch) => Math.abs(ch.hz - hz) < 45);
      if (near) {
        near.lastSeen = now;
        // guarda o pico (cai ~1,5 dB/s): a média do espectro some quando a estação para
        near.specSnr = Math.max(10 * Math.log10(h / this.floor), near.specSnr - (1.5 * HOP) / this.fsd);
        if (Math.abs(near.hz - hz) > 3) near.tune(near.hz + (hz - near.hz) * 0.1);
      } else if (this.channels.length < this.opts.maxChannels) {
        const ch = new Channel(this.nextId++, hz, this.fsd, this.tickN, now);
        ch.specSnr = 10 * Math.log10(h / this.floor);
        this.channels.push(ch);
      }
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
        this.onSpot?.({ call: hit.call, hz: c.hz, wpm: Math.round(c.timer.wpm), snr: Math.round(c.snr), cq: hit.cq });
      }
    }
  }

  info(): ChannelInfo[] {
    const now = this.time;
    return this.channels.map((c) => c.info(now));
  }
}
