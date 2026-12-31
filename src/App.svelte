<script lang="ts">
  import { vault } from './lib/vault';
  import { prefs } from './lib/prefs.svelte';
  import { LOCALE, t } from './lib/i18n';
  import { onMount } from 'svelte';
  import { keyer } from './lib/keyer.svelte';
  import { alerts } from './lib/alerts.svelte';
  import { autosync } from './lib/autosync.svelte';
  import { links } from './lib/links.svelte';
  import { readLock } from './lib/lock';
  import LockScreen from './components/LockScreen.svelte';
  import CwBar from './components/CwBar.svelte';
  import VoiceBar from './components/VoiceBar.svelte';
  import RigPanel from './components/RigPanel.svelte';
  import { rigPanel } from './lib/rigpanel.svelte';
  import { voice } from './lib/voice.svelte';
  import { app, VERSION } from './lib/app.svelte';
  import { totals } from './lib/worked';
  import { PRINT_KEY } from './lib/qslprint';
  import Header from './components/Header.svelte';
  import QsoEntry from './components/QsoEntry.svelte';
  import CallPanel from './components/CallPanel.svelte';
  import LogTable from './components/LogTable.svelte';
  import SettingsDialog from './components/SettingsDialog.svelte';
  import EditDialog from './components/EditDialog.svelte';
  import Notepad from './components/Notepad.svelte';
  import { notes } from './lib/notes.svelte';
  import ToolHost from './components/ToolHost.svelte';
  import { tools } from './lib/tools.svelte';
  import AskDialog from './components/AskDialog.svelte';
  import ConfReport from './components/ConfReport.svelte';
  import SetupWizard from './components/SetupWizard.svelte';
  import ClusterPanel from './components/ClusterPanel.svelte';
  import WorldMap from './components/WorldMap.svelte';
  import Awards from './components/Awards.svelte';
  import QslManager from './components/QslManager.svelte';
  import RotorCompass from './components/RotorCompass.svelte';
  import ClassicTop from './components/ClassicTop.svelte';
  import ClassicMain from './components/ClassicMain.svelte';
  import DecodePanel from './components/DecodePanel.svelte';
  import { beep, decodes } from './lib/decodes.svelte';
  import { rig } from './lib/rig.svelte';
  import { cluster } from './lib/net.svelte';
  import { rotor } from './lib/rotor.svelte';
  import { dx } from './lib/dxpath.svelte';
  import { updater } from './lib/update.svelte';
  import { registro } from './lib/registro.svelte';
  import RegistroDialog from './components/RegistroDialog.svelte';
  import NomeNovo from './components/NomeNovo.svelte';
  import { avisarNome, nomeVisto } from './lib/nomenovo';
  let nomeNovo = $state(false);
  import type { View } from './lib/app.svelte';
  import BandMaps from './components/BandMaps.svelte';
  import { guardClose } from './lib/closeguard';

  const VIEWS: [View, string][] = [
    ['lado', t('Log + Mapa')],
    ['log', t('Log')],
    ['mapa', t('Mapa')],
    ['diplomas', t('Diplomas')],
    ['qsl', 'QSL Manager'],
    ['bandas', t('Mapas de banda')],
    ['ft8', t('Alertas FT8')],
  ];

  /** Com senha, nada abre (log, rádio, envios) antes de digitar a senha. */
  const lockData = readLock();
  let unlocked = $state(!lockData);
  let started = false;
  onMount(() => {
    if (unlocked) start();
  });
  function unlock() {
    unlocked = true;
    start();
  }
  function start() {
    if (started) return;
    started = true;
    // até a 0.31.16 a última impressão ficava aqui e, sendo grande, não deixava salvar as configurações
    localStorage.removeItem(PRINT_KEY);
    app.init();
    vault.onProblem = (kind) =>
      app.notify(
        kind === 'ler'
          ? t('Não consegui ler as suas senhas no Gerenciador de Credenciais do Windows. Feche e abra o Papa Yankee Logger; se continuar, digite-as de novo.')
          : kind === 'volta'
          ? t('O Windows não deixou apagar uma senha do Gerenciador de Credenciais, e ela pode voltar ao reabrir o Papa Yankee Logger. Apague lá os itens que começam com ZuluLog.')
          : kind === 'apagar'
          ? t('O Windows não deixou apagar uma senha do Gerenciador de Credenciais. O Papa Yankee Logger não vai mais usá-la e tenta apagar de novo ao abrir; para tirar agora, apague lá os itens que começam com ZuluLog.')
          : t('O Windows não aceitou guardar uma senha no Gerenciador de Credenciais: ela continua nas configurações do Papa Yankee Logger, sem cifra.'),
        'erro',
        60_000,
      );
    if (vault.problem) vault.onProblem(vault.problem);
    void keyer.init();
    alerts.init();
    autosync.init();
    void links.init();
    voice.onWarn = (text) => app.notify(text, 'erro', 60_000);
    void voice.init();
    rigPanel.onError = (text) => app.notify(text, 'erro');
    rigPanel.onSwr = (ratio, w) => {
      beep('ME');
      app.notify(t('SWR alto: {0} com {1} W. Pare de transmitir e confira a antena.', ratio >= 5 ? '> 5' : ratio.toFixed(1), w), 'erro', 15_000);
    };
    void rigPanel.init();
    void decodes.init();
    setTimeout(() => updater.check(), 8000);
    registro.init();
    nomeNovo = avisarNome(nomeVisto(), app.station.call);
    app.initCtyAuto();
  }
  // fechar com QSO pela metade pergunta antes (0.43.0)
  const hasUnsaved = $derived(app.unsaved.length > 0);
  $effect(() => {
    if (hasUnsaved) return guardClose(() => app.unsaved, () => app.settled(), () => app.unsavedIds);
  });

  /** O operador fechou o aviso de parada do rotor (desligou o controlador): volta na próxima ordem de parar que falhar (0.48.4). */
  let stopSeen = $state(-1);
  $effect(() => {
    if (!rotor.live.stopFailed) stopSeen = -1;
  });

  const tot = $derived(totals(app.log, app.cty.entities));

  /** Ctrl+R vira o rotor para o rumo curto do indicativo; Ctrl+Shift+R para o longo. */
  function keys(e: KeyboardEvent) {
    if (!unlocked) return;
    if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'h') {
      e.preventDefault();
      tools.run('help');
      return;
    }
    if (e.altKey && !e.ctrlKey && e.key.toLowerCase() === 'n') {
      e.preventDefault();
      notes.open = !notes.open;
      return;
    }
    if (!e.ctrlKey || e.altKey || e.key.toLowerCase() !== 'r' || !rotor.cfg.enabled) return;
    e.preventDefault();
    const az = dx.path?.az;
    if (az !== undefined) rotor.goto(e.shiftKey ? az + 180 : az);
  }
