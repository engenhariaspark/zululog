<script lang="ts">
  import { t } from '../lib/i18n';
  import { lotwActivity } from '../lib/lotwact.svelte';

  /** Selo com o último envio do indicativo ao LoTW (só aparece com a lista da ARRL baixada). */
  let { call }: { call: string } = $props();
  const st = $derived(lotwActivity.status(call));
  const br = (d: string) => d.split('-').reverse().join('/');
  const text = $derived.by(() => {
    if (!st) return '';
    if (st.level === 'nunca') return t('Não usa o LoTW');
    if (st.level === 'recente') return st.days === 0 ? t('LoTW: enviou hoje') : t('LoTW: enviou há {0} dias', st.days);
    if (st.level === 'antigo') return t('LoTW: último envio {0}', br(st.date!));
    return t('LoTW parado desde {0}', st.date!.slice(0, 4));
  });
  const tip = $derived(
    !st
      ? ''
      : st.level === 'recente'
        ? t('Envia o log ao LoTW com frequência: vale esperar a confirmação por lá.')
        : st.level === 'nunca'
          ? t('Não aparece na lista de usuários do LoTW: para confirmar, mande cartão ou eQSL.')
          : t('Último envio ao LoTW em {0}: a confirmação pode demorar ou não vir; o cartão é mais garantido.', br(st.date!)),
  );
</script>

{#if st}<em class="lotw {st.level}" title={tip}>{text}</em>{/if}

<style>
  .lotw {
    font-style: normal;
    font-size: 11px;
    padding: 1px 7px;
    border-radius: 9px;
    white-space: nowrap;
    border: 1px solid currentColor;
  }
  .recente {
    color: var(--t-ok, #4ade80);
  }
  .antigo {
    color: var(--t-warn, #fbbf24);
  }
  .parado {
    color: var(--t-bad, #f87171);
  }
  .nunca {
    color: var(--muted);
  }
</style>
