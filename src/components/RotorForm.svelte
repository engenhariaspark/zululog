<script lang="ts">
  import { t } from '../lib/i18n';
  import { onMount } from 'svelte';
  import { rig, type PortInfo } from '../lib/rig.svelte';
  import { MAX_DIRS, suggestedDirs, type RotorDir } from '../lib/rotordirs';
  import { ROTOR_KIND_LABEL, ROTOR_PRESETS, isSerialRotor, rotor, type RotorSettings } from '../lib/rotor.svelte';

  /** Configuração do rotor: modelo, porta COM ou rede, e teste. */
  let { r, grid }: { r: RotorSettings; grid: string } = $props();

  /** As direções na tela: as do operador ou, sem lista própria, as sugeridas. Mexeu numa, a lista passa a ser dele. */
  const dirs = $derived(r.dirs ?? suggestedDirs(grid));
  function setDir(i: number, d: Partial<RotorDir>) {
    r.dirs = dirs.map((x, j) => (j === i ? { ...x, ...d } : { ...x }));
  }
  const num = (e: Event) => (e.currentTarget as HTMLInputElement).value as unknown as number;

  let ports = $state<PortInfo[]>([]);
  let testing = $state(false);
  let result = $state<{ ok: boolean; az?: number; error?: string } | null>(null);
  let presetIdx = $state(-1);

  const serial = $derived(isSerialRotor(r.kind));
  const hint = $derived(ROTOR_PRESETS.find((p) => p.label === r.name)?.hint ?? ROTOR_PRESETS.find((p) => p.kind === r.kind)?.hint ?? '');

  onMount(refreshPorts);
  async function refreshPorts() {
    ports = await rig.listPorts();
    if (serial && !r.port) r.port = ports.find((p) => /usb|ftdi|prolific|ch34|cp210|arduino/i.test(p.desc))?.name ?? '';
  }

  function usePreset() {
    const p = ROTOR_PRESETS[presetIdx];
    if (!p) return;
    r.name = p.label;
    r.kind = p.kind;
    if (p.baud) r.baud = p.baud;
    if (p.tcpPort) r.tcpPort = p.tcpPort;
    r.enabled = true;
    result = null;
  }

  function kindChanged() {
    if (r.kind === 'rotctld') r.tcpPort = 4533;
    if (r.kind === 'pst') r.tcpPort = 12000;
    if (r.kind === 'spid' && r.baud === 9600) r.baud = 600;
    result = null;
  }

  async function test() {
    testing = true;
    result = null;
    result = await rotor.test($state.snapshot(r) as RotorSettings);
    testing = false;
  }

  const BAUDS = [600, 1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200, 460800];
</script>