</script>

{#if !unlocked && lockData}<LockScreen lock={lockData} onunlock={unlock} />{:else}
<div class="shell">
  <div class="marca" aria-hidden="true"></div>
  {#if app.ready && !app.dbOpen}<div class="nodb" role="alert">{t('O log não abriu: nada do que você digitar vai ser gravado. Feche e abra o Papa Yankee Logger; se continuar, veja Configurações → Banco de dados.')}</div>{/if}
  {#if app.layout === 'classica'}<ClassicTop />{:else}<Header /><div class="cwwrap"><RigPanel /><CwBar /><VoiceBar /></div>{/if}

  {#if app.ready && app.layout === 'classica'}
    <ClassicMain />
  {:else if app.ready}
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
          {#if app.view === 'qsl' || app.view === 'papel'}<div class="cell"><QslManager /></div>{/if}
          {#if app.view === 'bandas'}<div class="cell"><BandMaps /></div>{/if}
          {#if app.view === 'ft8'}<div class="cell"><DecodePanel /></div>{/if}
        </div>
      </div>
    </main>
  {/if}

  {#if prefs.tx}<button class="pttx" onclick={() => prefs.release()} title={t('Transmitindo pela tecla de PTT. Clique para parar.')}>TX</button>{/if}

  {#if rotor.live.stopFailed && stopSeen !== (rotor.live.stopOrder ?? 0)}
    <div class="rotstop" role="alert">{t('A parada do rotor não foi confirmada: a antena pode estar girando. Se ela não parar, desligue o controlador.')} <button onclick={() => rotor.stop()}>{t('Parar de novo')}</button> <button onclick={() => (stopSeen = rotor.live.stopOrder ?? 0)}>{t('Fechar')}</button></div>
  {/if}

  <footer>
    <span>{t('{0} QSOs', tot.qsos.toLocaleString(LOCALE))}</span>
    {#if app.layout === 'classica'}
      <button class="st" class:on={cluster.state.connected} class:err={!!cluster.state.error} onclick={() => app.setBottom('cluster')} title={cluster.state.error ?? cluster.state.host}>Cluster</button>
      <button class="st" class:on={rig.live.connected} class:err={!!rig.active && !rig.live.connected} onclick={() => app.openSettings('radio')} title={rig.live.error ?? rig.active?.name ?? ''}>CAT</button>
      {#if rig.wsjtxCfg.enabled}<button class="st" class:on={!!rig.wsjtx} onclick={() => app.openSettings('wsjtx')}>WSJT-X</button>{/if}
      {#if rotor.cfg.enabled}<button class="st" class:on={rotor.live.connected} class:err={!rotor.live.connected} onclick={() => app.openSettings('rotor')}>{t('Rotor')}</button>{/if}
    {/if}
    {#if rig.standby !== 'none'}
      <span class="upd">
        {rig.wsjtx ? t('Frequência pelo WSJT-X') : t('CAT solto, esperando o WSJT-X')}
        <button class="ghost small" onclick={() => void rig.applyRig()} title={t('Tenta ligar o rádio pelo CAT de novo. Ao fechar o WSJT-X ele volta sozinho.')}>{t('Voltar ao CAT')}</button>
      </span>
    {:else if rig.shared}
      {@const s = rig.shareState}
      <button class="st" class:on={s.clients > 0} class:err={!!s.error} onclick={() => app.openSettings('radio')} title={s.error ? t('O rádio não foi compartilhado: {0}', s.error) : s.clients ? t('Programas usando o rádio pelo Papa Yankee Logger: {0}', s.clients) : t('Esperando o WSJT-X ou outro programa se ligar')}>{t('Rádio compartilhado')}{s.clients ? ` (${s.clients})` : ''}</button>
    {:else if rig.live.connected && rig.usesPort && rig.wsjtxCfg.enabled}
      <button class="ghost small" onclick={() => void rig.releasePort()} title={t('Solta a porta COM para o WSJT-X usar o rádio. O Papa Yankee Logger segue a frequência dele e volta ao CAT quando ele fechar.')}>{t('Soltar o CAT para o WSJT-X')}</button>
    {/if}
    <span>{t('DXCC {0} trabalhados · {1} confirmados', tot.dxccWorked, tot.dxccConfirmed)}</span>
    <span class="extra">{t('Base de países: {0}', app.cty.size ? t('{0} entidades', app.cty.size) : t('não carregada'))}</span>
    {#if updater.available}
      <span class="upd">
        {t('Versão {0} disponível', updater.latest?.version)}
        {#if updater.progress !== null}
          <b>{updater.progress < 0 ? t('Instalando…') : t('Baixando {0}%', updater.progress)}</b>
        {:else}
          <button class="small" onclick={() => updater.install()} title={updater.automatic ? t('Faz backup do log, baixa, confere a assinatura e instala') : t('Abre a página da versão')}>{updater.automatic ? t('Atualizar agora') : t('Baixar')}</button>
          <button class="ghost small" onclick={() => updater.skip()} title={t('Não avisar desta versão')}>{t('Agora não')}</button>
        {/if}
      </span>
    {/if}
    <span class="r">{t('By Edimilson Pereira de Lucena PR8EP · {0} · v{1}', app.storeKind === 'sqlite' ? app.logLabel : t('modo navegador'), VERSION)}</span>
  </footer>
</div>

{/if}
<svelte:window
  onkeydown={keys}
  onkeydowncapture={(e) => unlocked && !(e.target as HTMLElement | null)?.closest?.('[data-pttcapture]') && prefs.keydown(e) && e.stopPropagation()}
  onkeyupcapture={(e) => prefs.keyup(e)}
  onblur={() => prefs.release()}
/>

{#if unlocked}
{#if rotor.open && rotor.cfg.enabled}<RotorCompass />{/if}
{#if app.settingsOpen}<SettingsDialog />{/if}
{#if app.wizardOpen}<SetupWizard />{/if}
{#if nomeNovo && !app.wizardOpen}<NomeNovo onclose={() => (nomeNovo = false)} />
{:else if registro.asking && !app.wizardOpen}<RegistroDialog />{/if}
<ToolHost />
<Notepad />
<ConfReport />
{#if app.editing}<EditDialog qso={app.editing} />{/if}
<AskDialog />
{/if}

{#if app.toast}
  <div class="toast {app.toast.kind}" role="status">{app.toast.text}</div>
{/if}

<style>
  .nodb {
    background: #b3261e;
    color: #fff;
    padding: 8px 14px;
    font-weight: 600;
  }
  .cwwrap:not(:empty) {
    padding: 4px 8px 0;
  }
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
    background: var(--s-acc, #22d3ee14);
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
    background: var(--s-foot, #081325);
    border-top: 1px solid var(--line);
  }
  .r {
    margin-left: auto;
  }
  footer {
    align-items: center;
  }
  .upd {
    display: flex;
    align-items: center;
    gap: 6px;
    color: var(--t-warn, #fbbf24);
    font-weight: 600;
  }
  .upd .small {
    padding: 1px 8px;
    font-size: 11px;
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
  .st {
    padding: 0 8px 0 18px;
    font-size: 12px;
    background: transparent;
    border: none;
    border-left: 1px solid var(--line);
    border-radius: 0;
    color: var(--muted);
    position: relative;
  }
  .st::before {
    content: '';
    position: absolute;
    left: 6px;
    top: 50%;
    width: 7px;
    height: 7px;
    margin-top: -3.5px;
    border-radius: 50%;
    background: var(--dim);
  }
  .st.on::before {
    background: var(--ok);
    box-shadow: 0 0 5px var(--ok);
  }
  .st.err::before {
    background: var(--new);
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
    color: #e6eef9;
    z-index: 60;
    max-width: 80vw;
  }
  .toast.erro {
    background: #7f1d1d;
    border-color: #ef444488;
  }
  .rotstop {
    position: fixed;
    top: 40px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 200;
    max-width: min(640px, 92vw);
    background: #b91c1c;
    color: #fff;
    border-radius: 6px;
    padding: 8px 14px;
    font-weight: 600;
  }
  .rotstop button {
    margin-left: 8px;
    background: #fff;
    color: #b91c1c;
    border: 0;
    border-radius: 4px;
    padding: 3px 10px;
    font-weight: 700;
  }
  .pttx {
    position: fixed;
    top: 6px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 200;
    background: #dc2626;
    color: #fff;
    border: 0;
    border-radius: 6px;
    padding: 4px 18px;
    font-weight: 700;
    letter-spacing: 2px;
    box-shadow: 0 0 12px #dc262699;
  }
  footer > * {
    white-space: nowrap;
    flex: none;
  }
  footer > .r {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* telas menores (0.48.2) */
  main {
    overflow-y: auto;
  }
  @media (max-width: 1280px) {
    main {
      grid-template-columns: 340px minmax(0, 1fr) 280px;
    }
    footer {
      gap: 12px;
      padding: 4px 10px;
    }
    footer .extra {
      display: none;
    }
  }
  @media (max-width: 1000px) {
    main {
      grid-template-columns: 320px minmax(0, 1fr) 240px;
    }
  }
  @media (max-height: 620px) {
    main {
      grid-template-rows: minmax(220px, auto) minmax(200px, 1fr);
      gap: 6px;
      padding: 6px;
    }
  }
  /* muitos avisos no rodapé: quebra a linha, para o "Atualizar agora" não sair da tela (0.48.3) */
  footer {
    flex-wrap: wrap;
    row-gap: 2px;
  }
  footer > .r {
    max-width: 100%;
  }
</style>
