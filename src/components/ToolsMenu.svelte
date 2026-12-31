<script lang="ts">
  import { t } from '../lib/i18n';
  import { tools, type MenuId } from '../lib/tools.svelte';

  /** Menu Utilitários (separadores = null). */
  const ITEMS: ([MenuId, string, string] | null)[] = [
    ['qsl', '✉', 'QSL Manager'],
    ['qsomgr', '☰', t('Gerenciador de QSOs')],
    ['check', '✔', t('Conferir o log (repetidos e erros)')],
    ['stats', '📊', t('Estatísticas em gráficos')],
    ['clock', '🕓', t('Relógio UTC')],
    ['logprint', '🖶', t('Imprimir o logbook')],
    ['lazylog', '⌨', t('LazyLog (digitar log de papel)')],
    null,
    ['awards', '🏆', t('Gerenciador de diplomas')],
    ['falta', '🎯', t('O que falta (DXCC)')],
    ['awardrep', '📄', t('Relatório de diplomas')],
    null,
    ['labels', '🏷', t('Designer de etiquetas')],
    ['card', '🖼', t('Designer de cartão QSL')],
    ['qslprint', '🖨', t('Imprimir etiquetas / QSL')],
    null,
    ['net', '📻', t('NET Control (rodada)')],
    ['mem', '★', t('Memórias de frequência')],
    ['notas', '📝', t('Bloco de notas (Alt+N)')],
    ['agenda', '🏝', t('Agenda de expedições')],
    ['farois', '🗼', t('Faróis NCDXF (a banda abriu?)')],
    ['psk', '📡', t('Quem me ouve (PSK Reporter)')],
    null,
    ['web', '🌐', t('Gerar página web agora')],
    ['kml', '🗺', t('Exportar para o Google Earth (KML)')],
    null,
    ['manut', '⚙', t('Manutenção e listas')],
    null,
    ['cw', '·–', t('Treino de CW')],
    null,
    ['help', '?', t('Ajuda (Alt+H)')],
    ['about', 'ⓘ', t('Sobre o Papa Yankee Logger')],
  ];

  let { compact = false }: { compact?: boolean } = $props();
  let open = $state(false);
  let root: HTMLDivElement;

  /** O menu cabe na janela: em tela baixa ele rola, e perto da borda abre para a esquerda (0.48.2). */
  function fit(el: HTMLElement) {
    const place = () => {
      el.style.maxHeight = el.style.left = '';
      // o topo da tela clássica encolhe com zoom: as medidas da tela valem mais lá dentro
      const z = el.offsetWidth ? el.getBoundingClientRect().width / el.offsetWidth : 1;
      const r = el.getBoundingClientRect();
      el.style.maxHeight = `${Math.max(120, (innerHeight - r.top - 8) / z)}px`;
      const over = el.getBoundingClientRect().right - (innerWidth - 8);
      if (over > 0) el.style.left = `${-over / z}px`;
    };
    place();
    addEventListener('resize', place);
    return { destroy: () => removeEventListener('resize', place) };
  }

  function choose(id: MenuId) {
    open = false;
    tools.run(id);
  }
  function outside(e: MouseEvent) {
    if (open && root && !root.contains(e.target as Node)) open = false;
  }
</script>

<svelte:window onclick={outside} onkeydown={(e) => e.key === 'Escape' && (open = false)} />

<div class="menu" bind:this={root}>
  <button class="trigger" class:compact class:sel={open} onclick={() => (open = !open)} aria-haspopup="menu" aria-expanded={open} title={t('Utilitários')}>
    {t('Utilitários')} ▾
  </button>
  <button class="trigger help" class:compact onclick={() => tools.run('help')} title={t('Ajuda (Alt+H)')} aria-label={t('Ajuda')}>?</button>
  <button class="trigger help" class:compact onclick={() => tools.run('about')} title={t('Sobre o Papa Yankee Logger: licença e créditos')} aria-label={t('Sobre o Papa Yankee Logger')}>ⓘ</button>
  {#if open}
    <div class="drop" role="menu" use:fit>
      {#each ITEMS as it, i (i)}
        {#if it}
          <button role="menuitem" onclick={() => choose(it[0])}><span class="ic">{it[1]}</span>{it[2]}</button>
        {:else}
          <hr />
        {/if}
      {/each}
    </div>
  {/if}
</div>

<style>
  .help {
    margin-left: 4px;
    font-weight: 700;
    min-width: 28px;
  }
  .menu {
    position: relative;
  }
  .trigger {
    padding: 4px 10px;
    font-size: 12px;
    font-weight: 600;
    background: transparent;
    border-color: var(--line);
    color: var(--text);
  }
  .trigger.sel,
  .trigger:hover {
    background: var(--panel-2);
  }
  .drop {
    position: absolute;
    top: calc(100% + 4px);
    left: 0;
    z-index: 60;
    min-width: 250px;
    background: var(--s-pop, #0f1d33);
    border: 1px solid var(--line-2);
    border-radius: 6px;
    box-shadow: 0 10px 30px #000a;
    padding: 4px;
    display: flex;
    flex-direction: column;
  }
  .drop button {
    display: flex;
    gap: 10px;
    align-items: center;
    text-align: left;
    padding: 5px 10px;
    border: none;
    background: transparent;
    font-size: 13px;
    border-radius: 4px;
    color: var(--text);
  }
  .drop button:hover {
    background: var(--s-hi, #1d3a63);
  }
  .ic {
    width: 18px;
    text-align: center;
    color: var(--muted);
    font-size: 12px;
  }
  hr {
    border: none;
    border-top: 1px solid var(--line);
    margin: 3px 4px;
  }
  .trigger {
    white-space: nowrap;
  }
  .drop {
    overflow-y: auto;
  }
  .drop > * {
    flex: none;
  }
</style>
