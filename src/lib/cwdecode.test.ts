import { describe, expect, it } from 'vitest';
import { CwDecoder, MorseTimer, asCall, findCalls, rfFreqHz, splitShortLong, type CwSpot } from './cwdecode';
import { toElements } from './cw';

/** gerador de ruído reproduzível */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

interface Sig {
  text: string;
  hz: number;
  wpm: number;
  amp: number;
  /** atraso de início (s) */
  start?: number;
  /** variação aleatória dos tempos (0..1), como CW de mão */
  jitter?: number;
}

/** CW sintético com bordas suaves (5 ms) + ruído branco. */
function synth(fs: number, secs: number, sigs: Sig[], noise: number, seed = 1): Float32Array {
  const out = new Float32Array(Math.round(fs * secs));
  const r = rng(seed);
  for (let i = 0; i < out.length; i++) {
    // ruído aproximadamente gaussiano
    out[i] = (r() + r() + r() + r() - 2) * noise * 1.7;
  }
  for (const s of sigs) {
    const dot = 1.2 / s.wpm;
    let t = s.start ?? 0.3;
    const rise = 0.005;
    const els = toElements(s.text);
    for (const e of els) {
      const d = e.units * dot * (1 + (s.jitter ?? 0) * (r() - 0.5));
      if (e.on) {
        const a = Math.round(t * fs);
        const b = Math.min(out.length, Math.round((t + d) * fs));
        for (let i = a; i < b; i++) {
          const tt = i / fs - t;
          const env = Math.min(1, tt / rise, (d - tt) / rise);
          out[i] += s.amp * env * Math.sin(2 * Math.PI * s.hz * (i / fs));
        }
      }
      t += d;
    }
  }
  return out;
}

function run(fs: number, audio: Float32Array) {
  const sk = new CwDecoder(fs);
  const spots: CwSpot[] = [];
  sk.onSpot = (s) => spots.push(s);
  // em pedaços, como vem da placa de som
  for (let i = 0; i < audio.length; i += 1024) sk.feed(audio.subarray(i, i + 1024));
  return { sk, spots };
}

describe('asCall / findCalls', () => {
  it('reconhece indicativos e ignora o resto', () => {
    for (const c of ['PR8EP', 'K1ABC', '9A1A', '3D2AG', 'E73A', '2E0ABC', 'PY2XX/P', 'W1AW/QRP', 'PY/K1ABC', 'JA1XYZ']) expect(asCall(c), c).toBe(c);
    for (const w of ['CQ', '5NN', 'TU', '599', '73', 'TEST', 'QRZ', 'DE', '1234', 'AAAA', '73N']) expect(asCall(w), w).toBeNull();
  });
  it('só vira spot depois de CQ/DE/TEST ou repetido', () => {
    expect(findCalls('CQ CQ DE PR8EP PR8EP K').map((h) => h.call)).toEqual(['PR8EP']);
    expect(findCalls('CQ CQ DE PR8EP PR8EP K')[0].cq).toBe(true);
    expect(findCalls('TEST K3LR')).toEqual([{ call: 'K3LR', cq: true }]);
    expect(findCalls('PY2AA 5NN')).toEqual([]);
    expect(findCalls('PY2AA DE W1AW 5NN').map((h) => h.call)).toEqual(['W1AW']);
    expect(findCalls('CQ DE ZZ9ZZ', (c) => c !== 'ZZ9ZZ')).toEqual([]);
  });
});

describe('MorseTimer', () => {
  it('separa pontos e traços', () => {
    expect(splitShortLong([0.06, 0.18, 0.06, 0.06, 0.18, 0.19, 0.061])).toBeGreaterThan(0.06);
    expect(splitShortLong([0.06, 0.06, 0.061, 0.059, 0.06])).toBe(0);
  });
  it('acha a velocidade e decodifica a partir dos tempos', () => {
    const m = new MorseTimer();
    const dot = 1.2 / 28;
    const els = toElements('CQ CQ DE PR8EP PR8EP K');
    for (const e of els) (e.on ? m.mark.bind(m) : m.space.bind(m))(e.units * dot);
    m.idle(10 * dot);
    expect(m.out).toContain('DE PR8EP PR8EP K');
    expect(Math.round(m.wpm)).toBeGreaterThanOrEqual(26);
    expect(Math.round(m.wpm)).toBeLessThanOrEqual(30);
  });
});

describe('rfFreqHz', () => {
  it('CW, CW-R, USB e LSB', () => {
    expect(rfFreqHz(14_025_000, 'CW', 800, 700)).toBe(14_025_100);
    expect(rfFreqHz(14_025_000, 'CW-R', 800, 700)).toBe(14_024_900);
    expect(rfFreqHz(14_020_000, 'USB', 800, 700)).toBe(14_020_800);
    expect(rfFreqHz(7_030_000, 'LSB', 800, 700)).toBe(7_029_200);
  });
});

