<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { t } from '../../lib/i18n';
  import { cwdec } from '../../lib/cwdec.svelte';
  import { audioDevices } from '../../lib/voice.svelte';
  import { rig } from '../../lib/rig.svelte';
  import { app } from '../../lib/app.svelte';
  import { toSpotItem } from '../../lib/spots';

  /** Decodificador de CW: cascata do áudio + uma linha de texto por sinal + indicativos achados. */
  const c = cwdec.cfg;
  let inputs = $state<MediaDeviceInfo[]>([]);
  let canvas: HTMLCanvasElement | undefined = $state();
  let span = $state({ first: 0, bin: 1, n: 1 });
  let fileInput: HTMLInputElement | undefined = $state();
  const H = 180;

  async function loadDevices() {
    inputs = (await audioDevices().catch(() => ({ inputs: [] as MediaDeviceInfo[] }))).inputs;
  }

  /** dB acima do ruído → cor (azul escuro → ciano → amarelo → vermelho) */
  function color(db: number): [number, number, number] {
    const x = Math.max(0, Math.min(1, db / 30));
    if (x < 0.33) return [0, Math.round(40 + x * 3 * 120), Math.round(80 + x * 3 * 140)];
    if (x < 0.66) return [Math.round((x - 0.33) * 3 * 255), Math.round(160 + (x - 0.33) * 3 * 95), Math.round(220 - (x - 0.33) * 3 * 220)];
    return [255, Math.round(255 - (x - 0.66) * 3 * 200), 0];
  }

  function draw(db: Float32Array, bin: number, first: number) {
    if (!canvas) return;
    if (canvas.width !== db.length) {
      canvas.width = db.length;
      canvas.height = H;
    }
    if (span.n !== db.length || span.first !== first) span = { first, bin, n: db.length };
    const g = canvas.getContext('2d');
    if (!g) return;
    g.drawImage(canvas, 0, 1);
    const row = g.createImageData(db.length, 1);
    for (let i = 0; i < db.length; i++) {
      const [r, gg, b] = color(db[i]);
      row.data[i * 4] = r;
      row.data[i * 4 + 1] = gg;
      row.data[i * 4 + 2] = b;
      row.data[i * 4 + 3] = 255;
    }
    g.putImageData(row, 0, 0);
  }

  onMount(() => {
    cwdec.onSpectrum = draw;
    void loadDevices();
  });
  onDestroy(() => (cwdec.onSpectrum = null));

  const pos = (hz: number) => ((hz - span.first) / (span.bin * span.n)) * 100;
  const ticks = $derived.by(() => {
    const out: number[] = [];
    const lo = span.first;
    const hi = span.first + span.bin * span.n;
    for (let f = Math.ceil(lo / 250) * 250; f < hi; f += 250) out.push(f);
    return out;
  });

  const rows = $derived(
    [...cwdec.channels]
      .filter((ch) => ch.confident || ch.key)
      .sort((a, b) => a.hz - b.hz),
  );
  const fmt = (hz: number) => {
    const k = cwdec.freqKhzOf(hz);
    return k === null ? `${Math.round(hz)} Hz` : k.toFixed(1);
  };
  /** só o fim do texto, que é o que interessa */
  const tail = (s: string) => s.slice(-90);

  function tune(hz: number) {
    const k = cwdec.freqKhzOf(hz);
    if (k !== null) void rig.setFreq(k * 1000);
  }

  function useCall(f: (typeof cwdec.found)[number]) {
    if (f.freqKhz === null) {
      app.setCall(f.call);
      return;
    }
    const s = toSpotItem({ spotter: '', freqKhz: f.freqKhz, call: f.call, comment: 'CW', time: '' });
    if (s) app.takeSpot(s);
  }

  async function pickFile(e: Event) {
    const f = (e.target as HTMLInputElement).files?.[0];
    (e.target as HTMLInputElement).value = '';
    if (f) await cwdec.decodeFile(f);
  }

  const ago = (at: number) => {
    const m = Math.round((Date.now() - at) / 60000);
    return m < 1 ? t('agora') : t('{0} min', m);
  };
