<script lang="ts">
  import ProfileSwitch from './ProfileSwitch.svelte';
  import { LOCALE, t } from '../lib/i18n';
  import { onDestroy } from 'svelte';
  import { app } from '../lib/app.svelte';
  import ToolsMenu from './ToolsMenu.svelte';
  import { fmtHz, rig } from '../lib/rig.svelte';
  import { cardinal, fmtAz, rotor } from '../lib/rotor.svelte';

  let now = $state(new Date());
  const tick = setInterval(() => (now = new Date()), 1000);
  onDestroy(() => clearInterval(tick));

  const wsjtxOn = $derived(now.getTime() - rig.wsjtxSeen < 30_000);
  const rigName = $derived(rig.standby !== 'none' ? 'WSJT-X' : (rig.active?.name ?? ''));

  const utcTime = $derived(now.toISOString().slice(11, 19));
  const utcDate = $derived(
    now.toLocaleDateString(LOCALE, { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }),
  );
  import { tools } from '../lib/tools.svelte';
</script>

<header>
  <button class="brand" onclick={() => tools.run('about')} title={t('Sobre o ZuluLog')}>
    <img src="/icone.svg" alt="" width="34" height="34" />
    <span class="name">{t('Zulu')}<b>Log</b><small>Ham Radio Logger</small></span>
    <span class="br" title={t('ZuluLog — sistema brasileiro, feito no Brasil por PR8EP')}>
      <img src="/bandeira-br.svg" alt={t('Brasil')} width="24" height="17" />
      <span>{t('Feito no Brasil')}</span>
    </span>
  </button>

  {#if app.station.call}
    <button class="station ghost" onclick={() => app.openSettings()} title={t('Configurar a estação')}>
      <span class="mono call">{app.station.call}</span>
      {#if app.station.grid}<span class="mono grid">{app.station.grid}</span>{/if}
    </button>
  {/if}
  <ProfileSwitch />

  <div class="clock" title={t('Hora UTC (Zulu)')}>
    <span class="mono time">{utcTime}<small>Z</small></span>
    <span class="date">{utcDate}</span>
  </div>

  <button
    class="rig ghost"
    class:on={rig.live.connected}
    class:err={!rig.live.connected && !!rig.live.error}
    onclick={() => (rig.active ? app.openSettings('radio') : app.openWizard(1))}
    title={rig.live.error ?? (rig.live.connected ? t('{0} conectado', rigName) : t('Configurar o rádio'))}
  >
    <span class="dot"></span>
    {#if rig.live.connected}
      <span class="mono freq">{fmtHz(rig.live.freqHz)}</span>
      {#if rig.live.txHz && rig.live.txHz !== rig.live.freqHz}<span class="mono txs" title={t('Split: transmite nesta frequência')}>TX {fmtHz(rig.live.txHz)}</span>{/if}
      <span class="side">
        <span class="mode">{rig.live.mode || '—'}</span>
        <span class="rname">{rigName}</span>
      </span>
    {:else if rig.active}
      {rigName}: {rig.live.error ? t('sem resposta') : t('conectando…')}
    {:else}
      {t('Configurar rádio')}
    {/if}
  </button>

  {#if rotor.cfg.enabled}
    <button
      class="rot ghost"
      class:on={rotor.live.connected}
      class:err={!rotor.live.connected && !!rotor.live.error}
      onclick={() => (rotor.open = !rotor.open)}
      title={rotor.live.error ?? t('Rotor: clique para a rosa dos ventos')}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"
        ><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="1.5" /><line
          x1="12"
          y1="12"
          x2="12"
          y2="3.5"
          stroke="currentColor"
          stroke-width="2.5"
          stroke-linecap="round"
          transform="rotate({rotor.live.az} 12 12)"
        /></svg
      >
      {#if rotor.live.connected}
        <span class="mono az">{fmtAz(rotor.live.az)}°</span>
        <span class="card">{rotor.live.target !== null ? `→ ${fmtAz(rotor.live.target)}°` : cardinal(rotor.live.az)}</span>
      {:else}
        <span>{t('Rotor: {0}', rotor.live.error ? t('sem resposta') : t('conectando…'))}</span>
      {/if}
    </button>
  {/if}

  {#if rig.wsjtxCfg.enabled}
    <div class="wsjtx" class:on={wsjtxOn} title={rig.wsjtxError ?? (wsjtxOn ? t('{0} conectado', rig.wsjtx?.id ?? 'WSJT-X') : t('Esperando o WSJT-X/JTDX na porta ') + rig.wsjtxCfg.port)}>
      <span class="dot"></span>{rig.wsjtx?.id ?? 'WSJT-X'}{#if wsjtxOn && rig.wsjtx?.transmitting}<b class="tx">TX</b>{/if}
    </div>
  {/if}

  <ToolsMenu />
  <nav>
    <button class="ghost" onclick={() => app.setLayout('classica')} title={t('Trocar para a tela clássica (painéis e F1–F11)')}>{t('Tela clássica')}</button>
    <button onclick={() => app.importAdif()}>{t('Importar log')}</button>
    <button onclick={() => app.exportAdif()} disabled={!app.log.length}>{t('Exportar ADIF')}</button>
    <button class="ghost" onclick={() => app.openSettings()} title={t('Configurações')} aria-label={t('Configurações')}>
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
        ><circle cx="12" cy="12" r="3" /><path
          d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"
        /></svg
      >
    </button>
  </nav>
</header>

<style>
  button.brand {
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    color: inherit;
    font: inherit;
    text-align: left;
  }

  header {
    display: flex;
    align-items: center;
    gap: 18px;
    padding: 8px 16px;
    background: linear-gradient(180deg, var(--s-bar1, #0f2240), var(--s-bar2, #0c1b33));
    border-bottom: 1px solid var(--line);
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .br {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 2px 8px 2px 3px;
    border: 1px solid rgba(0, 156, 59, 0.55);
    border-radius: 999px;
    background: linear-gradient(90deg, rgba(0, 156, 59, 0.22), rgba(255, 223, 0, 0.1));
    white-space: nowrap;
  }
  .br img {
    border-radius: 2px;
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.15);
  }
  .br span {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--t-br, #ffdf00);
  }
  .name {
    white-space: nowrap;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.02em;
  }
  .name b {
    color: var(--t-br, #ffdf00);
  }
  .name small {
    margin-left: 8px;
    font-size: 12px;
    font-weight: 500;
    letter-spacing: 0.04em;
    color: var(--muted);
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
    flex: none;
  }
  .rig.on {
    border-style: solid;
    border-color: var(--l-panel, #15803d);
    color: var(--text);
  }
  .rig.on .dot,
  .wsjtx.on .dot {
    background: var(--ok);
    box-shadow: 0 0 6px var(--ok);
  }
  .rig.err {
    border-color: #b91c1c;
  }
  .rig.err .dot {
    background: var(--new);
  }
  .freq {
    font-size: 30px;
    line-height: 1;
    font-weight: 700;
    color: var(--accent);
    letter-spacing: 0.02em;
    font-variant-numeric: tabular-nums;
  }
  .txs {
    font-size: 15px;
    font-weight: 700;
    color: var(--t-bad, #f87171);
  }
  .side {
    display: flex;
    flex-direction: column;
    line-height: 1.15;
  }
  .mode {
    font-weight: 700;
    font-size: 15px;
  }
  .rname {
    color: var(--muted);
    font-size: 11px;
  }
  .rot {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--muted);
    padding: 4px 10px;
    border: 1px dashed var(--line-2);
    border-radius: 8px;
  }
  .rot.on {
    border-style: solid;
    border-color: var(--l-panel, #15803d);
    color: var(--accent);
  }
  .rot.err {
    border-color: #b91c1c;
  }
  .rot svg line {
    transition: transform 0.4s;
  }
  .az {
    font-size: 22px;
    font-weight: 700;
    line-height: 1;
  }
  .card {
    color: var(--muted);
    font-weight: 600;
  }
  .wsjtx {
    display: flex;
    align-items: center;
    gap: 7px;
    font-size: 12px;
    color: var(--muted);
    padding: 6px 10px;
    border: 1px dashed var(--line-2);
    border-radius: 8px;
  }
  .wsjtx.on {
    border-style: solid;
    border-color: var(--l-panel, #15803d);
    color: var(--text);
  }
  .tx {
    background: var(--new);
    color: #fff;
    font-size: 10px;
    padding: 1px 5px;
    border-radius: 4px;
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
  /* tela estreita: o topo quebra a linha em vez de sair da tela (0.48.2) */
  @media (max-width: 1560px) {
    header {
      flex-wrap: wrap;
      gap: 6px 10px;
      padding: 6px 12px;
    }
    .name small {
      display: none;
    }
    .date,
    .rig,
    .rot,
    .wsjtx,
    nav button {
      white-space: nowrap;
    }
  }
  @media (max-width: 1200px) {
    .br span {
      display: none;
    }
    .br {
      padding: 2px 3px;
    }
    nav button {
      padding: 5px 9px;
      font-size: 13px;
    }
  }
</style>
