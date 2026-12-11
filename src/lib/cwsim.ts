/**
 * Simulador de faixa de CW para testar o decodificador sem o rádio: gera o áudio que sai do
 * receptor com o que acontece no ar de verdade — ruído, CW de mão (manipulador/bug com tempos
 * tortos e peso diferente), QSB, deriva de frequência, estalos (QRN), portadora parada,
 * o filtro do rádio (largo ou estreito) e o AGC "bombeando" o ruído entre os sinais.
 *
 * A relação sinal/ruído é medida em 500 Hz (como se ouve o CW).
 * Também mede o erro de caracteres (CER) entre o texto mandado e o decodificado.
 */
import { MORSE } from './cw';

/** gerador reproduzível (mulberry32) */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(r: () => number) {
  const u = Math.max(1e-12, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

export interface SimStation {
  text: string;
  /** tom no áudio (Hz) */
  hz: number;
  wpm: number;
  /** sinal/ruído em 500 Hz (dB) */
  snrDb: number;
  /** começo (s) */
  start?: number;
  /** 0 = manipulador eletrônico perfeito … 1 = mão bem torta */
  hand?: number;
  /** traço ÷ ponto (3 é o padrão) */
  dashRatio?: number;
  /** QSB: profundidade 0..1 e velocidade (Hz) */
  qsb?: number;
  qsbHz?: number;
  /** deriva total de frequência no período (Hz) */
  driftHz?: number;
}

export interface SimBand {
  fs: number;
  secs: number;
  stations: SimStation[];
  seed?: number;
  /** filtro do rádio (Hz); padrão 200–2900 (SSB). Ex.: 450–950 para um filtro de CW de 500 Hz em 700 */
  filter?: [number, number];
  /** AGC rápido do rádio */
  agc?: boolean;
  /** estalos por segundo */
  qrn?: number;
  /** portadoras paradas: [Hz, sinal/ruído em 500 Hz] */
  carriers?: [number, number][];
}

class Biquad {
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  constructor(private b0: number, private b1: number, private b2: number, private a1: number, private a2: number) {}
  static make(kind: 'lp' | 'hp', fc: number, fs: number, q: number) {
    const w = (2 * Math.PI * fc) / fs;
    const al = Math.sin(w) / (2 * q);
    const c = Math.cos(w);
    const a0 = 1 + al;
    return kind === 'lp'
      ? new Biquad((1 - c) / 2 / a0, (1 - c) / a0, (1 - c) / 2 / a0, (-2 * c) / a0, (1 - al) / a0)
      : new Biquad((1 + c) / 2 / a0, -(1 + c) / a0, (1 + c) / 2 / a0, (-2 * c) / a0, (1 - al) / a0);
  }
  run(x: number) {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = y;
    return y;
  }
}

/** Liga/desliga da chave (s) de uma estação, com os tempos tortos de quem manda à mão. */
export function keying(st: SimStation, r: () => number): [number, number][] {
  const hand = st.hand ?? 0;
  const dot = 1.2 / st.wpm;
  const ratio = st.dashRatio ?? 3;
  const jit = (s: number) => Math.exp(gauss(r) * s);
  const out: [number, number][] = [];
  let t = st.start ?? 0.5;
  // a velocidade de quem manda à mão também passeia um pouco
  let speed = 1;
  const words = st.text.toUpperCase().trim().split(/\s+/);
  for (const w of words) {
    const letters = [...w].filter((c) => MORSE[c]);
    letters.forEach((c, li) => {
      speed = Math.min(1.25, Math.max(0.8, speed * jit(0.03 * hand)));
      [...MORSE[c]].forEach((s, si) => {
        if (si) t += dot * speed * jit(0.18 * hand);
        const d = (s === '.' ? 1 : ratio) * dot * speed * jit(0.12 * hand);
        out.push([t, t + d]);
        t += d;
      });
      if (li < letters.length - 1) t += 3 * dot * speed * jit(0.25 * hand);
    });
    t += 7 * dot * speed * jit(0.25 * hand);
  }
  return out;
}

/** Áudio do receptor (mono, −1..1). */
export function simulate(band: SimBand): Float32Array {
  const { fs, secs } = band;
  const r = rng(band.seed ?? 1);
  const n = Math.round(fs * secs);
  const x = new Float64Array(n);
  // ruído branco de desvio 1
  for (let i = 0; i < n; i++) x[i] = gauss(r);
  // amplitude de um tom com SNR (dB) em 500 Hz: (a²/2) / (2·500/fs) = snr
  const amp = (snrDb: number) => Math.sqrt(2 * Math.pow(10, snrDb / 10) * (1000 / fs));
  const rise = 0.005;
  for (const st of band.stations) {
    const a = amp(st.snrDb);
    const keys = keying(st, r);
    const ph0 = r() * 2 * Math.PI;
    const qd = st.qsb ?? 0;
    const qf = st.qsbHz ?? 0.2;
    const qp = [r() * 6.3, r() * 6.3, r() * 6.3];
    let phase = ph0;
    let k = 0;
    for (let i = 0; i < n; i++) {
      const t = i / fs;
      const f = st.hz + (st.driftHz ?? 0) * (t / secs);
      phase += (2 * Math.PI * f) / fs;
      while (k < keys.length && keys[k][1] + rise < t) k++;
      if (k >= keys.length) break;
      const [on, off] = keys[k];
      if (t < on - rise) continue;
      // bordas suaves (cosseno), como um transmissor bem regulado
      const e1 = Math.min(1, Math.max(0, (t - on) / rise + 0.5));
      const e2 = Math.min(1, Math.max(0, (off - t) / rise + 0.5));
      const env = Math.sin((Math.PI / 2) * Math.min(e1, e2)) ** 2;
      // QSB: soma de três senoides lentas → 1 … (1 − qd)
      const q = qd ? 1 - qd * (0.5 + (Math.sin(2 * Math.PI * qf * t + qp[0]) + 0.6 * Math.sin(2 * Math.PI * qf * 1.7 * t + qp[1]) + 0.3 * Math.sin(2 * Math.PI * qf * 0.43 * t + qp[2])) / 3.8) : 1;
      x[i] += a * q * env * Math.sin(phase);
    }
  }
  for (const [hz, snr] of band.carriers ?? []) {
    const a = amp(snr);
    for (let i = 0; i < n; i++) x[i] += a * Math.sin((2 * Math.PI * hz * i) / fs);
  }
  // estalos: rajadas curtas e fortes
  const qrn = band.qrn ?? 0;
  if (qrn > 0) {
    let t = 0;
    for (;;) {
      t += -Math.log(Math.max(1e-9, r())) / qrn;
      if (t >= secs) break;
      const a = 8 + 25 * r();
      const len = 0.002 + 0.02 * r();
      const i0 = Math.round(t * fs);
      for (let i = i0; i < Math.min(n, i0 + len * fs); i++) x[i] += a * gauss(r) * Math.exp(-(i - i0) / (fs * len * 0.4));
    }
  }
  // filtro do rádio (4ª ordem em cada lado)
  const [flo, fhi] = band.filter ?? [200, 2900];
  const chain = [
    Biquad.make('hp', flo, fs, 0.541),
    Biquad.make('hp', flo, fs, 1.307),
    Biquad.make('lp', fhi, fs, 0.541),
    Biquad.make('lp', fhi, fs, 1.307),
  ];
  for (let i = 0; i < n; i++) {
    let y = x[i];
    for (const b of chain) y = b.run(y);
    x[i] = y;
  }
  // AGC rápido: ataque 2 ms, volta em 150 ms
  const out = new Float32Array(n);
  if (band.agc) {
    let lvl = 0;
    const at = 1 - Math.exp(-1 / (0.002 * fs));
    const rel = 1 - Math.exp(-1 / (0.15 * fs));
    // o ruído sozinho fica em ~0,1; sinal forte é puxado para ~0,3
    let noise = 0;
    for (let i = 0; i < Math.min(n, fs); i++) noise += x[i] * x[i];
    const ref = Math.sqrt(noise / Math.min(n, fs)) * 3;
    for (let i = 0; i < n; i++) {
      const v = Math.abs(x[i]);
      lvl += (v - lvl) * (v > lvl ? at : rel);
      const g = 0.3 / Math.max(lvl, ref);
      out[i] = Math.max(-1, Math.min(1, x[i] * g));
    }
  } else {
    let peak = 0;
    for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(x[i]));
    const g = 0.8 / (peak || 1);
    for (let i = 0; i < n; i++) out[i] = x[i] * g;
  }
  return out;
}

// ------------------------------------------------------------------ textos de verdade

const PFX = ['PY', 'PR', 'PU', 'K', 'W', 'N', 'AA', 'DL', 'EA', 'F', 'G', 'I', 'JA', 'VK', 'ZL', 'LU', 'CE', 'OH', 'SP', 'UA', 'HA', 'OK', '9A', 'S5', 'EA8', 'CT', 'ZS', 'VE', 'XE', 'YB', 'HL', 'OE'];
const NAMES = ['ED', 'JOHN', 'BOB', 'LUIZ', 'MARIO', 'KEN', 'HANS', 'JOSE', 'ANA', 'TOM', 'PAUL', 'IVAN', 'YURI', 'JAN'];
const QTHS = ['BACABAL', 'RIO', 'PARIS', 'TOKYO', 'DALLAS', 'LISBOA', 'BERLIN', 'SYDNEY', 'OSLO', 'LIMA', 'ROMA'];

export function randomCall(r: () => number): string {
  const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const p = PFX[Math.floor(r() * PFX.length)];
  let s = p + Math.floor(r() * 10);
  const n = 1 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) s += L[Math.floor(r() * 26)];
  return s;
}