<div class="form">
  <label class="ck big"><input type="checkbox" bind:checked={r.enabled} /> {t('Tenho rotor e quero controlar pelo Papa Yankee Logger')}</label>

  <div class="add">
    <select bind:value={presetIdx} onchange={usePreset}>
      <option value={-1}>{t('Escolher um modelo pronto…')}</option>
      {#each ROTOR_PRESETS as p, i (p.label)}<option value={i}>{p.label}</option>{/each}
    </select>
  </div>

  <div class="grid g2">
    <label>{t('Nome')} <input bind:value={r.name} placeholder={t('Rotor da torre')} /></label>
    <label
      >{t('Protocolo')}
      <select bind:value={r.kind} onchange={kindChanged}>
        {#each Object.entries(ROTOR_KIND_LABEL) as [k, l] (k)}<option value={k}>{l}</option>{/each}
      </select>
    </label>
  </div>

  {#if serial}
    <div class="grid g4">
      <label class="span2"
        >{t('Porta COM')}
        <span class="inline">
          <select bind:value={r.port}>
            <option value="">{t('— escolha —')}</option>
            {#each ports as p (p.name)}<option value={p.name}>{p.name}{p.desc ? ` — ${p.desc}` : ''}</option>{/each}
            {#if r.port && !ports.some((p) => p.name === r.port)}<option value={r.port}>{t('{0} (não encontrada agora)', r.port)}</option>{/if}
          </select>
          <button class="ghost small" onclick={refreshPorts} title={t('Procurar portas de novo')}>↻</button>
        </span>
      </label>
      <label
        >{t('Velocidade')}
        <select bind:value={r.baud}>{#each BAUDS as b (b)}<option value={b}>{b}</option>{/each}</select>
      </label>
      <div class="cks">
        <label class="ck"><input type="checkbox" bind:checked={r.dtr} /> DTR</label>
        <label class="ck"><input type="checkbox" bind:checked={r.rts} /> RTS</label>
      </div>
    </div>
    <p class="note">{t('A porta do rotor tem que ser outra, não a do rádio. 8 bits, sem paridade, 1 de parada.')}</p>
  {:else}
    <div class="grid g2">
      <label>{t('Endereço')} <input class="mono" bind:value={r.host} /></label>
      <label>{t('Porta {0}', r.kind === 'pst' ? 'UDP' : 'TCP')} <input class="mono" type="number" bind:value={r.tcpPort} /></label>
    </div>
  {/if}

  {#if hint}<p class="note">💡 {hint}</p>{/if}

  <h4>{t('Direções prontas')}</h4>
  <p class="note">{t('Viram botões na rosa dos ventos.')} {r.dirs ? '' : t('Estas são sugeridas pelo grid da estação; mude à vontade.')}</p>
  <div class="dirs">
    {#each dirs as d, i (i)}
      <div class="dir">
        <input value={d.label} maxlength="20" aria-label={t('Nome')} onchange={(e) => setDir(i, { label: e.currentTarget.value })} />
        <input class="mono az" type="number" min="0" max="359" value={d.az} aria-label={t('graus')} onchange={(e) => setDir(i, { az: num(e) })} />°
        <button class="ghost small" onclick={() => (r.dirs = dirs.filter((_, j) => j !== i))} aria-label={t('Apagar {0}', d.label)}>✕</button>
      </div>
    {/each}
  </div>
  <div class="inline">
    <button class="small" disabled={dirs.length >= MAX_DIRS} onclick={() => (r.dirs = [...dirs, { label: '', az: 0 }])}>＋ {t('Nova direção')}</button>
    {#if r.dirs}<button class="ghost small" onclick={() => (r.dirs = null)}>{t('Voltar às sugeridas')}</button>{/if}
  </div>
  <div class="grid g2">
    <label>{t('Posição de descanso (graus; vazio = nenhuma)')} <input class="mono" type="number" min="0" max="359" bind:value={r.park} /></label>
    <label>{t('Correção do indicador (graus)')} <input class="mono" type="number" min="-180" max="180" step="0.5" bind:value={r.offset} /></label>
  </div>
  <p class="note">{t('Correção: aponte a antena para um rumo conhecido. Se o indicador diz 80° e ela está em 90°, ponha 10; se diz 100°, ponha -10. Vale para a leitura e para virar.')}</p>

  <h4>{t('Satélite')}</h4>
  <label class="ck"><input type="checkbox" bind:checked={r.elevation} /> {t('O rotor também tem elevação (az/el)')}</label>
  <div class="srv">
    <label class="ck"><input type="checkbox" bind:checked={r.server} /> {t('Deixar o Gpredict (ou outro programa de satélite) apontar a antena pelo Papa Yankee Logger')}</label>
    {#if r.server}
      <label>{t('Porta')} <input class="mono" type="number" bind:value={r.serverPort} /></label>
    {/if}
  </div>
  {#if r.server}
    <p class="note">
      {t('No Gpredict: Edit → Preferences → Interfaces → Rotators → Add new: Host')} <b class="mono">localhost</b>, {t('Port')} <b class="mono">{r.serverPort}</b>, {t('tipo AZ/EL. O Papa Yankee Logger repassa a posição ao rotor de verdade. A correção de Doppler do rádio continua com o Gpredict (pelo rigctld).')}
      {#if rotor.serverError}<br /><span class="bad">✖ {rotor.serverError}</span>{/if}
    </p>
  {/if}

  <div class="test">
    <button onclick={test} disabled={testing || (serial && !r.port)}>{testing ? t('Testando…') : t('Testar rotor')}</button>
    {#if result?.ok}
      <span class="ok">{t('✔ Respondeu: antena em')} <b class="mono">{Math.round(result.az ?? 0)}°</b></span>
    {:else if result}
      <span class="bad">✖ {result.error}</span>
    {/if}
  </div>
  <p class="note">
    {t('Depois de ligado: clique no azimute no topo da tela para abrir a rosa dos ventos, ou use os botões')} <b>{t('Virar')}</b> {t('ao lado do rumo do indicativo. Atalho:')} <b>{t('Ctrl+R')}</b> {t('vira para o rumo curto,')} <b>{t('Ctrl+Shift+R')}</b> {t('para o longo.')}
  </p>
</div>

<style>
  h4 {
    margin: 6px 0 0;
  }
  .srv {
    display: flex;
    gap: 12px;
    align-items: center;
  }
  .srv label:not(.ck) {
    width: 110px;
  }
  .form {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .grid {
    display: grid;
    gap: 10px;
    align-items: end;
  }
  .g2 {
    grid-template-columns: 1fr 1fr;
  }
  .g4 {
    grid-template-columns: repeat(4, 1fr);
  }
  .span2 {
    grid-column: span 2;
  }
  .inline {
    display: flex;
    gap: 4px;
  }
  .dirs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 16px;
  }
  .dir {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .dir input {
    min-width: 0;
  }
  .dir .az {
    width: 72px;
    flex: none;
  }
  .small {
    padding: 3px 8px;
  }
  .cks {
    display: flex;
    gap: 12px;
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
    padding-bottom: 7px;
  }
  .ck.big {
    font-size: 14px;
  }
  .ck input {
    width: auto;
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .note b {
    color: var(--text);
  }
  .test {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  .ok {
    color: var(--t-ok, #86efac);
  }
  .ok b {
    color: var(--accent);
  }
  .bad {
    color: var(--t-bad, #fca5a5);
    font-size: 13px;
  }
</style>
