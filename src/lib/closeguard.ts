/** Pergunta antes de fechar com QSO não gravado (0.43.0). Só fica ligada enquanto há o que perder: sem QSO na tela, fechar é direto. */
import { ask } from './ask.svelte';
import { t } from './i18n';
import { isTauri } from './store';

export const closeText = (calls: string[]) =>
  calls.length === 1
    ? t('O QSO com {0} ainda não foi gravado. Fechar o ZuluLog mesmo assim?', calls[0])
    : t('{0} QSOs ainda não foram gravados: {1}. Fechar o ZuluLog mesmo assim?', calls.length, calls.join(', '));

const leaveText = (calls: string[]) =>
  calls.length === 1
    ? t('O QSO com {0} ainda não foi gravado e vai se perder. Continuar mesmo assim?', calls[0])
    : t('{0} QSOs ainda não foram gravados e vão se perder: {1}. Continuar mesmo assim?', calls.length, calls.join(', '));

/**
 * Trocar de log ou de idioma, voltar um backup e atualizar recarregam o programa: passam por aqui antes (0.43.1).
 * `calls` é lida depois de `settled`: o que não gravou volta para a entrada e entra na conta.
 */
export async function mayLeave(calls: () => string[], settled: () => Promise<void>): Promise<boolean> {
  await settled();
  const list = calls();
  return !list.length || ask(leaveText(list), true);
}

/** Liga a pergunta; a função devolvida desliga. `calls` é lida na hora de fechar, depois de esperar o que está sendo gravado. */
export function guardClose(calls: () => string[], settled: () => Promise<void> = async () => {}): () => void {
  if (!isTauri()) return () => {};
  let off: (() => void) | undefined;
  let dead = false;
  void (async () => {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      if (dead) return;
      const un = await getCurrentWindow().onCloseRequested(async (e) => {
        await settled();
        const list = calls();
        if (list.length && !(await ask(closeText(list), true))) e.preventDefault();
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
