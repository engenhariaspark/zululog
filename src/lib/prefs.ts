/**
 * Preferências do operador: bandas e modos que ele usa, limpar o QSO ao girar o VFO
 * e a tecla de PTT. Só regras puras aqui; o estado fica em prefs.svelte.ts.
 */

export interface Prefs {
  /** Bandas que aparecem na lista do QSO; vazio = todas. */
  bands: string[];
  /** Modos que aparecem na lista do QSO; vazio = todos. */
  modes: string[];
  /** O cluster mostra só spots das bandas preferidas. */
  clusterBands: boolean;
  /** Indicativo digitado e não gravado sai quando o rádio anda mais que `qsyKHz`. */
  clearOnQsy: boolean;
  qsyKHz: number;
  /** Tecla que transmite (segurar = TX). Vazio = desligado. */
  pttKey: string;
  /** Apertar uma vez liga, outra vez desliga. */
  pttToggle: boolean;
}

export const DEFAULT_PREFS: Prefs = { bands: [], modes: [], clusterBands: false, clearOnQsy: false, qsyKHz: 10, pttKey: '', pttToggle: false };

/** Transmissão pela tecla nunca fica presa: corta sozinha depois disto. */
export const PTT_MAX_MS = 180_000;

export function parsePrefs(raw: string | null): Prefs {
  try {
    const p = raw ? JSON.parse(raw) : {};
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    const khz = Number(p.qsyKHz);
    return {
      bands: list(p.bands),
      modes: list(p.modes),
      clusterBands: p.clusterBands === true,
      clearOnQsy: p.clearOnQsy === true,
      qsyKHz: Number.isFinite(khz) && khz >= 1 ? Math.min(khz, 1000) : 10,
      pttKey: typeof p.pttKey === 'string' ? p.pttKey : '',
      pttToggle: p.pttToggle === true,
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

/**
 * O que aparece numa lista (bandas ou modos): só as preferidas, na ordem original,
 * mais a que está em uso agora (vinda do rádio, de um spot ou de um QSO antigo) para nunca sumir.
 */
export function shown<T>(all: T[], key: (x: T) => string, pref: string[], current = ''): T[] {
  if (!pref.length) return all;
  const keep = new Set(pref);
  if (current) keep.add(current);
  const out = all.filter((x) => keep.has(key(x)));
  return out.length ? out : all;
}

/** O rádio andou o bastante para o indicativo digitado não ser mais o daquela frequência? */
export function qsyTooFar(fromHz: number, toHz: number, khz: number): boolean {
  if (!fromHz || !toHz) return false;
  return Math.abs(toHz - fromHz) > khz * 1000;
}

/** Nome da tecla para mostrar e comparar: "\\", "F12", "Pause", "ScrollLock"… */
export function keyName(e: Pick<KeyboardEvent, 'key' | 'code'>): string {
  if (e.key === ' ' || e.code === 'Space') return 'Space';
  if (/^Numpad/.test(e.code)) return e.code;
  return e.key.length === 1 ? e.key.toUpperCase() : e.key;
}

/** Teclas que não podem virar PTT: atrapalhariam digitar o QSO. */
export function pttKeyAllowed(name: string): boolean {
  if (!name) return false;
  if (/^[A-Z0-9]$/.test(name)) return false;
  return !['Enter', 'Tab', 'Escape', 'Backspace', 'Delete', 'Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'CapsLock', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', '/', '.', ',', '-'].includes(name);
}
