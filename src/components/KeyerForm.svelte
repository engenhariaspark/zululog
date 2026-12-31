<script lang="ts">
  import { t } from '../lib/i18n';
  import { onMount } from 'svelte';
  import { KEYER_KIND_LABEL, type KeyerKind, type KeyerSettings } from '../lib/keyer.svelte';
  import { CW_MACROS, DEFAULT_MEMORIES } from '../lib/cwmacro';
  import { rig, type PortInfo } from '../lib/rig.svelte';

  let { k }: { k: KeyerSettings } = $props();
  let ports = $state<PortInfo[]>([]);
  onMount(async () => (ports = await rig.listPorts()));
  const ownPort = $derived(k.kind === 'winkeyer' || k.kind === 'serial');
  const usesLine = $derived(k.kind === 'serial' || k.kind === 'catline');
</script>

<div class="grid g2">
  <label class="span2">
    {t('Como mandar o CW')}
    <select bind:value={k.kind}>
      {#each Object.entries(KEYER_KIND_LABEL) as [id, label] (id)}<option value={id as KeyerKind}>{label}</option>{/each}
    </select>
  </label>
  {#if ownPort}
    <label>
      {t('Porta COM')}
      <select bind:value={k.port}>
        <option value="">—</option>
        {#each ports as p (p.name)}<option value={p.name}>{p.name} · {p.desc}</option>{/each}
        {#if k.port && !ports.some((p) => p.name === k.port)}<option value={k.port}>{k.port}</option>{/if}
      </select>
    </label>
  {/if}
  {#if usesLine}
    <label>
      {t('Linha que chaveia')}
      <select bind:value={k.line}><option value="dtr">DTR</option><option value="rts">RTS</option></select>
    </label>
    <label class="ck"><input type="checkbox" bind:checked={k.invert} /> {t('Inverter (chave em nível baixo)')}</label>
  {/if}
  <label>{t('Velocidade (WPM)')} <input class="mono" type="number" min="5" max="60" bind:value={k.wpm} /></label>
  <label class="ck"><input type="checkbox" bind:checked={k.cut} /> {t('Números cortados no RST e no nº (599 → 5NN)')}</label>
</div>

<p class="note">
  {#if k.kind === 'serial'}
    {t('FT-710 / FTDX10 / FT-991: use a porta')} <b>Standard COM</b> {t('(a Enhanced fica com o CAT) e no menu do rádio ponha')} <b>PC KEYING</b> {t('em DTR ou RTS, igual ao escolhido aqui.')}
  {:else if k.kind === 'catline'}
    {t('Chaveia pela mesma porta do CAT (quando o cabo do rádio liga o DTR/RTS na chave). A leitura da frequência pausa enquanto o CW sai.')}
  {:else if k.kind === 'cat'}
    {t('O texto vai para o manipulador interno do rádio: Kenwood/Elecraft (KY), Icom (CI-V 0x17), Hamlib rigctld. A Yaesu não aceita texto livre pelo CAT: use DTR/RTS.')}
  {:else if k.kind === 'winkeyer'}
    {t('WinKeyer 2 ou 3 (K1EL, e os compatíveis), 1200 bps. O Papa Yankee Logger abre o modo host ao ligar.')}
  {/if}
</p>

<h4>{t('Memórias (Ctrl+F1 a Ctrl+F8)')}</h4>
<div class="mems">
  {#each k.memories as m, i (i)}
    <span class="f mono">F{i + 1}</span>
    <input class="lab" bind:value={m.label} oninput={() => (m.std = false)} maxlength="8" aria-label={t('Nome da memória F{0}', i + 1)} />
    <input class="mono txt" bind:value={m.text} aria-label={t('Texto da memória F{0}', i + 1)} />
    <button class="ghost" onclick={() => (k.memories[i] = { ...DEFAULT_MEMORIES[i] })} title={t('Voltar ao padrão')}>↺</button>
  {/each}
</div>
<p class="note">
  {t('Macros:')}
  {#each CW_MACROS as [m, d] (m)}<span class="mono macro">{m}</span> {t(d)}; {/each}
  {t('prossinais entre < >, ex.:')} <span class="mono">&lt;SK&gt; &lt;AR&gt; &lt;BK&gt;</span>.
  {t('Esc para o CW; Ctrl+PgUp/PgDn muda a velocidade.')}
</p>

<style>
  .grid {
    display: grid;
    gap: 10px;
    align-items: end;
  }
  .g2 {
    grid-template-columns: 1fr 1fr;
  }
  .span2 {
    grid-column: span 2;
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
  .note {
    margin: 10px 0 0;
    color: var(--muted);
    font-size: 12px;
    line-height: 1.5;
  }
  .note b {
    color: var(--text);
  }
  .mems {
    display: grid;
    grid-template-columns: auto 90px 1fr auto;
    gap: 4px 6px;
    align-items: center;
  }
  .f {
    color: var(--dim);
    font-size: 12px;
  }
  .txt {
    text-transform: uppercase;
    font-size: 12px;
  }
  .macro {
    color: var(--accent);
  }
  h4 {
    margin: 10px 0 6px;
  }
</style>
