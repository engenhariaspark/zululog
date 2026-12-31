<script lang="ts">
  import { tick } from 'svelte';
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { callsIn } from '../lib/notecalls';
  import { notes } from '../lib/notes.svelte';

  /** Janelinha por cima da tela, sem travar o resto: dá para anotar e operar ao mesmo tempo. */
  let area = $state<HTMLTextAreaElement>();
  let box = $state<HTMLElement>();
  let pos = $state<{ x: number; y: number } | null>(null);
  let sure = $state(false);
  const calls = $derived(callsIn(notes.text));

  $effect(() => {
    if (!notes.open || !area) return;
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  });

  async function stamp() {
    if (!area) return;
    const at = area.selectionStart;
    const before = notes.text.slice(0, at);
    const add = (before && !before.endsWith('\n') ? '\n' : '') + notes.stamp();
    notes.set(before + add + notes.text.slice(area.selectionEnd));
    await tick();
    area.focus();
    area.setSelectionRange(at + add.length, at + add.length);
  }
  function clear() {
    if (sure) notes.set('');
    sure = !sure;
    area?.focus();
  }
  function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape') return;
    e.stopPropagation();
    notes.open = false;
  }
  function grab(e: PointerEvent) {
    if ((e.target as HTMLElement).closest('button') || !box) return;
    const r = box.getBoundingClientRect();
    const [dx, dy] = [e.clientX - r.left, e.clientY - r.top];
    const move = (m: PointerEvent) =>
      (pos = { x: Math.max(0, Math.min(innerWidth - r.width, m.clientX - dx)), y: Math.max(0, Math.min(innerHeight - 40, m.clientY - dy)) });
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  }
</script>

{#if notes.open}
  <div bind:this={box} class="notes panel" style={pos ? `left:${pos.x}px;top:${pos.y}px;right:auto;bottom:auto` : ''} role="dialog" tabindex="-1" aria-label={t('Bloco de notas')} onkeydown={onKey}>
    <div class="panel-title" role="presentation" onpointerdown={grab}>
      {t('Bloco de notas')}
      <button class="ghost x" onclick={() => (notes.open = false)} aria-label={t('Fechar')} title={t('Fechar (o texto fica guardado)')}>✕</button>
    </div>
    <textarea bind:this={area} class="mono" value={notes.text} oninput={(e) => { sure = false; notes.set(e.currentTarget.value); }} spellcheck="false" placeholder={t('Anote pedaços de indicativo, frequências, combinados…')} aria-label={t('Bloco de notas')}></textarea>
    {#if notes.failed}<p class="err">{t('Não consegui guardar: o texto some ao fechar o Papa Yankee Logger.')}</p>{/if}
    {#if calls.length}
      <div class="calls">
        {#each calls as c (c)}<button class="mono" onclick={() => app.setCall(c)} title={t('Levar {0} para o QSO', c)}>{c}</button>{/each}
      </div>
    {/if}
    <div class="foot">
      <button onclick={stamp} title={t('Escreve a hora UTC, a frequência e o modo de agora')}>{t('+ Hora e frequência')}</button>
      <button class="ghost" class:sure disabled={!notes.text} onclick={clear} onblur={() => (sure = false)}>{sure ? t('Apagar tudo mesmo?') : t('Limpar')}</button>
    </div>
  </div>
{/if}

<style>
  .notes {
    position: fixed;
    right: 24px;
    bottom: 48px;
    z-index: 45;
    width: 360px;
    height: 340px;
    display: flex;
    flex-direction: column;
    box-shadow: 0 16px 48px #000c;
  }
  .panel-title {
    cursor: move;
    touch-action: none;
    user-select: none;
  }
  .x {
    margin-left: auto;
    padding: 2px 8px;
  }
  textarea {
    flex: 1;
    min-height: 0;
    width: calc(100% - 20px);
    box-sizing: border-box;
    margin: 10px 10px 0;
    resize: none;
    font-size: 14px;
    line-height: 1.5;
  }
  .calls {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    padding: 8px 10px 0;
  }
  .calls button {
    padding: 2px 8px;
    font-size: 12px;
  }
  .foot {
    display: flex;
    justify-content: space-between;
    padding: 8px 10px 10px;
  }
  .foot button {
    padding: 4px 10px;
    font-size: 12px;
  }
  .sure,
  .err {
    color: var(--bad, #f87171);
  }
  .err {
    margin: 6px 10px 0;
    font-size: 12px;
  }
</style>
