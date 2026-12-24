/** Bloco de notas da estação: texto livre, guardado a cada letra. */
import { app } from './app.svelte';
import { cleanFreq } from './notecalls';

const KEY = 'zululog.notas';

function load(): string {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
}

class Notes {
  open = $state(false);
  text = $state(load());
  /** o Windows não deixou guardar: o operador precisa saber, senão perde ao fechar */
  failed = $state(false);

  set(text: string) {
    this.text = text;
    try {
      localStorage.setItem(KEY, text);
      this.failed = false;
    } catch {
      this.failed = true;
    }
  }

  /** "13:52z 14.025 CW ": a hora UTC, e a frequência e o modo da entrada, que seguem o rádio. */
  stamp(now = new Date()): string {
    return [now.toISOString().slice(11, 16) + 'z', cleanFreq(app.draft.freq), app.draft.mode].filter(Boolean).join(' ') + ' ';
  }
}

export const notes = new Notes();
