/**
 * Bancada do decodificador de CW: cenários de faixa realistas (cwsim.ts) e o erro de caracteres
 * de cada um. Não entra na bateria normal (demora): rode com
 *   CWBENCH=1 npx vitest run src/lib/cwbench.test.ts
 */
// @ts-ignore -- só roda no Node (vitest); o projeto não tem os tipos do Node
import { appendFileSync } from 'node:fs';
import { describe, it } from 'vitest';
import { duration } from './cw';
import { CwDecoder } from './cwdecode';
import { cer, qsoText, rng, simulate, type SimBand, type SimStation } from './cwsim';

export interface Scenario {
  name: string;
  band: Omit<SimBand, 'secs' | 'fs'>;
  /** segundos extra só de ruído no fim */
  tail?: number;
}

function station(seed: number, s: Partial<SimStation> & { hz: number; wpm: number; snrDb: number }, parts = 2): SimStation {
  const r = rng(seed);
  const text = Array.from({ length: parts }, () => qsoText(r)).join(' ');
  return { start: 0.5, ...s, text };
}

export const SCENARIOS: Scenario[] = [
  { name: 'limpo 25 PPM 20 dB', band: { stations: [station(1, { hz: 700, wpm: 25, snrDb: 20 })] } },
  { name: '10 dB 25 PPM', band: { stations: [station(2, { hz: 650, wpm: 25, snrDb: 10 })] } },
  { name: '5 dB 20 PPM', band: { stations: [station(3, { hz: 800, wpm: 20, snrDb: 5 })] } },
  { name: '2 dB 18 PPM', band: { stations: [station(4, { hz: 750, wpm: 18, snrDb: 2 })] } },
  { name: 'mão torta 18 PPM 15 dB', band: { stations: [station(5, { hz: 700, wpm: 18, snrDb: 15, hand: 0.7, dashRatio: 3.4 })] } },
  { name: 'bug traço longo 22 PPM 12 dB', band: { stations: [station(6, { hz: 600, wpm: 22, snrDb: 12, hand: 0.5, dashRatio: 4.2 })] } },
  { name: 'rápido 38 PPM 15 dB', band: { stations: [station(7, { hz: 900, wpm: 38, snrDb: 15 }, 3)] } },
  { name: 'QSB fundo 10 dB', band: { stations: [station(8, { hz: 700, wpm: 24, snrDb: 10, qsb: 0.9, qsbHz: 0.25 })] } },
  { name: 'AGC + filtro 500 Hz, forte', band: { stations: [station(9, { hz: 700, wpm: 26, snrDb: 25 })], agc: true, filter: [450, 950] } },
  { name: 'QRN 3/s 12 dB', band: { stations: [station(10, { hz: 700, wpm: 22, snrDb: 12 })], qrn: 3 } },
  {
    name: 'concurso: 6 sinais + AGC',
    band: {
      agc: true,
      qrn: 0.5,
      carriers: [[2400, 15]],
      stations: [
        station(11, { hz: 450, wpm: 32, snrDb: 18 }, 3),
        station(12, { hz: 620, wpm: 26, snrDb: 8, start: 1.3 }),
        station(13, { hz: 900, wpm: 22, snrDb: 14, hand: 0.4, start: 0.9 }),
        station(14, { hz: 1150, wpm: 28, snrDb: 4, start: 2 }),
        station(15, { hz: 1500, wpm: 20, snrDb: 25, qsb: 0.6 }),
        station(16, { hz: 1900, wpm: 35, snrDb: 12, driftHz: 25 }, 3),
      ],
    },
  },
  {
    name: 'concurso: 6 sinais, AGC lento',
    band: {
      
      qrn: 0.5,
      carriers: [[2400, 15]],
      stations: [
        station(11, { hz: 450, wpm: 32, snrDb: 18 }, 3),
        station(12, { hz: 620, wpm: 26, snrDb: 8, start: 1.3 }),
        station(13, { hz: 900, wpm: 22, snrDb: 14, hand: 0.4, start: 0.9 }),
        station(14, { hz: 1150, wpm: 28, snrDb: 4, start: 2 }),
        station(15, { hz: 1500, wpm: 20, snrDb: 25, qsb: 0.6 }),
        station(16, { hz: 1900, wpm: 35, snrDb: 12, driftHz: 25 }, 3),
      ],
    },
  },
];

