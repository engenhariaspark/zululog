import { describe, expect, it } from 'vitest';
import { CwDecoder, MorseTimer, asCall, findCalls, rfFreqHz, type CwSpot } from './cwdecode';
import { cer, keying, rng, simulate, type SimBand, type SimStation } from './cwsim';

/** decodifica o áudio em pedaços, como vem da placa de som; junta o texto de cada canal pela frequência */
function run(fs: number, audio: Float32Array, opts = {}) {
  const sk = new CwDecoder(fs, opts);
  const spots: CwSpot[] = [];
  const ev: { hz: number; s: string }[] = [];
  sk.onSpot = (s) => spots.push(s);
  sk.onText = (_id, hz, s) => ev.push({ hz, s });
  for (let i = 0; i < audio.length; i += 1024) sk.feed(audio.subarray(i, i + 1024));
  sk.feed(new Float32Array(fs * 2));
  const textAt = (hz: number) => ev.filter((e) => Math.abs(e.hz - hz) < 35).map((e) => e.s).join('');
  const all = ev.map((e) => e.s).join('');
  return { sk, spots, textAt, all };
}

function band(fs: number, secs: number, stations: SimStation[], extra: Partial<SimBand> = {}, seed = 1) {
  return simulate({ fs, secs, stations, seed, ...extra });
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
    expect(findCalls('CQ CQ DE PY2XB PY2X').map((h) => h.call)).toEqual(['PY2XB']);
  });
});

