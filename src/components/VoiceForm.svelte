<script lang="ts">
  import { t } from '../lib/i18n';
  import { onMount } from 'svelte';
  import { audioDevices, voice, VOICE_SLOTS, type PttLine } from '../lib/voice.svelte';

  /** Mensagens de voz: vale na hora (gravações e ajustes), sem precisar de Salvar. */
  let inputs = $state<MediaDeviceInfo[]>([]);
  let outputs = $state<MediaDeviceInfo[]>([]);
  const named = $derived(outputs.some((d) => d.label));
  const PTT: [PttLine, string][] = [
    ['cat', t('Pelo CAT do rádio (comando de transmitir)')],
    ['dtr', t('Linha DTR da porta do CAT')],
    ['rts', t('Linha RTS da porta do CAT')],
    ['vox', t('VOX do rádio (o Papa Yankee Logger não aperta o PTT)')],
  ];

  async function devices() {
    try {
      const d = await audioDevices();
      inputs = d.inputs;
      outputs = d.outputs;
    } catch {
      /* sem placas */
    }
  }
  /** Os nomes das placas só aparecem depois de liberar o microfone uma vez. */
  async function showNames() {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach((tr) => tr.stop());
    } catch (e) {
      voice.error = String(e);
    }
    await devices();
  }
  onMount(() => {
    void voice.init();
    void devices();
  });
  const save = () => voice.save();
</script>

<label class="ck big"><input type="checkbox" bind:checked={voice.cfg.enabled} onchange={save} /> {t('Usar mensagens de voz gravadas (Ctrl+F1–F8 em SSB, AM e FM)')}</label>

<div class="grid">
  <label>{t('PTT')}
    <select bind:value={voice.cfg.ptt} onchange={save}>
      {#each PTT as [v, l] (v)}<option value={v}>{l}</option>{/each}
    </select>
  </label>
  <label>{t('Placa de som do rádio (saída)')}
    <select bind:value={voice.cfg.outputId} onchange={save}>
      <option value="">{t('Padrão do Windows')}</option>
      {#each outputs.filter((d) => d.deviceId && d.deviceId !== 'default') as d, i (d.deviceId)}<option value={d.deviceId}>{d.label || t('Saída {0}', i + 1)}</option>{/each}
    </select>
  </label>
  <label>{t('Microfone para gravar')}
    <select bind:value={voice.cfg.inputId} onchange={save}>
      <option value="">{t('Padrão do Windows')}</option>
      {#each inputs.filter((d) => d.deviceId && d.deviceId !== 'default') as d, i (d.deviceId)}<option value={d.deviceId}>{d.label || t('Entrada {0}', i + 1)}</option>{/each}
    </select>
  </label>
  <div class="two">
    <label>{t('Espera antes (ms)')} <input class="mono" type="number" min="0" max="2000" bind:value={voice.cfg.leadMs} onchange={save} /></label>
    <label>{t('Espera depois (ms)')} <input class="mono" type="number" min="0" max="2000" bind:value={voice.cfg.tailMs} onchange={save} /></label>
  </div>
</div>
{#if !named}<button class="ghost small" onclick={showNames}>{t('Mostrar os nomes das placas de som')}</button>{/if}
<p class="note">
  {t('Escolha como saída a placa ligada ao rádio (ex.: "USB Audio CODEC" do IC-7300, FT-991 ou TS-590) e, no rádio, a entrada de áudio da USB/ACC para transmissão em fonia. Em PTT pelo CAT o rádio precisa estar ligado no Papa Yankee Logger.')}
</p>

<h4>{t('Mensagens')}</h4>
{#each Array(VOICE_SLOTS) as _, i (i)}
  <div class="row" class:rec={voice.recording === i}>
    <b class="mono k">F{i + 1}</b>
    <input class="lbl" bind:value={voice.cfg.labels[i]} oninput={() => (voice.cfg.std[i] = false)} onchange={save} placeholder={t('nome no botão')} />
    <span class="mono dur">{voice.durs[i] ? voice.durs[i].toFixed(1) + ' s' : t('vazia')}</span>
    <button class="ghost small" class:recbtn={voice.recording === i} disabled={voice.recording !== null && voice.recording !== i} onclick={() => voice.record(i)}>
      {voice.recording === i ? '■ ' + t('Parar a gravação') : '● ' + t('Gravar')}
    </button>
    <button class="ghost small" onclick={() => voice.loadFile(i)}>{t('Arquivo…')}</button>
    <button class="ghost small" disabled={!voice.durs[i]} onclick={() => voice.play(i, true)} title={t('Ouvir aqui, sem transmitir')}>▶ {t('Ouvir')}</button>
    <button class="ghost small" disabled={!voice.durs[i]} onclick={() => voice.remove(i)} title={t('Apagar a gravação')}>✕</button>
  </div>
{/each}
{#if voice.error}<p class="error">✖ {voice.error}</p>{/if}
<p class="note">{t('Grave falando perto do microfone, sem pausa no começo. Cada mensagem tem até 60 s. As gravações ficam neste computador. Esc para a mensagem e solta o PTT.')}</p>

<style>
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
    padding-bottom: 7px;
  }
  .ck input {
    width: auto;
  }
  .grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  h4 {
    margin: 12px 0 4px;
  }
  .row {
    display: flex;
    gap: 6px;
    align-items: center;
    margin: 3px 0;
  }
  .row.rec {
    outline: 1px solid #ef4444;
    border-radius: 4px;
  }
  .k {
    width: 28px;
  }
  .lbl {
    width: 130px;
  }
  .dur {
    width: 52px;
    font-size: 12px;
    color: var(--muted);
  }
  .recbtn {
    color: var(--t-bad, #ef4444);
  }
  .error {
    color: var(--bad, #ef4444);
  }
</style>