/** Um trecho de QSO, concurso ou chamada, com indicativos sorteados. */
export function qsoText(r: () => number, kind: 'cq' | 'contest' | 'ragchew' | 'mix' = 'mix'): string {
  const c = randomCall(r);
  const o = randomCall(r);
  const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
  const rst = pick(['599', '579', '559', '589', '449']);
  const k = kind === 'mix' ? pick(['cq', 'contest', 'ragchew'] as const) : kind;
  if (k === 'cq') return `CQ CQ DE ${c} ${c} ${c} K`;
  if (k === 'contest') return `CQ TEST ${c} ${c} ${o} 5NN ${1 + Math.floor(r() * 40)} TU ${c} TEST`;
  const n = pick(NAMES);
  const q = pick(QTHS);
  return `${o} DE ${c} R TNX FER CALL UR RST ${rst} ${rst} NAME ${n} ${n} QTH ${q} ${q} HW? ${o} DE ${c} KN`;
}

// ------------------------------------------------------------------ medida

/**
 * Erro de caracteres: distância de edição entre o que foi mandado e o decodificado, ÷ tamanho
 * do mandado. Letras perdidas no começo (antes de achar a velocidade) contam como erro.
 */
export function cer(ref: string, hyp: string): number {
  const a = ref.toUpperCase().replace(/\s+/g, ' ').trim();
  const b = hyp.toUpperCase().replace(/\s+/g, ' ').trim();
  if (!a.length) return b.length ? 1 : 0;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length] / a.length;
}