describe('MorseTimer (tempos → letras)', () => {
  const feed = (st: SimStation, seed = 3) => {
    const k = keying(st, rng(seed));
    const m = new MorseTimer();
    for (let i = 0; i < k.length; i++) {
      m.mark(k[i][1] - k[i][0]);
      if (i + 1 < k.length) m.space(k[i + 1][0] - k[i][1]);
    }
    m.idle(3);
    return m;
  };
  const text = 'CQ CQ DE PR8EP PR8EP K PY2XB DE PR8EP R TNX FER CALL UR RST 599 599 NAME ED ED QTH BACABAL HW?';

  it('manipulador eletrônico: texto exato e a velocidade certa', () => {
    const m = feed({ text, hz: 700, wpm: 28, snrDb: 20 });
    expect(m.out.trim()).toBe(text);
    expect(Math.round(m.wpm)).toBeGreaterThanOrEqual(26);
    expect(Math.round(m.wpm)).toBeLessThanOrEqual(30);
  });

  it('mão torta e bug de traço comprido', () => {
    expect(cer(text, feed({ text, hz: 700, wpm: 18, snrDb: 20, hand: 0.7, dashRatio: 3.4 }).out)).toBeLessThan(0.04);
    expect(cer(text, feed({ text, hz: 700, wpm: 22, snrDb: 20, hand: 0.5, dashRatio: 4.2 }).out)).toBeLessThan(0.03);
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

describe('CwDecoder (áudio do rádio simulado)', () => {
  const fs = 48000;
  const CQ = 'CQ CQ DE PR8EP PR8EP K';

  it('sinal limpo: texto inteiro, velocidade e spot', () => {
    const { sk, spots, textAt } = run(fs, band(fs, 15, [{ text: CQ, hz: 700, wpm: 22, snrDb: 20, start: 1 }]));
    expect(cer(CQ, textAt(700))).toBeLessThan(0.05);
    const ch = sk.info().find((c) => Math.abs(c.hz - 700) < 20)!;
    expect(ch.wpm).toBeGreaterThanOrEqual(20);
    expect(ch.wpm).toBeLessThanOrEqual(24);
    expect(spots.map((s) => s.call)).toContain('PR8EP');
    expect(spots.find((s) => s.call === 'PR8EP')!.cq).toBe(true);
  });

  it('44,1 kHz também funciona', () => {
    const { spots } = run(44100, band(44100, 10, [{ text: 'CQ DE W1AW W1AW K', hz: 650, wpm: 25, snrDb: 15 }], {}, 3));
    expect(spots.map((s) => s.call)).toContain('W1AW');
  });

  it('sinal fraco (2 dB em 500 Hz) e rápido (38 PPM)', () => {
    const weak = run(fs, band(fs, 14, [{ text: CQ, hz: 800, wpm: 20, snrDb: 2 }], {}, 5));
    expect(cer(CQ, weak.textAt(800))).toBeLessThan(0.1);
    const fast = run(fs, band(fs, 8, [{ text: CQ, hz: 800, wpm: 38, snrDb: 12 }], {}, 5));
    expect(cer(CQ, fast.textAt(800))).toBeLessThan(0.1);
    const ch = fast.sk.info()[0];
    expect(ch.wpm).toBeGreaterThanOrEqual(35);
    expect(ch.wpm).toBeLessThanOrEqual(41);
  });

  it('vários sinais, com AGC, estalos e uma portadora parada', () => {
    const sigs: SimStation[] = [
      { text: 'CQ TEST K3LR K3LR TEST', hz: 520, wpm: 30, snrDb: 15 },
      { text: 'CQ CQ DE PY2XB PY2XB K', hz: 900, wpm: 18, snrDb: 6, start: 1.1 },
      { text: 'TEST DL1ABC DL1ABC', hz: 1350, wpm: 26, snrDb: 12, start: 0.6 },
      { text: 'CQ DE JA1XYZ JA1XYZ K', hz: 1900, wpm: 24, snrDb: 8, start: 2, hand: 0.4 },
    ];
    const { spots, textAt, sk } = run(fs, band(fs, 19, sigs, { agc: true, qrn: 0.5, carriers: [[2300, 15]] }, 7));
    const calls = spots.map((s) => s.call);
    // nada de indicativo pela metade (lido enquanto a palavra chegava)
    expect([...new Set(calls)].sort(), JSON.stringify(sk.info().map((c) => [Math.round(c.hz), c.text]))).toEqual(['DL1ABC', 'JA1XYZ', 'K3LR', 'PY2XB']);
    for (const s of sigs) {
      expect(cer(s.text, textAt(s.hz)), `${s.hz}: ${textAt(s.hz)}`).toBeLessThan(0.1);
      const call = s.text.match(/[A-Z]+[0-9][A-Z]+/)![0];
      expect(Math.abs(spots.find((x) => x.call === call)!.hz - s.hz)).toBeLessThan(25);
    }
    // a portadora não vira canal
    expect(sk.info().some((c) => Math.abs(c.hz - 2300) < 40)).toBe(false);
  });

  it('dois sinais a 120 Hz um do outro', () => {
    const { spots } = run(fs, band(fs, 14, [
      { text: 'CQ CQ DE EA8ZZ EA8ZZ K', hz: 700, wpm: 24, snrDb: 15 },
      { text: 'CQ CQ DE VK2ABC VK2ABC K', hz: 820, wpm: 20, snrDb: 10, start: 0.9 },
    ], {}, 9));
    const calls = spots.map((s) => s.call);
    expect(calls).toContain('EA8ZZ');
    expect(calls).toContain('VK2ABC');
  });

  it('mão torta com QSB e estalos', () => {
    const t = 'CQ CQ DE PY7ABC PY7ABC K PY7ABC DE PR8EP TNX UR RST 579 579';
    const { textAt } = run(fs, band(fs, 52, [{ text: t, hz: 650, wpm: 18, snrDb: 15, hand: 0.6, qsb: 0.5, qsbHz: 0.3 }], { qrn: 2 }, 11));
    expect(cer(t, textAt(650)), textAt(650)).toBeLessThan(0.12);
  });

  it('só ruído não inventa nada: faixa larga, filtro de CW de 500 Hz + AGC, estalos + portadora', () => {
    for (const extra of [{}, { agc: true, filter: [450, 950] as [number, number] }, { qrn: 3, carriers: [[1000, 20]] as [number, number][] }]) {
      const { spots, all } = run(fs, band(fs, 30, [], extra, 11));
      expect(spots, JSON.stringify(extra)).toEqual([]);
      expect(all.replace(/\s/g, ''), JSON.stringify(extra)).toBe('');
    }
  });

  it('áudio mudo no meio (rádio transmitindo) não vira lixo', () => {
    const a = band(fs, 20, [{ text: 'CQ CQ DE PR8EP PR8EP K', hz: 700, wpm: 25, snrDb: 15 }], {}, 13);
    // 3 s de silêncio absoluto a partir de 9 s, e o ruído volta
    a.fill(0, 9 * fs, 12 * fs);
    const { all } = run(fs, a);
    expect(all.replace(/\s/g, '').length).toBeLessThan('CQCQDEPR8EPPR8EPK'.length + 3);
  });
});
