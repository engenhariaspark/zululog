/** Menu Utilitários: qual ferramenta está aberta e atalhos para as que já são abas. */
import { app } from './app.svelte';
import { isTauri } from './store';

export type ToolId = 'qsomgr' | 'lazylog' | 'logprint' | 'awardrep' | 'net' | 'web' | 'cw' | 'clock' | 'help';
export type MenuId = ToolId | 'qsl' | 'awards' | 'labels' | 'card' | 'qslprint';

class Tools {
  open = $state<ToolId | null>(null);
  /** pedido para o QSL Manager abrir numa aba (e o papel em etiquetas/cartão) */
  qslReq = $state<{ tab: 'papel' | 'resumo'; paper?: 'etiquetas' | 'cartao'; n: number } | null>(null);

  run(id: MenuId) {
    switch (id) {
      case 'qsl':
        return this.showQsl('resumo');
      case 'labels':
        return this.showQsl('papel', 'etiquetas');
      case 'card':
      case 'qslprint':
        return this.showQsl('papel', id === 'card' ? 'cartao' : undefined);
      case 'awards':
        return app.layout === 'classica' ? app.setBottom('diplomas') : app.setView('diplomas');
      case 'clock':
        return void this.openClock();
      default:
        this.open = id;
    }
  }

  private showQsl(tab: 'papel' | 'resumo', paper?: 'etiquetas' | 'cartao') {
    this.qslReq = { tab, paper, n: (this.qslReq?.n ?? 0) + 1 };
    if (app.layout === 'classica') app.setBottom('qsl');
    else app.setView('qsl');
  }

  /** Relógio UTC numa janelinha sempre por cima (no navegador, dentro da tela). */
  private async openClock() {
    if (!isTauri()) {
      this.open = 'clock';
      return;
    }
    const { WebviewWindow } = await import('@tauri-apps/api/webviewWindow');
    const old = await WebviewWindow.getByLabel('relogio');
    if (old) {
      await old.setFocus().catch(() => undefined);
      return;
    }
    new WebviewWindow('relogio', {
      url: 'index.html#relogio',
      title: 'ZuluLog — UTC',
      width: 420,
      height: 190,
      alwaysOnTop: true,
      resizable: true,
      center: true,
    });
  }
}

export const tools = new Tools();
