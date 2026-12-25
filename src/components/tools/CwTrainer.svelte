<script lang="ts">
  import { t } from '../../lib/i18n';
  import { onDestroy } from 'svelte';
  import { app } from '../../lib/app.svelte';
  import { KOCH, MORSE, duration, kochGroups, play, qsoDrill, randomCall, score, trainerSettings } from '../../lib/cw';

  /** Treino de CW: método Koch, indicativos (do seu log também), trechos de QSO e texto livre. */
  type Mode = 'koch' | 'calls' | 'qso' | 'free';
  const KEY = 'zululog.cw.treino';
  const DEF = { mode: 'koch' as Mode, lesson: 2, wpm: 20, eff: 12, hz: 650, groups: 10, vol: 40, free: 'CQ CQ DE PR8EP PR8EP K' };
  let s = $state(trainerSettings(DEF, localStorage.getItem(KEY) ?? localStorage.getItem('zululog.cw')));
  $effect(() => localStorage.setItem(KEY, JSON.stringify(s)));

  let sent = $state('');
  let typed = $state('');
  let playing = $state(false);
  let result = $state<{ right: number; total: number; pct: number } | null>(null);
  let stopFn: (() => void) | null = null;
  let ctx: AudioContext | null = null;

  const logCalls = $derived([...new Set(app.log.slice(-2000).map((q) => q.call))]);

  function make(): string {
    switch (s.mode) {
      case 'koch':
        return kochGroups(s.lesson, s.groups);
      case 'calls':
        return Array.from({ length: s.groups }, () => randomCall(Math.random, logCalls)).join(' ');
      case 'qso':
        return Array.from({ length: Math.max(1, Math.round(s.groups / 3)) }, () => qsoDrill(app.station.call || 'PR8EP', Math.random, logCalls)).join(' ');
      default:
        return s.free.toUpperCase();
    }
  }

  function start(again = false) {
    stop();
    if (!again || !sent) sent = make();
    typed = '';
    result = null;
    ctx ??= new AudioContext();
    void ctx.resume();
    playing = true;
    stopFn = play(ctx, sent, s.wpm, s.eff, s.hz, s.vol / 100, () => (playing = false));
    setTimeout(() => document.getElementById('cw-typed')?.focus(), 50);
  }
  function stop() {
    stopFn?.();
    stopFn = null;
    playing = false;
  }
  function check() {
    stop();
    result = score(sent, typed);
  }
  onDestroy(() => {
    stop();
    void ctx?.close();
  });

  const secs = $derived(Math.round(duration(sent || make(), s.wpm, s.eff)));
  const letters = $derived(KOCH.slice(0, s.lesson));
</script>

<div class="tool cw">
  <div class="row">
    <label
      >{t('Treino')}
      <select bind:value={s.mode}>
        <option value="koch">{t('Método Koch (grupos de 5)')}</option>
        <option value="calls">{t('Indicativos')}</option>
        <option value="qso">{t('Trechos de QSO / concurso')}</option>
        <option value="free">{t('Texto livre')}</option>
      </select>
    </label>
    {#if s.mode === 'koch'}
      <label>{t('Lição (letras)')}<input type="number" min="2" max={KOCH.length} style="width:80px" bind:value={s.lesson} /></label>
    {/if}
    <label>{t('Velocidade (PPM)')}<input type="number" min="5" max="50" style="width:80px" bind:value={s.wpm} /></label>
    <label title={t('Farnsworth: letras rápidas com mais espaço entre elas')}>{t('Efetiva (PPM)')}<input type="number" min="3" max="50" style="width:80px" bind:value={s.eff} /></label>
    <label>{t('Tom (Hz)')}<input type="number" min="300" max="1200" step="10" style="width:90px" bind:value={s.hz} /></label>
    <label>{t('Volume')}<input type="range" min="5" max="100" bind:value={s.vol} /></label>
    {#if s.mode !== 'free'}<label>{t('Quantidade')}<input type="number" min="1" max="50" style="width:80px" bind:value={s.groups} /></label>{/if}
  </div>

  {#if s.mode === 'koch'}
    <div class="koch">
      {#each KOCH as c, i (c)}<span class:on={i < s.lesson} class:new={i === s.lesson - 1} title={MORSE[c]}>{c}</span>{/each}
    </div>
    <p class="hint">{t('Comece com 2 letras. Quando acertar 90% ou mais, passe para a próxima lição. Letras novas: {0}', letters.slice(-2).join(' '))}</p>
  {:else if s.mode === 'free'}
    <label>{t('Texto para tocar')}<input class="mono" bind:value={s.free} /></label>
  {/if}

  <div class="row">
    <button class="primary" onclick={() => start()} disabled={playing}>{t('▶ Tocar novo')}</button>
    <button onclick={() => start(true)} disabled={playing || !sent}>{t('↺ Repetir')}</button>
    <button onclick={stop} disabled={!playing}>{t('■ Parar')}</button>
    <span class="hint">{t('~{0} s', secs)}</span>
  </div>

  <label class="grow"
    >{t('Escreva o que ouvir')}
    <textarea id="cw-typed" class="mono" bind:value={typed} spellcheck="false" oninput={() => (typed = typed.toUpperCase())}></textarea>
  </label>

  <div class="row">
    <button class="primary" onclick={check} disabled={!sent || !typed.trim()}>{t('Conferir')}</button>
    {#if result}
      <span class="res" class:ok={result.pct >= 90} class:err={result.pct < 90}>{t('{0}% certo ({1} de {2} letras)', result.pct, result.right, result.total)}</span>
      {#if s.mode === 'koch' && result.pct >= 90 && s.lesson < KOCH.length}
        <button onclick={() => (s.lesson += 1)}>{t('Passar para a lição {0} ({1})', s.lesson + 1, KOCH[s.lesson])}</button>
      {/if}
    {/if}
  </div>
  {#if result}
    <div class="answer mono">{sent}</div>
  {/if}
</div>

<style>
  .koch {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .koch span {
    width: 26px;
    height: 26px;
    display: grid;
    place-items: center;
    border-radius: 4px;
    border: 1px solid var(--line);
    font-family: var(--mono);
    font-weight: 700;
    color: var(--dim);
  }
  .koch span.on {
    color: var(--text);
    background: var(--s-head, #13294a);
  }
  .koch span.new {
    border-color: #ffae00;
    color: var(--t-warn, #ffae00);
  }
  textarea {
    flex: 1;
    min-height: 120px;
    resize: none;
    font-size: 20px;
    letter-spacing: 2px;
  }
  label.grow {
    display: flex;
    flex-direction: column;
  }
  .res {
    font-weight: 700;
    font-size: 15px;
  }
  .answer {
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 6px;
    font-size: 18px;
    letter-spacing: 2px;
    color: var(--t-warn, #ffae00);
    background: var(--s-in, #0b1626);
  }
  .hint {
    margin: 0;
  }
</style>
