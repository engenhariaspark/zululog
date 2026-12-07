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

  onMount(() => app.init());
  const tot = $derived(totals(app.log));
</script>

<div class="shell">
  <Header />

  {#if app.ready}
    <main>
      <QsoEntry />
      <CallPanel />
      <section class="panel cluster">
        <div class="panel-title">DX Cluster</div>
        <div class="soon">
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5"
            ><path d="M5 12a7 7 0 0 1 14 0M8.5 12a3.5 3.5 0 0 1 7 0" /><circle cx="12" cy="12" r="1.2" /><path
              d="M12 13v8M9 21h6"
            /></svg
          >
          <b>Chega na fase 3</b>
          <span>Spots ao vivo com cores para país novo, banda nova e já confirmado.</span>
        </div>
      </section>
      <div class="log"><LogTable /></div>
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
    grid-template-rows: auto minmax(180px, 1fr);
    gap: 10px;
    padding: 10px;
  }
  .log {
    grid-column: 1 / -1;
    min-height: 0;
    display: flex;
  }
  .log :global(.logtable) {
    flex: 1;
  }
  .cluster {
    display: flex;
    flex-direction: column;
    contain: size;
  }
  .soon {
    flex: 1;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    text-align: center;
    color: var(--muted);
    padding: 20px;
    font-size: 13px;
  }
  .soon svg {
    color: var(--dim);
  }
  .soon b {
    color: var(--text);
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
