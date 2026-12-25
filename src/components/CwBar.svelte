<script lang="ts">
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { keyer } from '../lib/keyer.svelte';
  import { voice } from '../lib/voice.svelte';
  import { modeGroup } from '../lib/bands';

  /** Barra do manipulador de CW: memórias F1–F8 (Ctrl+F1–F8), texto livre, velocidade e parar (Esc). */
  let free = $state('');

  function onKey(e: KeyboardEvent) {
    if (!keyer.on) return;
    // em fonia, com a voz ligada, Ctrl+F1–F8 são as mensagens de voz
    if (voice.on && modeGroup(app.draft.mode) === 'PHONE' && /^F[1-8]$/.test(e.key)) return;
    const m = /^F([1-8])$/.exec(e.key);
    if (m && e.ctrlKey && !e.altKey) {
      e.preventDefault();
      // tecla segurada repete sozinha: cada repetição poria mais um CQ na fila
      if (!e.repeat) keyer.sendMemory(Number(m[1]) - 1);
    } else if (e.key === 'Escape' && keyer.busy) {
      // Esc com CW saindo só para o CW (não limpa o QSO)
      e.preventDefault();
      e.stopImmediatePropagation();
      void keyer.stop();
    } else if (e.ctrlKey && (e.key === 'PageUp' || e.key === 'PageDown')) {
      e.preventDefault();
      void keyer.setWpm(keyer.cfg.wpm + (e.key === 'PageUp' ? 2 : -2));
    }
  }

  function sendFree(e: KeyboardEvent) {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    if (free.trim()) void keyer.send(free);
    free = '';
  }
</script>

<svelte:window onkeydowncapture={onKey} />

{#if keyer.on}
  <div class="cwbar" class:busy={keyer.busy}>
    <span class="tag" title={keyer.error ?? t('Manipulador de CW')}>CW{#if keyer.error}<b class="err">!</b>{/if}</span>
    {#each keyer.cfg.memories as m, i (i)}
      <button class="mem" onclick={() => keyer.sendMemory(i)} title={`Ctrl+F${i + 1}: ${m.text}`}><small>F{i + 1}</small>{m.label}</button>
    {/each}
    <input
      class="free mono"
      bind:value={free}
      onkeydown={sendFree}
      placeholder={t('texto livre + Enter')}
      spellcheck="false"
      aria-label={t('Texto de CW para mandar')}
    />
    <span class="wpm">
      <button onclick={() => keyer.setWpm(keyer.cfg.wpm - 2)} title="Ctrl+PgDn">−</button>
      <b class="mono">{keyer.cfg.wpm}</b><small>WPM</small>
      <button onclick={() => keyer.setWpm(keyer.cfg.wpm + 2)} title="Ctrl+PgUp">+</button>
    </span>
    <button class="stop" disabled={!keyer.busy} onclick={() => keyer.stop()} title="Esc">■ {t('Parar')}</button>
    <span class="now mono" title={keyer.sending}>{keyer.sending}</span>
    <button class="cfg" onclick={() => app.openSettings('cw')} title={t('Configurar o CW')}>⚙</button>
  </div>
{/if}

<style>
  .cwbar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 6px;
    background: var(--s-in, #0b1324);
    border: 1px solid var(--line-2);
    border-radius: 3px;
    font-size: 12px;
    min-width: 0;
  }
  .cwbar.busy {
    border-color: #f87171;
    box-shadow: 0 0 6px #f8717155;
  }
  .tag {
    font-weight: 800;
    color: #ffa726;
    padding: 0 4px;
  }
  .err {
    color: var(--t-bad, #f87171);
    margin-left: 2px;
  }
  .mem {
    padding: 2px 6px;
    font-size: 12px;
    white-space: nowrap;
  }
  .mem small {
    color: var(--dim);
    margin-right: 4px;
    font-size: 10px;
  }
  .free {
    flex: 1;
    min-width: 90px;
    padding: 2px 6px;
    font-size: 12px;
    text-transform: uppercase;
  }
  .wpm {
    display: flex;
    align-items: center;
    gap: 3px;
  }
  .wpm button {
    padding: 0 6px;
  }
  .wpm small {
    color: var(--dim);
    font-size: 10px;
  }
  .stop {
    padding: 2px 8px;
    color: var(--t-bad, #f87171);
  }
  .now {
    max-width: 180px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--t-bad, #f87171);
  }
  .cfg {
    padding: 2px 6px;
  }
</style>
