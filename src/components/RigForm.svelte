<script lang="ts">
  import { LOCALE, t } from '../lib/i18n';
  import { onMount } from 'svelte';
  import { fmtHz, KIND_LABEL, PRESETS, rig, SHARE_MAX_MIN, SHARE_PORT, sharePortOf, type PortInfo, type RigProfile, type TestResult } from '../lib/rig.svelte';

  /** Formulário completo de um rádio: protocolo CAT, porta COM, velocidade, bits, handshake, DTR/RTS e teste. */
  let { profile }: { profile: RigProfile } = $props();

  let ports = $state<PortInfo[]>([]);
  let testing = $state(false);
  let result = $state<TestResult | null>(null);

  const serial = $derived(['yaesu', 'yaesu-old', 'kenwood', 'icom'].includes(profile.kind));
  const hint = $derived(PRESETS.find((p) => p.kind === profile.kind && p.label.startsWith(profile.name))?.hint ?? '');
  const portDesc = $derived(ports.find((p) => p.name === profile.port)?.desc ?? '');

  onMount(refreshPorts);
  async function refreshPorts() {
    ports = await rig.listPorts();
    if (serial && !profile.port) profile.port = rig.guessPort(ports, profile.kind);
  }

  async function test() {
    testing = true;
    result = null;
    result = await rig.test(profile);
    testing = false;
  }

  const BAUDS = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200];
</script>

