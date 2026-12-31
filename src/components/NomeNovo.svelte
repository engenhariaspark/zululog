<script lang="ts">
  import { t } from '../lib/i18n';
  import { marcarNomeVisto } from '../lib/nomenovo';
  import Modal from './Modal.svelte';

  /** Explica a troca de nome a quem já usava o ZuluLog. */
  let { onclose }: { onclose: () => void } = $props();
  const ok = () => {
    marcarNomeVisto();
    onclose();
  };
</script>

<Modal title={t('O ZuluLog agora é Papa Yankee Logger')} onclose={ok} width="520px">
  <p>{t('É o mesmo programa, do mesmo autor (PR8EP), com nome e ícone novos.')}</p>
  <p>{t('Por que mudou: já existia outro produto chamado ZuluLog, sem relação com este. O nome novo evita confusão. Papa Yankee é PY, o prefixo brasileiro mais conhecido no rádio.')}</p>
  <p><b>{t('Seu log, suas senhas, configurações e backups continuam no mesmo lugar. Não precisa fazer nada.')}</b></p>

  {#snippet footer()}
    <span style="flex: 1"></span>
    <button class="primary" onclick={ok}>{t('Entendi')}</button>
  {/snippet}
</Modal>
