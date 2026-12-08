/** Consulta o QRZ.com/HamQTH quando o indicativo para de mudar e preenche nome, QTH e grid. */
import { app } from './app.svelte';
import { lookup } from './net.svelte';

/** Chamar na criação de um componente (usa $effect). */
export function autoLookup() {
  let qTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const c = app.draft.call.length >= 2 ? app.draft.call : '';
    clearTimeout(qTimer);
    if (!lookup.active || c.length < 3) {
      lookup.data = undefined;
      lookup.error = '';
      return;
    }
    qTimer = setTimeout(async () => {
      const d = await lookup.lookup(c);
      if (!d || !lookup.cfg.fill || app.draft.call !== c) return;
      if (!app.draft.name && d.name) app.draft.name = d.name.split(' ')[0];
      if (!app.draft.qth && d.qth) app.draft.qth = d.qth;
      if (!app.draft.grid && d.grid) app.draft.grid = d.grid;
    }, 600);
  });
}
