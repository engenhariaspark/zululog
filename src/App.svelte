<script lang="ts">
  import { onMount } from 'svelte';
  import { app, VERSION } from './lib/app.svelte';
  import { totals } from './lib/worked';
  import Header from './components/Header.svelte';
  import QsoEntry from './components/QsoEntry.svelte';
  import CallPanel from './components/CallPanel.svelte';
  import LogTable from './components/LogTable.svelte';
  import SettingsDialog from './components/SettingsDialog.svelte';
  import EditDialog from './components/EditDialog.svelte';
  import SetupWizard from './components/SetupWizard.svelte';
  import ClusterPanel from './components/ClusterPanel.svelte';
  import WorldMap from './components/WorldMap.svelte';
  import Awards from './components/Awards.svelte';
  import QslSync from './components/QslSync.svelte';
  import type { View } from './lib/app.svelte';

  const VIEWS: [View, string][] = [
    ['lado', 'Log + Mapa'],
    ['log', 'Log'],
    ['mapa', 'Mapa'],
    ['diplomas', 'Diplomas'],
    ['qsl', 'Confirmações'],
  ];

  onMount(() => app.init());
  const tot = $derived(totals(app.log));
</script>

<div class="shell">
  <div class="marca" aria-hidden="true"></div>
  <Header />

  {#if app.ready}
    <main>
      <QsoEntry />
      <CallPanel />
      <ClusterPanel />
      <div class="bottom">
        <nav class="views">
          {#each VIEWS as [id, label] (id)}
            <button class:sel={app.view === id} onclick={() => app.setView(id)}>{label}</button>
          {/each}
        </nav>
        <div class="area">
          {#if app.view === 'log' || app.view === 'lado'}<div class="cell" class:half={app.view === 'lado'}><LogTable /></div>{/if}
          {#if app.view === 'mapa' || app.view === 'lado'}<div class="cell"><WorldMap /></div>{/if}
          {#if app.view === 'diplomas'}<div class="cell"><Awards /></div>{/if}
          {#if app.view === 'qsl'}<div class="cell"><QslSync /></div>{/if}
        </div>
      </div>
    </main>
  {/if}

  <footer>
    <span>{tot.qsos.toLocaleString('pt-BR')} QSOs</span>
    <span>DXCC {tot.dxccWorked} trabalhados · {tot.dxccConfirmed} confirmados</span>
    <span>Base de países: {app.cty.size ? `${app.cty.size} entidades` : 'não carregada'}</span>
    <span class="r">By Edimilson Pereira de Lucena PR8EP · {app.storeKind === 'sqlite' ? 'zululog.db' : 'modo navegador'} · v{VERSION}</span>
  </footer>
</div>

{#if app.settingsOpen}<SettingsDialog />{/if}
{#if app.wizardOpen}<SetupWizard />{/if}
{#if app.editing}<EditDialog qso={app.editing} />{/if}

{#if app.toast}
  <div class="toast {app.toast.kind}" role="status">{app.toast.text}</div>
{/if}

<style>
  .shell {
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  main {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 400px minmax(420px, 1fr) 320px;
    grid-template-rows: auto minmax(260px, 1fr);
    gap: 10px;
    padding: 10px;
  }
  .bottom {
    grid-column: 1 / -1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .views {
    display: flex;
    gap: 4px;
  }
  .views button {
    padding: 3px 12px;
    font-size: 12px;
    background: transparent;
    border: 1px solid var(--line);
    color: var(--muted);
  }
  .views button.sel {
    color: var(--text);
    border-color: var(--accent);
    background: #22d3ee14;
  }
  .area {
    flex: 1;
    min-height: 0;
    display: flex;
    gap: 10px;
  }
  .cell {
    flex: 1;
    min-width: 0;
    min-height: 0;
    display: flex;
  }
  .cell.half {
    flex: 1.15;
  }
  .cell > :global(*) {
    flex: 1;
  }
  footer {
    display: flex;
    gap: 22px;
    padding: 5px 16px;
    font-size: 12px;
    color: var(--muted);
    background: #081325;
    border-top: 1px solid var(--line);
  }
  .r {
    margin-left: auto;
  }
  /* torre com antenas bem clarinha por cima de tudo, sem pegar clique */
  .marca {
    position: fixed;
    right: 3vw;
    bottom: 34px;
    width: 46vh;
    height: 72vh;
    background: url('/torre.svg') no-repeat center bottom / contain;
    opacity: 0.09;
    pointer-events: none;
    z-index: 20;
  }
  .toast {
    position: fixed;
    bottom: 40px;
    left: 50%;
    transform: translateX(-50%);
    padding: 10px 18px;
    border-radius: 9px;
    background: #14532d;
    border: 1px solid #22c55e88;
    box-shadow: 0 10px 30px #0008;
    z-index: 60;
    max-width: 80vw;
  }
  .toast.erro {
    background: #7f1d1d;
    border-color: #ef444488;
  }
</style>
