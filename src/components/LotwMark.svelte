<script lang="ts">
  import { t } from '../lib/i18n';
  import { lotwActivity } from '../lib/lotwact.svelte';

  /** "L" pequeno nas listas: a estação manda o log ao LoTW (só com a lista da ARRL baixada). */
  let { call }: { call: string } = $props();
  const st = $derived(lotwActivity.status(call));
</script>

{#if st?.level === 'recente'}<i class="l" title={st.days === 0 ? t('LoTW: enviou hoje') : t('LoTW: enviou há {0} dias', st.days)}>L</i>
{:else if st?.level === 'antigo'}<i class="l old" title={t('LoTW: último envio {0}', st.date!.split('-').reverse().join('/'))}>L</i>{/if}

<style>
  .l {
    display: inline-block;
    flex: none;
    vertical-align: 1px;
    font: 700 9px/12px system-ui, sans-serif;
    width: 12px;
    text-align: center;
    border-radius: 3px;
    background: #16a34a;
    color: #fff;
  }
  .l.old {
    background: transparent;
    color: #fbbf24;
    box-shadow: inset 0 0 0 1px #fbbf24;
  }
</style>
