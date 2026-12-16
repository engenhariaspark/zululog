/**
 * Treino de CW: código Morse, tempos pelo padrão PARIS (com espaçamento Farnsworth),
 * ordem de letras do método Koch e geração de exercícios (grupos, indicativos, QSO curto).
 */

export const MORSE: Record<string, string> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---',
  K: '-.-', L: '.-..', M: '--', N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-',
  U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-', '5': '.....', '6': '-....',
  '7': '--...', '8': '---..', '9': '----.',
  '.': '.-.-.-', ',': '--..--', '?': '..--..', '/': '-..-.', '=': '-...-', '+': '.-.-.',
};

/** Ordem do método Koch (a mesma do LCWO). */
export const KOCH = 'KMURESNAPTLWI.JZ=FOY,VG5/Q92H38B?47C1D60X'.split('');

/** O texto como sai em Morse: sem acento e sem os caracteres que não têm código (os espaços ficam). */
export function morseText(text: string): string {
  return [...text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()].filter((c) => MORSE[c] || /\s/.test(c)).join('');
}

/** Configuração do treino guardada → só os campos dele, do tipo certo (a chave antiga era a do manipulador). */
export function trainerSettings<T extends Record<string, unknown>>(def: T, saved: string | null): T {
  let v: Record<string, unknown> = {};
  try {
    v = (JSON.parse(saved ?? 'null') as Record<string, unknown> | null) ?? {};
  } catch {
    /* começa do padrão */
  }
  return Object.fromEntries(Object.entries(def).map(([k, d]) => [k, typeof v[k] === typeof d ? v[k] : d])) as T;
}

/** Elementos com duração em "unidades": tom (true) ou silêncio (false). */
export interface Element {
  on: boolean;
  units: number;
}

/**
 * Texto → sequência de tons e silêncios. Entre sinais 1 unidade, entre letras 3, entre palavras 7.
 * Caracteres sem código são ignorados.
 */
export function toElements(text: string): Element[] {
  const out: Element[] = [];
  const words = morseText(text).trim().split(/\s+/).filter(Boolean);
  words.forEach((w, wi) => {
    const letters = [...w].filter((c) => MORSE[c]);
    letters.forEach((c, li) => {
      [...MORSE[c]].forEach((s, si) => {
        if (si) out.push({ on: false, units: 1 });
        out.push({ on: true, units: s === '.' ? 1 : 3 });
      });
      if (li < letters.length - 1) out.push({ on: false, units: 3 });
    });
    if (wi < words.length - 1 && letters.length) out.push({ on: false, units: 7 });
  });
  return out;
}

/**
 * Duração da unidade (s) para a velocidade do caractere `wpm` e a efetiva `eff` (Farnsworth).
 * Devolve a unidade dos sinais e a unidade "esticada" usada nos espaços entre letras e palavras.
 */
export function timing(wpm: number, eff: number): { dot: number; gap: number } {
  const dot = 1.2 / Math.max(5, wpm);
  const e = Math.min(eff || wpm, wpm);
  if (e >= wpm) return { dot, gap: dot };
  // fórmula do ARRL: PARIS tem 31 unidades de sinal e 19 de espaço
  const total = 60 / e - 31 * dot;
  return { dot, gap: total / 19 };
}

/** Duração total do texto em segundos. */
export function duration(text: string, wpm: number, eff: number): number {
  const { dot, gap } = timing(wpm, eff);
  return toElements(text).reduce((s, el) => s + el.units * (el.on || el.units === 1 ? dot : gap), 0);
}

type Rand = () => number;
const pick = <T>(a: T[], r: Rand) => a[Math.floor(r() * a.length)];

/** Grupos de `size` letras sorteadas entre as `n` primeiras do Koch. */
export function kochGroups(n: number, groups: number, size = 5, r: Rand = Math.random): string {
  const set = KOCH.slice(0, Math.max(2, Math.min(KOCH.length, n)));
  return Array.from({ length: groups }, () => Array.from({ length: size }, () => pick(set, r)).join('')).join(' ');
}

const PREFIXES = ['PY', 'PU', 'PP', 'PR', 'ZY', 'LU', 'CE', 'CX', 'K', 'W', 'N', 'VE', 'DL', 'F', 'G', 'EA', 'I', 'JA', 'VK', 'ZL', 'UA', 'SP', 'OK', 'HA', 'YO', 'LZ', 'OH', 'SM', 'ON', 'PA'];
const L = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Indicativo inventado com cara de verdadeiro (ou tirado do log, se vier a lista). */
export function randomCall(r: Rand = Math.random, fromLog: string[] = []): string {
  if (fromLog.length && r() < 0.6) return pick(fromLog, r);
  const suf = Array.from({ length: 1 + Math.floor(r() * 3) }, () => pick(L.split(''), r)).join('');
  return `${pick(PREFIXES, r)}${Math.floor(r() * 10)}${suf}`;
}

/** QSO curto de concurso/DX: "CQ TEST PY8ABC" / "PY2XX 5NN 15" / "TU". */
export function qsoDrill(my: string, r: Rand = Math.random, fromLog: string[] = []): string {
  const dx = randomCall(r, fromLog);
  const rst = pick(['5NN', '599', '579', '559'], r);
  const z = String(1 + Math.floor(r() * 40)).padStart(2, '0');
  return pick(
    [
      `CQ CQ DE ${dx} ${dx} K`,
      `${my} DE ${dx} ${rst} ${z} BK`,
      `${dx} ${rst} TU`,
      `R ${rst} ${z} 73 ${my} DE ${dx} SK`,
      `QRZ? ${dx}`,
    ],
    r,
  );
}

/**
 * Compara o que foi tocado com o que o aluno escreveu, letra a letra (sem contar espaços).
 * Usa a distância de edição para não punir duas vezes uma letra pulada.
 */
export function score(sent: string, typed: string): { right: number; total: number; pct: number } {
  const a = morseText(sent).replace(/\s+/g, '');
  const b = morseText(typed).replace(/\s+/g, '');
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++)
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  const errors = dp[a.length][b.length];
  const right = Math.max(0, a.length - errors);
  return { right, total: a.length, pct: a.length ? Math.round((right / a.length) * 100) : 0 };
}

/**
 * Toca o texto no WebAudio. Devolve uma função para parar.
 * O envelope de 5 ms tira o estalo no começo e no fim de cada sinal.
 */
export function play(ctx: AudioContext, text: string, wpm: number, eff: number, hz: number, vol = 0.4, onEnd?: () => void): () => void {
  const { dot, gap } = timing(wpm, eff);
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.frequency.value = hz;
  osc.type = 'sine';
  g.gain.value = 0;
  osc.connect(g).connect(ctx.destination);
  let t = ctx.currentTime + 0.15;
  const ramp = 0.005;
  for (const el of toElements(text)) {
    const d = el.units * (el.on || el.units === 1 ? dot : gap);
    if (el.on) {
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(vol, t + ramp);
      g.gain.setValueAtTime(vol, t + d - ramp);
      g.gain.linearRampToValueAtTime(0, t + d);
    }
    t += d;
  }
  osc.start();
  osc.stop(t + 0.05);
  let stopped = false;
  osc.onended = () => {
    if (!stopped) onEnd?.();
  };
  return () => {
    stopped = true;
    try {
      g.gain.cancelScheduledValues(ctx.currentTime);
      g.gain.setValueAtTime(0, ctx.currentTime);
      osc.stop();
    } catch {
      /* já parou */
    }
  };
}
