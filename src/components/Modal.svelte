<script lang="ts">
  import { t } from '../lib/i18n';
  import type { Snippet } from 'svelte';

  let {
    title,
    onclose,
    children,
    footer,
    width,
  }: { title: string; onclose: () => void; children: Snippet; footer?: Snippet; width?: string } = $props();

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape') {
      e.stopPropagation();
      onclose();
    }
  }
</script>

<div class="backdrop" onkeydown={onKey} role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="dialog panel" style:width={width} role="dialog" aria-modal="true" aria-label={title}>
    <div class="panel-title">
      {title}
      <button class="ghost x" onclick={onclose} aria-label={t('Fechar')}>✕</button>
    </div>
    <div class="content">{@render children()}</div>
    {#if footer}<div class="footer">{@render footer()}</div>{/if}
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: #02081499;
    backdrop-filter: blur(3px);
    display: grid;
    place-items: center;
    z-index: 50;
  }
  .dialog {
    width: min(640px, 92vw);
    max-height: 88vh;
    display: flex;
    flex-direction: column;
    box-shadow: 0 20px 60px #000a;
  }
  .x {
    margin-left: auto;
    padding: 2px 8px;
  }
  .content {
    padding: 16px;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .footer {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    padding: 12px 16px;
    border-top: 1px solid var(--line);
  }
</style>
