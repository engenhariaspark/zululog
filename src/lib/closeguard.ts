/** Pergunta antes de fechar com QSO não gravado (0.43.0). Só fica ligada enquanto há o que perder: sem QSO na tela, fechar é direto. */
import { ask } from './ask.svelte';
import { t } from './i18n';
import { isTauri } from './store';

export const closeText = (calls: string[]) =>
  calls.length === 1
    ? t('O QSO com {0} ainda não foi gravado. Fechar o Papa Yankee Logger mesmo assim?', calls[0])
    : t('{0} QSOs ainda não foram gravados: {1}. Fechar o Papa Yankee Logger mesmo assim?', calls.length, calls.join(', '));

const leaveText = (calls: string[]) =>
  calls.length === 1
    ? t('O QSO com {0} ainda não foi gravado e vai se perder. Continuar mesmo assim?', calls[0])
    : t('{0} QSOs ainda não foram gravados e vão se perder: {1}. Continuar mesmo assim?', calls.length, calls.join(', '));

/**
 * Espera gravar e pergunta. O "sim" vale só para os QSOs que estavam na pergunta: se chegou outro com ela aberta, pergunta
 * de novo (0.48.6). `ids`: um nome para cada QSO; `agreed`: os que já foram aceitos, e recebe os novos.
 */
async function agree(text: (calls: string[]) => string, calls: () => string[], settled: () => Promise<void>, ids: () => string[], agreed: Set<string>): Promise<boolean> {
  const open = () => calls().length > 0 && ids().some((x) => !agreed.has(x));
  do {
    await settled();
    if (!open()) return true;
    const shown = ids();
    if (!(await ask(text(calls()), true))) return false;
    for (const x of shown) agreed.add(x);
  } while (open());
  return true;
}

/**
 * Trocar de log ou de idioma, voltar um backup e atualizar recarregam o programa: passam por aqui antes (0.43.1).
 * `calls` é lida depois de `settled`: o que não gravou volta para a entrada e entra na conta.
 */
export function mayLeave(calls: () => string[], settled: () => Promise<void>, ids: () => string[] = calls, agreed = new Set<string>()): Promise<boolean> {
  return agree(leaveText, calls, settled, ids, agreed);
}

/** Liga a pergunta; a função devolvida desliga. `calls` é lida na hora de fechar, depois de esperar o que está sendo gravado. */
export function guardClose(calls: () => string[], settled: () => Promise<void> = async () => {}, ids: () => string[] = calls): () => void {
  if (!isTauri()) return () => {};
  let off: (() => void) | undefined;
  let dead = false;
  void (async () => {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      if (dead) return;
      const un = await getCurrentWindow().onCloseRequested(async (e) => {
        if (!(await agree(closeText, calls, settled, ids, new Set()))) e.preventDefault();
      });
      if (dead) un();
      else off = un;
    } catch {
      // sem a pergunta, a janela fecha como sempre fechou
    }
  })();
  return () => {
    dead = true;
    off?.();
  };
}
