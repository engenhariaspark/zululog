/** Menu Utilitários: qual ferramenta está aberta e atalhos para as que já são abas. */
import { app } from './app.svelte';
import { notes } from './notes.svelte';
import { isTauri } from './store';

export type ToolId = 'qsomgr' | 'check' | 'stats' | 'falta' | 'lazylog' | 'logprint' | 'awardrep' | 'net' | 'psk' | 'web' | 'cw' | 'mem' | 'agenda' | 'farois' | 'clock' | 'manut' | 'help' | 'about';
export type MenuId = ToolId | 'qsl' | 'awards' | 'labels' | 'card' | 'qslprint' | 'kml' | 'notas';

class Tools {
  open = $state<ToolId | null>(null);
  /** pedido para o QSL Manager abrir numa aba (e o papel em etiquetas/cartão) */
  qslReq = $state<{ tab: 'papel' | 'resumo'; paper?: 'etiquetas' | 'cartao'; n: number } | null>(null);

  run(id: MenuId) {
    switch (id) {
      case 'kml':
        return void import('./app.svelte').then(({ app }) => app.exportKml());
      case 'notas':
        return void (notes.open = true);
      case 'qsl':
        return this.showQsl('resumo');
      case 'labels':
        return this.showQsl('papel', 'etiquetas');
      case 'card':
      case 'qslprint':
        return this.showQsl('papel', id === 'card' ? 'cartao' : undefined);
      case 'awards':
        return app.layout === 'classica' ? app.setBottom('diplomas') : app.setView('diplomas');
      case 'falta':
        if (app.layout === 'classica') return app.setBottom('falta');
        this.open = 'falta';
        return;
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
    const { invoke } = await import('./native');
    await invoke('abrir_janela', { label: 'relogio', title: 'Papa Yankee Logger — UTC', width: 420, height: 190, alwaysOnTop: true });
  }
}

export const tools = new Tools();