describe('CwDecoder', () => {
  it('decodifica um sinal limpo a 48 kHz', () => {
    const fs = 48000;
    const audio = synth(fs, 14, [{ text: 'CQ CQ DE PR8EP PR8EP K', hz: 700, wpm: 22, amp: 0.3, start: 1 }], 0.01);
    const { sk, spots } = run(fs, audio);
    const ch = sk.info();
    expect(ch.length).toBeGreaterThanOrEqual(1);
    const best = ch.find((c) => Math.abs(c.hz - 700) < 20)!;
    expect(best, JSON.stringify(ch)).toBeTruthy();
    expect(best.text).toContain('CQ CQ DE PR8EP PR8EP K');
    expect(best.wpm).toBeGreaterThanOrEqual(20);
    expect(best.wpm).toBeLessThanOrEqual(24);
    expect(spots.map((s) => s.call)).toContain('PR8EP');
    expect(spots.find((s) => s.call === 'PR8EP')!.cq).toBe(true);
  });

  it('vários sinais ao mesmo tempo, com ruído e velocidades diferentes', () => {
    const fs = 48000;
    const sigs: Sig[] = [
      { text: 'CQ TEST K3LR K3LR TEST', hz: 520, wpm: 30, amp: 0.15 },
      { text: 'CQ CQ DE PY2XB PY2XB K', hz: 900, wpm: 18, amp: 0.08, start: 1.1 },
      { text: 'TEST DL1ABC DL1ABC', hz: 1350, wpm: 26, amp: 0.12, start: 0.6 },
      { text: 'CQ DE JA1XYZ JA1XYZ K', hz: 1900, wpm: 24, amp: 0.05, start: 2, jitter: 0.15 },
    ];
    const audio = synth(fs, 16, sigs, 0.03, 7);
    const { sk, spots } = run(fs, audio);
    const calls = spots.map((s) => s.call);
    // nada de indicativo pela metade (lido enquanto a palavra chegava)
    expect([...new Set(calls)].sort()).toEqual(['DL1ABC', 'JA1XYZ', 'K3LR', 'PY2XB']);
    for (const c of ['K3LR', 'PY2XB', 'DL1ABC', 'JA1XYZ']) expect(calls, JSON.stringify(sk.info().map((x) => [Math.round(x.hz), x.text]))).toContain(c);
    // cada spot na frequência certa (±25 Hz)
    for (const s of sigs) {
      const call = s.text.match(/[A-Z]+[0-9][A-Z]+/)![0];
      const sp = spots.find((x) => x.call === call)!;
      expect(Math.abs(sp.hz - s.hz)).toBeLessThan(25);
    }
  });

  it('44,1 kHz também funciona', () => {
    const fs = 44100;
    const audio = synth(fs, 10, [{ text: 'CQ DE W1AW W1AW K', hz: 650, wpm: 25, amp: 0.2 }], 0.02, 3);
    const { spots } = run(fs, audio);
    expect(spots.map((s) => s.call)).toContain('W1AW');
  });

  it('sinal fraco (~1 dB em 2,5 kHz) e rápido (35 PPM)', () => {
    const fs = 48000;
    const weak = run(fs, synth(fs, 16, [{ text: 'CQ CQ DE PR8EP PR8EP K', hz: 800, wpm: 20, amp: 0.015 }], 0.03, 5));
    expect(weak.spots.map((s) => s.call)).toContain('PR8EP');
    const fast = run(fs, synth(fs, 10, [{ text: 'CQ CQ DE PR8EP PR8EP K', hz: 800, wpm: 35, amp: 0.03 }], 0.03, 5));
    const ch = fast.sk.info()[0];
    expect(ch.wpm).toBeGreaterThanOrEqual(33);
    expect(ch.wpm).toBeLessThanOrEqual(37);
    expect(ch.text).toContain('DE PR8EP PR8EP K');
  });

  it('dois sinais a 120 Hz um do outro', () => {
    const fs = 48000;
    const { spots } = run(fs, synth(fs, 14, [
      { text: 'CQ CQ DE EA8ZZ EA8ZZ K', hz: 700, wpm: 24, amp: 0.1 },
      { text: 'CQ CQ DE VK2ABC VK2ABC K', hz: 820, wpm: 20, amp: 0.06, start: 0.9 },
    ], 0.02, 9));
    const calls = spots.map((s) => s.call);
    expect(calls).toContain('EA8ZZ');
    expect(calls).toContain('VK2ABC');
  });

  it('só ruído não inventa indicativo', () => {
    const fs = 48000;
    const { spots } = run(fs, synth(fs, 15, [], 0.05, 11));
    expect(spots).toEqual([]);
  });
});
