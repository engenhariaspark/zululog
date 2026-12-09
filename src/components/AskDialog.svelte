<script lang="ts">
  import { t } from '../lib/i18n';
  import { asker } from '../lib/ask.svelte';
  import Modal from './Modal.svelte';
</script>

{#if asker.text !== null}
  <Modal title={t('Confirmar')} onclose={() => asker.answer(false)}>
    <p class="q">{asker.text}</p>
    {#snippet footer()}
      <button class="ghost" onclick={() => asker.answer(false)}>{t('Cancelar')}</button>
      <!-- svelte-ignore a11y_autofocus -->
      <button class={asker.danger ? 'danger primary' : 'primary'} autofocus onclick={() => asker.answer(true)}>{t('Sim')}</button>
    {/snippet}
  </Modal>
{/if}

<style>
  .q {
    margin: 0;
    font-size: 14px;
    line-height: 1.5;
    white-space: pre-line;
  }
</style>
