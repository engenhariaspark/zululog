<script lang="ts">
  import { t } from '../lib/i18n';
  import { untrack } from 'svelte';
  import { app } from '../lib/app.svelte';
  import RigMeters from './RigMeters.svelte';
  import { rig } from '../lib/rig.svelte';
  import { rigPanel as p } from '../lib/rigpanel.svelte';
  import { KNOB_IDS, MAX_BUTTONS, POWERS, widthHz, widthsFor, type KnobId } from '../lib/rigpanel';

  /** Barra com os ajustes do FT-710 e os botões do usuário. */
  const bar = {};
  // $derived: o rádio repete o estado a cada 5 s e a cada giro do VFO; só conta quando a resposta muda (0.38.1)
  const want = $derived(p.wanted);
  $effect(() => {
    const on = want;
    untrack(() => void p.watch(bar, on));
    return () => void p.watch(bar, false);
  });

  const v = $derived(p.values);
  const powers = $derived([...new Set([...POWERS.filter((w) => w <= p.maxW), ...(v.power ? [v.power] : [])])].sort((a, b) => a - b));
  const widths = $derived(widthsFor(rig.live.mode));
  const ATT = [t('sem ATT'), '6 dB', '12 dB', '18 dB'];
  const AMP = ['IPO', 'AMP1', 'AMP2'];
  const AGC = [t('AGC desl.'), t('AGC rápido'), t('AGC médio'), t('AGC lento'), t('AGC auto')];
  const LABEL: Record<KnobId, string> = { power: t('Potência'), width: t('Largura'), nb: 'NB', nr: 'DNR', nrLevel: t('nível do DNR'), notch: 'DNF', att: 'ATT', preamp: 'IPO/AMP', agc: 'AGC', tuner: 'ATU' };

  function shown(k: KnobId, n: number): string {
    if (k === 'power') return `${n} W`;
    if (k === 'width') return n ? `${n} Hz` : t('padrão');
    if (k === 'att') return ATT[n];
    if (k === 'preamp') return AMP[n];
    if (k === 'agc') return AGC[n];
    if (k === 'nrLevel') return String(n);
    return n ? t('lig.') : t('desl.');
  }
  /** O valor de agora, como vai ficar guardado no botão (a largura em Hz). */
  const current = (k: KnobId): number | undefined => (v[k] === undefined ? undefined : k === 'width' ? widthHz(rig.live.mode, v[k]) : v[k]);
  const pick = (k: KnobId) => async (e: Event) => {
    const el = e.currentTarget as HTMLSelectElement;
    // recusado: o seletor volta ao que o rádio tem
    if (!(await p.set(k, Number(el.value)))) el.value = String(p.values[k] ?? '');
  };
  const flip = (k: KnobId) => void p.set(k, v[k] ? 0 : 1);

  let editing = $state(false);
  let name = $state('');
  let chosen = $state<KnobId[]>([]);
  function openEdit() {
    editing = !editing;
    name = '';
    // o sintonizador e a potência entram só se o operador quiser
    chosen = KNOB_IDS.filter((k) => k !== 'tuner' && k !== 'power' && current(k) !== undefined);
  }
  function add(e: Event) {
    e.preventDefault();
    if (p.addButton(name, chosen)) name = '';
  }
</script>

