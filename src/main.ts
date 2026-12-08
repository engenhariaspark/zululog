import { mount } from 'svelte';
import './app.css';
import App from './App.svelte';
import { showPrintPage } from './lib/qslprint';

// a janela de impressão (QSL Manager) usa o mesmo programa, só com a página a imprimir
const app = location.hash === '#imprimir' ? (showPrintPage(), undefined) : mount(App, { target: document.getElementById('app')! });
export default app;