/** Texto decodificado por estação (pela frequência), mais o que saiu longe de qualquer estação. */
export function decodeScenario(sc: Scenario, fs = 48000, make = (fs: number) => new CwDecoder(fs) as AnyDecoder) {
  const secs = Math.max(...sc.band.stations.map((s) => (s.start ?? 0.5) + duration(s.text, s.wpm, s.wpm) * 1.35), 5) + 2 + (sc.tail ?? 0);
  const audio = simulate({ ...sc.band, fs, secs, seed: Number(process.env.CWSEED ?? 99) });
  const dec = make(fs);
  const ev: { hz: number; s: string }[] = [];
  hook(dec, (hz, s) => ev.push({ hz, s }));
  for (let i = 0; i < audio.length; i += 1024) {
    dec.feed(audio.subarray(i, i + 1024));
    hook(dec, (hz, s) => ev.push({ hz, s }));
  }
  dec.feed(new Float32Array(fs * 2));
  const per = sc.band.stations.map((st) => ev.filter((e) => Math.abs(e.hz - st.hz - (st.driftHz ?? 0) / 2) < 35).map((e) => e.s).join(''));
  const stray = ev.filter((e) => !sc.band.stations.some((st) => Math.abs(e.hz - st.hz - (st.driftHz ?? 0) / 2) < 35)).map((e) => e.s).join('');
  return { per, stray, secs, dec };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyDecoder = any;
declare const process: { env: Record<string, string | undefined> };

/** liga o aviso de texto novo (o decodificador novo tem onText; o antigo, por canal) */
function hook(dec: AnyDecoder, cb: (hz: number, s: string) => void) {
  if ('onText' in dec) {
    dec.onText ??= (_id: number, hz: number, s: string) => cb(hz, s);
    return;
  }
  for (const c of dec.channels) if (!c.timer.onText) c.timer.onText = (s: string) => cb(c.hz, s);
}

export function runBench(make?: (fs: number) => AnyDecoder, label = 'novo') {
  const lines: string[] = [`== ${label}`];
  let sum = 0;
  let n = 0;
  for (const sc of SCENARIOS) {
    const { per, stray } = decodeScenario(sc, 48000, make);
    const c = sc.band.stations.map((st, i) => cer(st.text, per[i]));
    sum += c.reduce((a, b) => a + b, 0);
    n += c.length;
    lines.push(`${sc.name.padEnd(30)} CER ${c.map((x) => (x * 100).toFixed(0).padStart(3) + '%').join(' ')}  lixo ${stray.replace(/\s/g, '').length}`);
  }
  // só ruído: quantas letras inventa por minuto
  for (const [name, band] of [
    ['só ruído (largo)', {}],
    ['só ruído + AGC + filtro 500 Hz', { agc: true, filter: [450, 950] as [number, number] }],
    ['só ruído + QRN + portadora', { qrn: 2, carriers: [[1000, 20]] as [number, number][] }],
  ] as const) {
    const fs = 48000;
    const audio = simulate({ ...band, stations: [], fs, secs: 60, seed: 5 });
    const dec = make ? make(fs) : new CwDecoder(fs);
    let junk = '';
    hook(dec, (_hz, s) => (junk += s));
    for (let i = 0; i < audio.length; i += 1024) {
      dec.feed(audio.subarray(i, i + 1024));
      hook(dec, (_hz, s) => (junk += s));
    }
    lines.push(`${name.padEnd(30)} letras inventadas/min: ${junk.replace(/\s/g, '').length}`);
  }
  lines.push(`CER médio: ${((sum / n) * 100).toFixed(1)}%`);
  return lines.join('\n');
}

const OUT = process.env.CWBENCH_OUT ?? 'cwbench-saida.txt';

describe.skipIf(!process.env.CWBENCH)('bancada CW', () => {
  it('decodificador', () => {
    appendFileSync(OUT, runBench() + "\n");
  }, 600_000);
  it.skipIf(!process.env.CWDEBUG)('mostra o texto de um cenário', () => {
    for (const sc of SCENARIOS.filter((x) => x.name.includes(process.env.CWDEBUG!))) {
      const { per, stray, dec } = decodeScenario(sc);
      const lines = [`== ${sc.name}`];
      sc.band.stations.forEach((st, i) => lines.push(`ref ${st.hz}: ${st.text}`, `dec ${st.hz}: ${per[i]}`));
      lines.push(`lixo: ${stray.slice(0, 300)}`);
      lines.push('canais: ' + JSON.stringify(dec.info().map((c: { hz: number; wpm: number; snr: number }) => [Math.round(c.hz), c.wpm, c.snr])));
      appendFileSync(OUT, lines.join('\n') + '\n');
    }
  }, 600_000);
});