</script>

<div class="tool cwd">
  <div class="row">
    {#if cwdec.running}
      <button class="primary" onclick={() => cwdec.stop()}>{t('■ Parar')}</button>
    {:else}
      <button class="primary" onclick={() => cwdec.start().then(loadDevices)} disabled={cwdec.fileBusy}>{t('▶ Ligar')}</button>
    {/if}
    <label
      >{t('Áudio do rádio')}
      <select bind:value={c.inputId} onchange={() => cwdec.save()} disabled={cwdec.running}>
        <option value="">{t('Padrão do Windows')}</option>
        {#each inputs as d (d.deviceId)}
          {#if d.deviceId && d.deviceId !== 'default'}<option value={d.deviceId}>{d.label || d.deviceId.slice(0, 8)}</option>{/if}
        {/each}
      </select>
    </label>
    <label title={t('O tom do CW configurado no rádio. Em CW o rádio mostra a frequência que soa neste tom.')}
      >{t('Tom do CW (Hz)')}<input type="number" min="300" max="1200" step="10" style="width:80px" bind:value={c.pitch} onchange={() => cwdec.save()} /></label
    >
    <label title={t('Quanto menor, mais sinais fracos (e mais lixo)')}
      >{t('Sensibilidade')}<input type="range" min="3" max="15" step="1" style="direction:rtl" bind:value={c.thresholdDb} onchange={() => cwdec.save()} /></label
    >
    <label class="chk"><input type="checkbox" bind:checked={c.toCluster} onchange={() => cwdec.save()} />{t('Indicativos no cluster')}</label>
    <label class="chk"><input type="checkbox" bind:checked={c.autoStart} onchange={() => cwdec.save()} />{t('Ligar ao abrir o ZuluLog')}</label>
    <span class="sp"></span>
    {#if cwdec.fileBusy}
      <button onclick={() => cwdec.cancelFile()}>{t('Parar arquivo')}</button>
    {:else}
      <button onclick={() => fileInput?.click()} title={t('Decodificar uma gravação (WAV, MP3…) para testar sem o rádio')}>{t('Abrir gravação…')}</button>
    {/if}
    <button onclick={() => cwdec.clear()}>{t('Limpar')}</button>
    <input bind:this={fileInput} type="file" accept="audio/*,.wav,.mp3,.ogg,.flac" hidden onchange={pickFile} />
  </div>

  <div class="status">
    {#if cwdec.error}<span class="err">{cwdec.error}</span>
    {:else if cwdec.fileBusy}{t('Decodificando a gravação…')}
    {:else if !cwdec.running}{t('Desligado. Ligue para ouvir o áudio do rádio.')}
    {:else if rig.live.connected}{t('Ouvindo · rádio em {0} kHz {1}', (rig.live.freqHz / 1000).toFixed(1), rig.live.mode)}
    {:else}{t('Ouvindo · sem rádio ligado: frequência só no áudio (Hz) e nada vai para o cluster')}{/if}
    <span class="hint">{t('Dica: abra o filtro do rádio (2,4–3 kHz) para ver vários sinais de uma vez.')}</span>
  </div>

  <div class="main">
    <div class="left">
      <div class="wf">
        <canvas bind:this={canvas} width="160" height={H}></canvas>
        {#each rows as ch (ch.id)}
          <span class="mk" class:on={ch.key} style:left="{pos(ch.hz)}%" title={`${Math.round(ch.hz)} Hz · ${ch.wpm} PPM`}>▼</span>
        {/each}
      </div>
      <div class="axis">
        {#each ticks as f (f)}<span style:left="{pos(f)}%">{f}</span>{/each}
      </div>

      <div class="chans">
        {#each rows as ch (ch.id)}
          <button class="ch" onclick={() => tune(ch.hz)} title={t('Clique para sintonizar o rádio neste sinal')}>
            <span class="led" class:on={ch.key}></span>
            <span class="f mono">{fmt(ch.hz)}</span>
            <span class="w">{ch.wpm} {t('PPM')}</span>
            <span class="w">{ch.snr} dB</span>
            <span class="txt mono">{tail(ch.text)}</span>
          </button>
        {:else}
          <p class="hint empty">{t('Nenhum sinal de CW ainda.')}</p>
        {/each}
      </div>
    </div>

    <div class="found">
      <div class="ft">{t('Indicativos achados')}</div>
      {#each cwdec.found as f (f.at + f.call)}
        <button class="fc" onclick={() => useCall(f)} title={t('Clique para sintonizar e preencher o QSO')}>
          <b class="mono">{f.call}</b>
          {#if f.cq}<span class="cq">CQ</span>{/if}
          <span class="mono">{f.freqKhz !== null ? f.freqKhz.toFixed(1) : `${Math.round(f.hz)} Hz`}</span>
          <span class="dim">{f.wpm} {t('PPM')} · {f.snr} dB · {ago(f.at)}</span>
        </button>
      {:else}
        <p class="hint">{t('Os indicativos aparecem aqui quando alguém chama CQ, passa DE ou repete o indicativo.')}</p>
      {/each}
    </div>
  </div>
</div>

<style>
  .cwd {
    display: flex;
    flex-direction: column;
    gap: 8px;
    min-height: 0;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: flex-end;
  }
  .row label {
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-size: 12px;
    color: var(--muted);
  }
  .row label.chk {
    white-space: nowrap;
    flex-direction: row;
    align-items: center;
    gap: 4px;
    padding-bottom: 6px;
  }
  .sp {
    flex: 1;
  }
  .status {
    font-size: 12px;
    color: var(--muted);
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
  }
  .err {
    color: var(--warn);
  }
  .main {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr 280px;
    gap: 10px;
  }
  .left {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .wf {
    position: relative;
    height: 180px;
    border: 1px solid var(--line);
    border-radius: var(--radius);
    overflow: hidden;
    background: #001428;
  }
  .wf canvas {
    width: 100%;
    height: 100%;
    image-rendering: pixelated;
    display: block;
  }
  .mk {
    position: absolute;
    top: 0;
    transform: translateX(-50%);
    font-size: 11px;
    color: #fff8;
    pointer-events: none;
  }
  .mk.on {
    color: var(--ok);
  }
  .axis {
    position: relative;
    height: 16px;
    font-size: 10px;
    color: var(--dim);
  }
  .axis span {
    position: absolute;
    transform: translateX(-50%);
  }
  .chans {
    flex: 1;
    min-height: 0;
    overflow: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 4px;
  }
  .ch {
    display: grid;
    grid-template-columns: 10px 84px 60px 48px 1fr;
    gap: 8px;
    align-items: center;
    text-align: left;
    padding: 3px 8px;
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .ch:hover {
    border-color: var(--accent);
  }
  .led {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--line-2);
  }
  .led.on {
    background: var(--ok);
    box-shadow: 0 0 6px var(--ok);
  }
  .f {
    color: var(--accent);
  }
  .w {
    font-size: 11px;
    color: var(--muted);
  }
  .txt {
    white-space: nowrap;
    overflow: hidden;
    direction: rtl;
    text-align: left;
    unicode-bidi: plaintext;
    font-size: 14px;
    color: var(--text);
  }
  .empty {
    padding: 10px;
  }
  .found {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-height: 0;
    overflow: auto;
    border-left: 1px solid var(--line);
    padding-left: 10px;
  }
  .ft {
    font-weight: 600;
    font-size: 13px;
    margin-bottom: 4px;
  }
  .fc {
    display: grid;
    grid-template-columns: 1fr auto auto;
    gap: 2px 8px;
    text-align: left;
    padding: 4px 8px;
    background: var(--panel-2);
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  .fc:hover {
    border-color: var(--accent);
  }
  .fc .dim {
    grid-column: 1 / -1;
    font-size: 11px;
    color: var(--dim);
  }
  .cq {
    font-size: 10px;
    padding: 0 4px;
    border-radius: 4px;
    background: var(--new);
    color: #000;
    align-self: center;
  }
  .hint {
    font-size: 12px;
    color: var(--dim);
  }
</style>
