<script lang="ts">
  import { t } from '../lib/i18n';
  import { tools, type ToolId } from '../lib/tools.svelte';
  import QsoManager from './tools/QsoManager.svelte';
  import LogCheck from './tools/LogCheck.svelte';
  import Stats from './tools/Stats.svelte';
  import MissingPanel from './MissingPanel.svelte';
  import LazyLog from './tools/LazyLog.svelte';
  import LogPrint from './tools/LogPrint.svelte';
  import AwardReport from './tools/AwardReport.svelte';
  import NetControl from './tools/NetControl.svelte';
  import PskReporter from './tools/PskReporter.svelte';
  import WebGen from './tools/WebGen.svelte';
  import CwTrainer from './tools/CwTrainer.svelte';
  import Memories from './tools/Memories.svelte';
  import Agenda from './tools/Agenda.svelte';
  import Beacons from './tools/Beacons.svelte';
  import UtcClock from './UtcClock.svelte';
  import Help from './tools/Help.svelte';
  import About from './tools/About.svelte';
  import Maintenance from './tools/Maintenance.svelte';

  /** Janela grande das ferramentas do menu Utilitários. */
  const TITLES: Record<ToolId, string> = {
    qsomgr: t('Gerenciador de QSOs'),
    check: t('Conferir o log (repetidos e erros)'),
    stats: t('Estatísticas em gráficos'),
    falta: t('O que falta (DXCC)'),
    lazylog: t('LazyLog — digitar log de papel'),
    logprint: t('Imprimir o logbook'),
    awardrep: t('Relatório de diplomas'),
    net: t('NET Control — rodada'),
    psk: t('Quem me ouve (PSK Reporter)'),
    web: t('Gerar página web'),
    cw: t('Treino de CW'),
    mem: t('Memórias de frequência'),
    agenda: t('Agenda de expedições'),
    farois: t('Faróis NCDXF/IARU'),
    clock: t('Relógio UTC'),
    manut: t('Manutenção e listas'),
    help: t('Ajuda do Papa Yankee Logger'),
    about: t('Sobre o Papa Yankee Logger'),
  };
  const close = () => (tools.open = null);
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && tools.open && !(e.target instanceof HTMLTextAreaElement)) close();
  }
</script>

<svelte:window onkeydown={onKey} />

{#if tools.open}
  <div class="backdrop" role="presentation">
    <div class="dlg panel" class:small={tools.open === 'clock'} class:medium={tools.open === 'about' || tools.open === 'mem' || tools.open === 'farois'} role="dialog" aria-modal="true" aria-label={TITLES[tools.open]}>
      <div class="panel-title">
        {TITLES[tools.open]}
        <button class="ghost x" onclick={close} aria-label={t('Fechar')}>✕</button>
      </div>
      <div class="body">
        {#if tools.open === 'qsomgr'}<QsoManager />
        {:else if tools.open === 'check'}<LogCheck />
        {:else if tools.open === 'stats'}<Stats />
        {:else if tools.open === 'falta'}<MissingPanel />
        {:else if tools.open === 'lazylog'}<LazyLog />
        {:else if tools.open === 'logprint'}<LogPrint />
        {:else if tools.open === 'awardrep'}<AwardReport />
        {:else if tools.open === 'net'}<NetControl />
        {:else if tools.open === 'psk'}<PskReporter />
        {:else if tools.open === 'web'}<WebGen />
        {:else if tools.open === 'cw'}<CwTrainer />
        {:else if tools.open === 'mem'}<Memories />
        {:else if tools.open === 'agenda'}<Agenda />
        {:else if tools.open === 'farois'}<Beacons />
        {:else if tools.open === 'clock'}<UtcClock />
        {:else if tools.open === 'help'}<Help />
        {:else if tools.open === 'about'}<About />
        {:else if tools.open === 'manut'}<Maintenance />
        {/if}
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 40;
    background: #02081488;
    display: grid;
    place-items: center;
  }
  .dlg {
    width: min(1280px, 96vw);
    height: min(860px, 92vh);
    display: flex;
    flex-direction: column;
    box-shadow: 0 20px 60px #000a;
  }
  .dlg.medium {
    width: min(900px, 96vw);
    height: min(820px, 92vh);
  }
  .dlg.small {
    width: 460px;
    height: 260px;
  }
  .x {
    margin-left: auto;
    padding: 2px 8px;
  }
  .body {
    flex: 1;
    min-height: 0;
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
  }
  .body > :global(*) {
    flex: 1;
  }
  /* janela baixa: a ferramenta rola, em vez de cortar os botões do fim (0.48.2) */
  @media (max-height: 620px) {
    .body {
      overflow: auto;
      padding: 8px 14px;
    }
    .dlg:not(.small) .body > :global(*) {
      min-height: 500px;
    }
  }
</style>