{#snippet onoff(k: KnobId, tip: string)}
  {#if v[k] !== undefined}<button class="kb" class:on={!!v[k]} aria-pressed={!!v[k]} disabled={p.busy} onclick={() => flip(k)} title={tip}>{LABEL[k]}</button>{/if}
{/snippet}

{#if p.show}
  <div class="rbar" role="group" aria-label={t('Painel do rádio')}>
    <span class="tag">{t('RÁDIO')}</span>
    {#if v.power !== undefined}<select class="mono" value={v.power} onchange={pick('power')} disabled={p.busy} title={t('Potência')}>{#each powers as w (w)}<option value={w}>{w} W</option>{/each}</select>{/if}
    {#if v.width !== undefined && widths.length}<select class="mono" value={v.width} onchange={pick('width')} disabled={p.busy} title={t('Largura do filtro')}><option value={0}>{t('padrão')}</option>{#each widths as hz, i (hz)}<option value={i + 1}>{hz} Hz</option>{/each}</select>{/if}
    {@render onoff('nb', t('NB: corta ruído de pulso (cerca, ignição)'))}
    {@render onoff('nr', t('DNR: reduz o chiado'))}
    {#if v.nrLevel !== undefined && v.nr}<select class="mono" value={v.nrLevel} onchange={pick('nrLevel')} disabled={p.busy} title={t('Nível do DNR')}>{#each { length: 15 } as _, i (i)}<option value={i + 1}>{i + 1}</option>{/each}</select>{/if}
    {@render onoff('notch', t('DNF: tira apitos (portadoras)'))}
    {#if v.att !== undefined}<select value={v.att} onchange={pick('att')} disabled={p.busy} title={t('Atenuador')}>{#each ATT as a, i (i)}<option value={i}>{a}</option>{/each}</select>{/if}
    {#if v.preamp !== undefined}<select value={v.preamp} onchange={pick('preamp')} disabled={p.busy} title={t('Pré-amplificador (IPO = desligado)')}>{#each AMP as a, i (i)}<option value={i}>{a}</option>{/each}</select>{/if}
    {#if v.agc !== undefined}<select value={v.agc} onchange={pick('agc')} disabled={p.busy} title="AGC">{#each AGC as a, i (i)}<option value={i}>{a}</option>{/each}</select>{/if}
    {@render onoff('tuner', t('Liga e desliga o sintonizador interno. Não começa a sintonia: ela transmite, e se faz no rádio.'))}
    <span class="sep"></span>
    {#each p.buttons as b (b.id)}
      <button class="kb mine" class:on={p.isOn(b)} disabled={p.busy} onclick={() => p.press(b)} title={KNOB_IDS.filter((k) => b.set[k] !== undefined).map((k) => `${LABEL[k]}: ${shown(k, b.set[k]!)}`).join(' · ')}>{b.name}</button>
    {/each}
    <button class="cfg" class:on={editing} onclick={openEdit} aria-expanded={editing} title={t('Criar ou apagar botões')}>＋</button>
    <span class="sp"></span>
    <button class="cfg" class:on={p.metersOn} aria-pressed={p.metersOn} onclick={() => p.toggleMeters()} title={t('Mostrar ou esconder os medidores (S, potência, SWR e ALC)')}>{t('Medidores')}</button>
    <button class="cfg" onclick={() => app.openSettings('radio')} title={t('Configurar o rádio')}>⚙</button>
    <button class="cfg" onclick={() => p.hide()} title={t('Esconder o painel (volta em Configurações → Rádio)')} aria-label={t('Esconder o painel (volta em Configurações → Rádio)')}>✕</button>
    {#if p.metersOn}<RigMeters />{/if}
    {#if editing}
      <form class="edit" onsubmit={add}>
        <span class="hint">{t('Deixe o rádio como quer, dê um nome e escolha o que o botão guarda:')}</span>
        <input bind:value={name} maxlength="16" placeholder={t('Nome (ex.: DX SSB)')} aria-label={t('Nome do botão')} />
        {#each KNOB_IDS as k (k)}
          {@const n = current(k)}
          {#if n !== undefined}<label class="ck"><input type="checkbox" value={k} bind:group={chosen} />{#if k !== 'agc'}{LABEL[k]}{/if} <b class="mono">{shown(k, n)}</b></label>{/if}
        {/each}
        <button class="small" type="submit" disabled={!name.trim() || !chosen.length || p.buttons.length >= MAX_BUTTONS}>{t('Guardar botão')}</button>
        {#if p.buttons.length}
          <span class="hint">{t('Apagar:')}</span>
          {#each p.buttons as b (b.id)}<button type="button" class="ghost small" onclick={() => p.removeButton(b.id)} title={t('Apagar o botão {0}', b.name)}>{b.name} ✕</button>{/each}
        {/if}
      </form>
    {/if}
  </div>
{/if}

<style>
  .rbar {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 3px 6px;
    border: 1px solid var(--line-2);
    border-radius: 6px;
    background: var(--panel, #111827);
    flex-wrap: wrap;
    flex: none;
  }
  .tag {
    font-weight: 700;
    font-size: 11px;
    padding: 0 6px;
    color: var(--t-info, #22d3ee);
  }
  select {
    width: auto;
    padding: 2px 6px;
    font-size: 12px;
  }
  .kb {
    padding: 2px 9px;
    font-size: 12px;
  }
  .kb.on {
    background: var(--f-ok, #15803d);
    border-color: var(--f-ok, #22c55e);
    color: #fff;
  }
  .mine {
    border-color: #0e7490;
  }
  .sep {
    width: 1px;
    height: 18px;
    background: var(--line-2);
    margin: 0 4px;
  }
  .sp {
    flex: 1;
  }
  .cfg {
    padding: 2px 7px;
    font-size: 12px;
    background: transparent;
    border-color: transparent;
    color: var(--muted);
  }
  .cfg.on {
    color: var(--text);
  }
  .edit {
    flex-basis: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    padding: 6px;
    border-top: 1px solid var(--line);
  }
  .edit input:not([type='checkbox']) {
    width: 150px;
    padding: 2px 6px;
  }
  .hint {
    font-size: 12px;
    color: var(--muted);
  }
  .ck {
    flex-direction: row;
    align-items: center;
    gap: 4px;
    text-transform: none;
    letter-spacing: 0;
    font-size: 12px;
    color: var(--text);
  }
  .ck input {
    width: auto;
  }
  .ck b {
    color: var(--muted);
    font-weight: 400;
  }
</style>
