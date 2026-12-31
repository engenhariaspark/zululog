<script lang="ts">
  import { t } from '../lib/i18n';
  import { BANDS, MODES } from '../lib/bands';
  import { keyName, pttKeyAllowed, type Prefs } from '../lib/prefs';
  import { voice } from '../lib/voice.svelte';

  /** Preferências: bandas e modos que aparecem no QSO, limpar ao girar o VFO e tecla de PTT. */
  let { pf = $bindable() }: { pf: Prefs } = $props();

  const flip = (list: string[], v: string) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  let keyMsg = $state('');
  function grab(e: KeyboardEvent) {
    if (e.key === 'Tab') return;
    e.preventDefault();
    const k = keyName(e);
    if (e.key === 'Escape') return;
    if (!pttKeyAllowed(k)) {
      keyMsg = t('A tecla {0} atrapalha digitar o QSO. Use, por exemplo, \\ , Pause, F12 ou uma tecla do teclado numérico.', k);
      return;
    }
    keyMsg = '';
    pf.pttKey = k;
  }
  const lineName = $derived(voice.cfg.ptt === 'dtr' ? 'DTR' : voice.cfg.ptt === 'rts' ? 'RTS' : 'CAT');
</script>

<h4>
  {t('Bandas preferidas')}
  <button class="small ghost" onclick={() => (pf.bands = [])}>{t('Mostrar todas')}</button>
</h4>
<p class="muted hint">{t('Marque só as bandas que você usa: a lista de bandas do QSO fica curta. Nenhuma marcada = todas.')}</p>
<div class="chips">
  {#each BANDS as b (b.band)}
    <label class="chip" class:on={pf.bands.includes(b.band)}><input type="checkbox" checked={pf.bands.includes(b.band)} onchange={() => (pf.bands = flip(pf.bands, b.band))} />{b.band}</label>
  {/each}
</div>
<label class="ck"><input type="checkbox" bind:checked={pf.clusterBands} disabled={!pf.bands.length} /> {t('No DX Cluster, mostrar só spots das bandas preferidas')}</label>

<h4>
  {t('Modos preferidos')}
  <button class="small ghost" onclick={() => (pf.modes = [])}>{t('Mostrar todos')}</button>
</h4>
<p class="muted hint">{t('Os modos marcados aparecem na lista do QSO. Nenhum marcado = todos. O modo que vier do rádio ou de um spot aparece sempre.')}</p>
<div class="chips">
  {#each MODES as m (m.mode)}
    <label class="chip" class:on={pf.modes.includes(m.mode)}><input type="checkbox" checked={pf.modes.includes(m.mode)} onchange={() => (pf.modes = flip(pf.modes, m.mode))} />{m.mode}</label>
  {/each}
</div>

<h4>{t('Girar o VFO')}</h4>
<label class="ck">
  <input type="checkbox" bind:checked={pf.clearOnQsy} />
  {t('Limpar o QSO digitado e não gravado quando o rádio andar mais de')}
  <input class="mono khz" type="number" min="1" max="1000" bind:value={pf.qsyKHz} /> kHz
</label>
<p class="muted hint">{t('Bom para procurar estações (S&P): girou o dial, o indicativo de antes sai sozinho. Só vale com o rádio ligado pelo CAT. Spot clicado e WSJT-X não contam.')}</p>

<h4>{t('PTT pelo teclado')}</h4>
<div class="pttrow">
  <label
    >{t('Tecla')}
    <input class="mono key" data-pttcapture readonly value={pf.pttKey} placeholder={t('clique e aperte a tecla')} onkeydown={grab} />
  </label>
  <button class="small ghost" onclick={() => (pf.pttKey = '')} disabled={!pf.pttKey}>{t('Desligar')}</button>
  <label class="ck"><input type="checkbox" bind:checked={pf.pttToggle} disabled={!pf.pttKey} /> {t('Apertar uma vez transmite, outra vez para (sem segurar)')}</label>
</div>
{#if keyMsg}<p class="error">{keyMsg}</p>{/if}
<p class="muted hint">
  {t('Segure a tecla para transmitir pela linha {0} (a mesma das mensagens de voz, aba Voz). Ela para sozinha em 3 minutos, ao soltar a tecla e se o Papa Yankee Logger perder o foco.', lineName)}
</p>

<style>
  .chips {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    max-height: 150px;
    overflow: auto;
    margin-bottom: 6px;
  }
  .chip {
    display: inline-flex;
    flex-direction: row;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
    align-items: center;
    gap: 3px;
    padding: 2px 8px 2px 4px;
    border: 1px solid var(--line);
    border-radius: 999px;
    font-size: 12px;
    cursor: pointer;
  }
  .chip.on {
    border-color: var(--accent, #3b82f6);
    background: color-mix(in srgb, var(--accent, #3b82f6) 18%, transparent);
  }
  .chip input {
    margin: 0;
    width: auto;
  }
  .ck .khz {
    width: 70px;
  }
  .key {
    width: 150px;
    cursor: pointer;
  }
  .pttrow {
    display: flex;
    align-items: end;
    gap: 10px;
    flex-wrap: wrap;
  }
  h4 {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 14px 0 4px;
  }
  .hint {
    font-size: 12px;
    margin: 2px 0 6px;
  }
  .ck {
    display: flex;
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
  }
  .ck input[type='checkbox'] {
    width: auto;
  }
  .hint,
  h4,
  .pttrow {
    flex: none;
  }
  .error {
    color: var(--bad, #f87171);
    font-size: 12px;
  }
</style>
