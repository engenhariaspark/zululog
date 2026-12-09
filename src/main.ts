import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { showPrintPage } from './lib/qslprint';
import UtcClock from './components/UtcClock.svelte';

// a janela de impressão (QSL Manager) e a do relógio UTC usam o mesmo programa, só com a sua página
const target = document.getElementById('app')!;
const app =
  location.hash === '#imprimir'
    ? (showPrintPage(), undefined)
    : location.hash === '#relogio'
      ? mount(UtcClock, { target, props: { window: true } })
      : mount(App, { target });
export default app;
