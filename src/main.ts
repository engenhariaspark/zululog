import { mount } from 'svelte';
import './app.css';
import './skins.css';
import { LOCALE } from './lib/i18n';
import { skin } from './lib/skin.svelte';
import { vault } from './lib/vault';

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
// cada janela carrega só o seu programa; o principal espera as senhas, porque as configurações as leem ao nascer (0.38.3)
if (which === 'imprimir') void import('./lib/qslprint').then((m) => m.showPrintPage());
else if (which === 'relogio') void import('./components/UtcClock.svelte').then((m) => mount(m.default, { target, props: { window: true } }));
else {
  skin.apply();
  void vault.open().then(() => import('./App.svelte')).then((m) => mount(m.default, { target }));
}