<div class="form">
  <div class="grid g2">
    <label>{t('Nome do rádio')} <input bind:value={profile.name} /></label>
    <label
      >{t('Protocolo CAT')}
      <select bind:value={profile.kind} onchange={() => (result = null)}>
        {#each Object.entries(KIND_LABEL) as [k, l] (k)}<option value={k}>{l}</option>{/each}
      </select>
    </label>
  </div>

  {#if serial}
    <div class="grid g2">
      <label
        >{t('Porta COM')}
        <span class="inline">
          <select bind:value={profile.port}>
            <option value="">{t('— escolha —')}</option>
            {#each ports as p (p.name)}<option value={p.name}>{p.name}{p.desc ? ` — ${p.desc}` : ''}</option>{/each}
            {#if profile.port && !ports.some((p) => p.name === profile.port)}
              <option value={profile.port}>{t('{0} (não encontrada agora)', profile.port)}</option>
            {/if}
          </select>
          <button class="ghost small" onclick={refreshPorts} title={t('Procurar portas de novo')}>↻</button>
        </span>
      </label>
      <label
        >{t('Velocidade (baud rate)')}
        <select bind:value={profile.baud}>
          {#each BAUDS as b (b)}<option value={b}>{b}</option>{/each}
        </select>
      </label>
    </div>
    {#if portDesc}<p class="note mono">{profile.port}: {portDesc}</p>{/if}

    <div class="grid g4">
      <label
        >{t('Bits de dados')}
        <select bind:value={profile.dataBits}><option value={8}>8</option><option value={7}>7</option></select>
      </label>
      <label
        >{t('Bits de parada')}
        <select bind:value={profile.stopBits}><option value={1}>1</option><option value={2}>2</option></select>
      </label>
      <label
        >{t('Paridade')}
        <select bind:value={profile.parity}>
          <option value="none">{t('Nenhuma')}</option><option value="even">{t('Par')}</option><option value="odd">{t('Ímpar')}</option>
        </select>
      </label>
      <label
        >{t('Handshake')}
        <select bind:value={profile.flow}>
          <option value="none">{t('Nenhum')}</option><option value="hardware">{t('Hardware (RTS/CTS)')}</option><option value="software"
            >{t('Software (XON/XOFF)')}</option
          >
        </select>
      </label>
    </div>

    <div class="grid g4">
      {#if profile.kind === 'icom'}
        <label
          >{t('Endereço CI-V (hex)')}
          <input
            class="mono"
            value={profile.civAddr.toString(16).toUpperCase()}
            onchange={(e) => (profile.civAddr = parseInt(e.currentTarget.value, 16) || 0x94)}
          />
        </label>
      {/if}
      <label
        >{t('Ler a cada (ms)')}
        <input class="mono" type="number" min="200" max="5000" step="100" bind:value={profile.pollMs} />
      </label>
      <label class="ck"><input type="checkbox" bind:checked={profile.dtr} /> {t('DTR ligado')}</label>
      <label class="ck" title={profile.flow === 'hardware' ? t('Com handshake por hardware o RTS é controlado pelo sistema') : ''}>
        <input type="checkbox" bind:checked={profile.rts} disabled={profile.flow === 'hardware'} /> {t('RTS ligado')}
      </label>
    </div>

    <div class="share">
      <label class="ck"><input type="checkbox" bind:checked={profile.share} /> {t('Compartilhar o rádio com o WSJT-X e outros programas')}</label>
      {#if profile.share}
        <label class="ck">{t('Porta TCP')} <input class="mono port" type="number" min="1024" max="65535" bind:value={profile.sharePort} placeholder={String(SHARE_PORT)} /></label>
        <label class="ck" title={t('Se o outro programa travar transmitindo, o Papa Yankee Logger solta o PTT depois deste tempo. 0 = sem limite.')}
          >{t('Transmissão seguida, no máximo (min)')} <input class="mono port" type="number" min="0" max="120" bind:value={profile.shareMaxMin} placeholder={String(SHARE_MAX_MIN)} /></label
        >
        <p class="note">
          {t('No WSJT-X/JTDX, em Settings → Radio: Rig = Hamlib NET rigctl, Network Server = {0}, PTT Method = CAT, Mode = Data/Pkt, Split = Fake It. Deixe o Papa Yankee Logger aberto antes do WSJT-X.', `127.0.0.1:${sharePortOf(profile)}`)}
        </p>
        {#if rig.lastChange}
          {@const c = rig.lastChange}
          <p class="note">
            {c.ok
              ? t('Última troca de frequência pedida por outro programa: {0} MHz. A ordem saiu em {1} ms, e o rádio mostrou a frequência nova em {2} ms.', c.hz / 1e6, c.queueMs, c.ms)
              : t('Última troca de frequência pedida por outro programa: {0} MHz. A ordem saiu em {1} ms, mas o rádio não mostrou a frequência nova em {2} ms.', c.hz / 1e6, c.queueMs, c.ms)}
            {#if c.again}{t('Ordens repetidas: {0}.', c.again)}{/if}
          </p>
        {/if}
      {:else}
        <p class="note">{t('O Papa Yankee Logger fica com a porta COM e o WSJT-X usa o rádio por ele: os dois mandam no rádio ao mesmo tempo.')}</p>
      {/if}
    </div>
    {#if profile.kind === 'yaesu'}
      <div class="share">
        <label class="ck"><input type="checkbox" checked={profile.panel !== false} onchange={(e) => (profile.panel = e.currentTarget.checked)} /> {t('Mostrar o painel do rádio na tela (FT-710)')}</label>
        {#if profile.panel !== false}
          <label class="ck">{t('Potência máxima pelo painel (W)')} <input class="mono port" type="number" min="5" max="100" bind:value={profile.panelMaxW} placeholder="100" /></label>
        {/if}
        <p class="note">{t('Potência, largura, NB, DNR, DNF, atenuador, IPO, AGC e sintonizador do FT-710, e botões seus. Nenhum põe o rádio em transmissão. Usa linear? Baixe a potência máxima.')}</p>
      </div>
    {/if}
  {:else if profile.kind === 'rigctld'}
    <div class="grid g2">
      <label>{t('Endereço do rigctld')} <input class="mono" bind:value={profile.host} /></label>
      <label>{t('Porta TCP')} <input class="mono" type="number" bind:value={profile.tcpPort} /></label>
    </div>
  {:else}
    <p class="note">
      {t('O Papa Yankee Logger lê a frequência que o WSJT-X/JTDX manda pela rede. Ligue o UDP no WSJT-X (aba WSJT-X/JTDX) e deixe-o aberto.')}
    </p>
  {/if}

  {#if profile.kind !== 'wsjtx'}
    <div class="grid g2">
      <label
        >{t('Transverter: somar à frequência do rádio (kHz)')}
        <input class="mono" type="number" step="1" bind:value={profile.offsetKHz} placeholder="0" title={t('Ex.: 2 m com o rádio em 10 m (28 MHz → 144 MHz) = 116000. Use número negativo para tirar. 0 = sem transverter.')} />
      </label>
      {#if Number(profile.offsetKHz)}<p class="note">{t('Com o rádio em {0} kHz o log grava {1} kHz.', (28000).toLocaleString(LOCALE), (28000 + Number(profile.offsetKHz)).toLocaleString(LOCALE))}</p>{/if}
    </div>
  {/if}

  {#if hint}<p class="note">💡 {hint}</p>{/if}
  {#if serial && !profile.dtr && !profile.rts}
    <p class="note">{t('DTR e RTS desligados: em vários rádios eles acionam PTT ou CW. Ligue só se o rádio ou a interface pedir.')}</p>
  {/if}

  <div class="test">
    <button onclick={test} disabled={testing || (serial && !profile.port)}>{testing ? t('Testando…') : t('Testar conexão')}</button>
    {#if result?.ok}
      <span class="ok">{t('✔ Respondeu:')} <b class="mono">{fmtHz(result.freqHz ?? 0)}</b> {result.mode || ''}</span>
    {:else if result}
      <span class="bad">✖ {result.error}</span>
    {/if}
  </div>
</div>

<style>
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
  .inline {
    display: flex;
    gap: 4px;
  }
  .small {
    padding: 3px 8px;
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
  .ck input {
    width: auto;
  }
  .share {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    align-items: center;
    border: 1px solid var(--line-2);
    border-radius: 6px;
    padding: 8px 10px;
  }
  .share .ck {
    padding-bottom: 0;
  }
  .share .note {
    flex-basis: 100%;
  }
  .share .port {
    width: 90px;
    padding: 2px 6px;
  }
  .note {
    margin: 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .test {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-top: 4px;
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
