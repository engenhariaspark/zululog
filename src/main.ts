import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { showPrintPage } from './lib/qslprint';
import { LOCALE } from './lib/i18n';
import UtcClock from './components/UtcClock.svelte';

// a janela de impressão (QSL Manager) e a do relógio UTC usam o mesmo programa, só com a sua página
// Qual janela é esta: pelo nome (label) que o Tauri dá a ela. O "#imprimir" do endereço às
// vezes não chega (o WebView2 perde o fragmento) e aí a janela abria o programa inteiro.
function windowLabel(): string {
  // marcada pelo Rust antes de qualquer script (janelas.rs)
  const marked = (window as unknown as { __ZULU_JANELA__?: string }).__ZULU_JANELA__;
  if (marked) return marked;
  try {
    const meta = (window as unknown as { __TAURI_INTERNALS__?: { metadata?: { currentWindow?: { label?: string } } } }).__TAURI_INTERNALS__;
    const label = meta?.metadata?.currentWindow?.label;
    if (label) return label;
  } catch {
    /* fora do Tauri */
  }
  return location.hash.replace(/^#/, '') || 'main';
}

// leitor de tela, hifenização e corretor seguem o idioma escolhido, não o do index.html
document.documentElement.lang = LOCALE;

const which = windowLabel();
const target = document.getElementById('app')!;
const app =
  which === 'imprimir'
    ? (void showPrintPage(), undefined)
    : which === 'relogio'
      ? mount(UtcClock, { target, props: { window: true } })
      : mount(App, { target });
export default app;
