<script lang="ts">
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { keyer } from '../lib/keyer.svelte';
  import { modeGroup } from '../lib/bands';
  import { voice } from '../lib/voice.svelte';

  /** Barra das mensagens de voz: Ctrl+F1–F8 em fonia, Esc para. */
  const phone = $derived(modeGroup(app.draft.mode) === 'PHONE');
  const show = $derived(voice.on && (phone || !keyer.on));

  function onKey(e: KeyboardEvent) {
    if (!show) return;
    const m = /^F([1-8])$/.exec(e.key);
    if (m && e.ctrlKey && !e.altKey) {
      e.preventDefault();
      e.stopImmediatePropagation();
      // tecla segurada repete sozinha: ficaria ligando e parando a mensagem
      if (!e.repeat) void voice.play(Number(m[1]) - 1);
    } else if (e.key === 'Escape' && voice.playing !== null) {
      e.preventDefault();
      e.stopImmediatePropagation();
      void voice.stop();
    }
  }
</script>

<svelte:window onkeydowncapture={onKey} />

{#if show}
  <div class="vbar" class:tx={voice.playing !== null}>
    <span class="tag" title={voice.error || t('Mensagens de voz')}>{voice.playing !== null ? 'TX' : t('VOZ')}{#if voice.error}<b class="err">!</b>{/if}</span>
    {#each voice.cfg.labels as l, i (i)}
      <button class="mem" class:on={voice.playing === i} class:empty={!voice.durs[i]} onclick={() => voice.play(i)} title={voice.durs[i] ? `Ctrl+F${i + 1} · ${voice.durs[i].toFixed(1)} s` : t('F{0} vazia', i + 1)}>
        <small>F{i + 1}</small>{l || '—'}
      </button>
    {/each}
    <button class="stop" disabled={voice.playing === null} onclick={() => voice.stop()} title="Esc">■ {t('Parar')}</button>
    {#if voice.error}<span class="msg" title={voice.error}>{voice.error}</span>{/if}
    <button class="cfg" onclick={() => app.openSettings('voz')} title={t('Configurar a voz')}>⚙</button>
  </div>
{/if}

<style>
  .vbar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 6px;
    border: 1px solid var(--line-2);
    border-radius: 6px;
    background: var(--panel, #111827);
    flex-wrap: wrap;
  }
  .vbar.tx {
    border-color: var(--f-bad, #ef4444);
    box-shadow: 0 0 0 1px #ef444466;
  }
  .tag {
    font-weight: 700;
    font-size: 11px;
    padding: 0 6px;
    color: var(--t-warn, #f59e0b);
  }
  .tx .tag {
    color: var(--t-bad, #ef4444);
  }
  .err {
    color: var(--t-bad, #ef4444);
    margin-left: 2px;
  }
  .mem {
    padding: 2px 8px;
    font-size: 12px;
    display: inline-flex;
    gap: 4px;
    align-items: baseline;
  }
  .mem small {
    color: var(--dim);
    font-size: 10px;
  }
  .mem.on {
    background: var(--f-bad, #ef4444);
    color: #fff;
  }
  .mem.empty {
    opacity: 0.5;
  }
  .stop {
    padding: 2px 8px;
    font-size: 12px;
  }
  .msg {
    font-size: 11px;
    color: var(--t-bad, #ef4444);
    max-width: 260px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .cfg {
    margin-left: auto;
    background: transparent;
    padding: 2px 6px;
  }
</style>
