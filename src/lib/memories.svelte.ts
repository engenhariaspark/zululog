/** Memórias de frequência: rodadas, balizas, redes. Um clique e o rádio vai para lá. */
import { bandOf } from './bands';

export interface Memory {
  id: string;
  name: string;
  mhz: number;
  mode: string;
  /** Pasta: "Rodadas", "Balizas"… Vazio = sem pasta. */
  group: string;
  note: string;
}

/** "7,100", "7.100" e "7100" (kHz) são 7,1 MHz. Só vale o que um rádio alcança (0,1 a 250000 MHz). */
export function memFreq(text: string): number | undefined {
  const s = text.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(s)) return undefined;
  const n = Number(s);
  if (n < 0.1 || n > 250_000) return undefined;
  // em kHz, se assim cai numa banda (ou é onda curta) e em MHz não
  if (!bandOf(n) && n >= 1000 && (bandOf(n / 1000) || n < 30_000)) return Math.round(n * 1000) / 1e6;
  return n;
}

/** Por pasta (sem pasta no fim) e, dentro dela, pela frequência. */
export function grouped(list: Memory[]): [string, Memory[]][] {
  const by = new Map<string, Memory[]>();
  for (const m of [...list].sort((a, b) => a.mhz - b.mhz)) by.set(m.group, [...(by.get(m.group) ?? []), m]);
  return [...by].sort(([a], [b]) => Number(!a) - Number(!b) || a.localeCompare(b));
}

const KEY = 'zululog.memorias';
function load(): Memory[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((m) => m && typeof m.id === 'string' && m.mhz > 0).map((m) => ({ ...m, name: String(m.name ?? ''), mode: String(m.mode ?? 'SSB'), group: String(m.group ?? ''), note: String(m.note ?? '') })) : [];
  } catch {
    return [];
  }
}

class Memories {
  list = $state<Memory[]>(load());

  /** Grava a nova, ou a que tem o mesmo id no lugar dela. */
  put(m: Memory) {
    this.list = this.list.some((x) => x.id === m.id) ? this.list.map((x) => (x.id === m.id ? m : x)) : [...this.list, m];
    this.save();
  }
  remove(id: string) {
    this.list = this.list.filter((x) => x.id !== id);
    this.save();
  }
  private save() {
    localStorage.setItem(KEY, JSON.stringify(this.list));
  }
}

export const memories = new Memories();
