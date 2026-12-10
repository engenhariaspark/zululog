<script lang="ts">
  import { onMount } from 'svelte';
  import { t } from '../lib/i18n';
  import { cwdec } from '../lib/cwdec.svelte';
  import { isTauri } from '../lib/store';

  /** Ajustes do Decodificador de CW: placa de som (interna ou interface externa), tom e sensibilidade. */
  let { compact = false }: { compact?: boolean } = $props();
  const c = cwdec.cfg;
  const named = $derived(cwdec.inputs.some((d) => d.named));
  const missing = $derived(!!c.inputId && !cwdec.inputs.some((d) => d.id === c.inputId));
  onMount(() => void cwdec.refreshDevices());
</script>

<div class="cdf" class:compact>
  <label class="dev"
    >{t('Placa de som do rádio (entrada)')}
    <span class="pick">
      <select value={c.inputId} onchange={(e) => cwdec.setInput((e.target as HTMLSelectElement).value)}>
        <option value="">{t('Padrão do Windows')}</option>
        {#each cwdec.inputs as d (d.id)}<option value={d.id}>{d.label}</option>{/each}
        {#if missing}<option value={c.inputId}>{t('(placa escolhida antes, não encontrada agora)')}</option>{/if}
      </select>
      <button class="ghost small" onclick={() => cwdec.refreshDevices(true)} title={t('Procurar de novo (liga a interface antes)')}>🔄</button>
    </span>
  </label>
  <label title={t('O tom do CW configurado no rádio. Em CW o rádio mostra a frequência que soa neste tom.')}
    >{t('Tom do CW (Hz)')}<input type="number" min="300" max="1200" step="10" style="width:80px" bind:value={c.pitch} onchange={() => cwdec.save()} /></label
  >
  <label title={t('Mais para a direita pega sinais mais fracos (e mais lixo)')}
    >{t('Sensibilidade')}<input type="range" min="3" max="15" step="1" style="direction:rtl" bind:value={c.thresholdDb} onchange={() => cwdec.save()} /></label
  >
  {#if !compact}
    <label>{t('Faixa do áudio (Hz)')}
      <span class="pick">
        <input type="number" min="100" max="1500" step="50" style="width:80px" bind:value={c.lowHz} onchange={() => cwdec.save()} />
        –
        <input type="number" min="800" max="3800" step="50" style="width:80px" bind:value={c.highHz} onchange={() => cwdec.save()} />
      </span>
    </label>
  {/if}
  <label class="chk"><input type="checkbox" bind:checked={c.toCluster} onchange={() => cwdec.save()} />{t('Indicativos no cluster')}</label>
  <label class="chk"><input type="checkbox" bind:checked={c.autoStart} onchange={() => cwdec.save()} />{t('Ligar ao abrir o ZuluLog')}</label>
</div>
{#if isTauri() && !cwdec.inputs.length}
  <p class="note warn">{t('O Windows não mostrou nenhuma entrada de áudio. Ligue o rádio ou a interface no USB e clique em 🔄.')}</p>
{:else if !named && !isTauri()}
  <p class="note">
    <button class="ghost small" onclick={() => cwdec.refreshDevices(true)}>{t('Mostrar os nomes das placas de som')}</button>
    {t('O Windows só mostra os nomes depois de liberar o áudio uma vez.')}
  </p>
{/if}
{#if !compact}
  <p class="note">
    {t('Escolha a entrada onde chega o áudio do receptor: a placa USB do próprio rádio (ex.: "USB Audio CODEC" do FT-710, IC-7300) ou a interface externa (SignaLink, Digirig, RigBlaster ou outra placa USB). Ligue a interface antes de abrir a lista e clique em 🔄 se ela não aparecer.')}
  </p>
{/if}

<style>
  .cdf {
    display: flex;
    flex-wrap: wrap;
    gap: 10px 14px;
    align-items: flex-end;
  }
  .cdf label {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    color: var(--muted);
  }
  .cdf label.chk {
    flex-direction: row;
    align-items: center;
    gap: 4px;
    padding-bottom: 6px;
    white-space: nowrap;
  }
  .pick {
    display: flex;
    gap: 4px;
    align-items: center;
  }
  .dev select {
    min-width: 260px;
    max-width: 380px;
  }
  .note.warn {
    color: var(--warn);
  }
  .note {
    font-size: 12px;
    color: var(--dim);
    margin: 6px 0 0;
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
  }
</style>
