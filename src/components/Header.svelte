<script lang="ts">
  import { onDestroy } from 'svelte';
  import { app } from '../lib/app.svelte';

  let now = $state(new Date());
  const t = setInterval(() => (now = new Date()), 1000);
  onDestroy(() => clearInterval(t));

  const utcTime = $derived(now.toISOString().slice(11, 19));
  const utcDate = $derived(
    now.toLocaleDateString('pt-BR', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }),
  );
</script>

<header>
  <div class="brand">
    <img src="/icone.svg" alt="" width="34" height="34" />
    <span class="name">Zulu<b>Log</b></span>
  </div>

  {#if app.station.call}
    <button class="station ghost" onclick={() => (app.settingsOpen = true)} title="Configurar a estação">
      <span class="mono call">{app.station.call}</span>
      {#if app.station.grid}<span class="mono grid">{app.station.grid}</span>{/if}
    </button>
  {/if}

  <div class="clock" title="Hora UTC (Zulu)">
    <span class="mono time">{utcTime}<small>Z</small></span>
    <span class="date">{utcDate}</span>
  </div>

  <div class="rig" title="Controle do rádio chega na próxima fase">
    <span class="dot"></span>
    Rádio desligado
  </div>

  <nav>
    <button onclick={() => app.importAdif()}>Importar ADIF</button>
    <button onclick={() => app.exportAdif()} disabled={!app.log.length}>Exportar ADIF</button>
    <button class="ghost" onclick={() => (app.settingsOpen = true)} title="Configurações" aria-label="Configurações">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
        ><circle cx="12" cy="12" r="3" /><path
          d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
        /></svg
      >
    </button>
  </nav>
</header>

<style>
  header {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 8px 16px;
    background: linear-gradient(180deg, #0f2240, #0c1b33);
    border-bottom: 1px solid var(--line);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .name {
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .name b {
    color: var(--accent);
  }
  .station {
    display: flex;
    gap: 8px;
    align-items: baseline;
    padding: 4px 10px;
  }
  .call {
    font-size: 16px;
    font-weight: 700;
    color: var(--text);
  }
  .grid {
    color: var(--muted);
    font-size: 12px;
  }
  .clock {
    margin-left: auto;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    line-height: 1.1;
  }
  .time {
    font-size: 24px;
    font-weight: 600;
    color: var(--accent);
    letter-spacing: 0.04em;
  }
  .time small {
    font-size: 13px;
    margin-left: 2px;
    color: var(--muted);
  }
  .date {
    font-size: 11px;
    color: var(--muted);
    text-transform: capitalize;
  }
  .rig {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--muted);
    padding: 6px 10px;
    border: 1px dashed var(--line-2);
    border-radius: 8px;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--dim);
  }
  nav {
    display: flex;
    gap: 8px;
    align-items: center;
  }
  nav button {
    display: flex;
    align-items: center;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
</style>
