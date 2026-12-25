<script lang="ts">
  import { t } from '../lib/i18n';
  import { rigPanel as p } from '../lib/rigpanel.svelte';
  import { sUnit, swr, SWR_LIMITS, watts } from '../lib/meters';

  /** S em RX; potência, SWR e ALC em TX. Em RX os de TX ficam apagados, com o que marcaram por último. */
  const m = $derived(p.meter);
  const pct = (raw: number | null, full: number) => (raw === null ? 0 : Math.min(100, (raw / full) * 100));
  const ratio = $derived(m.swr === null ? null : swr(m.swr));
</script>

{#snippet one(name: string, tip: string, on: boolean, w: number, text: string, bad = false)}
  <div class="m" class:on class:bad title={tip}>
    <span class="n">{name}</span>
    <span class="bar"><i style:width="{w}%"></i></span>
    <b class="mono">{text}</b>
  </div>
{/snippet}

<div class="meters" role="group" aria-label={t('Medidores do rádio')}>
  {@render one('S', t('S-meter (em recepção)'), !m.tx, pct(m.s, 255), m.s === null ? '–' : sUnit(m.s))}
  {@render one('PO', t('Potência que sai do rádio: o pico do último segundo'), m.tx, pct(m.po, 205), m.po === null ? '–' : `${watts(m.po)} W`)}
  {@render one('SWR', t('SWR medido pelo rádio'), m.tx, pct(m.swr, 173), ratio === null ? '–' : ratio >= 5 ? '> 5' : ratio.toFixed(1), !!p.swrLimit && ratio !== null && ratio >= p.swrLimit)}
  {@render one('ALC', t('ALC em porcentagem do fundo de escala'), m.tx, pct(m.alc, 255), m.alc === null ? '–' : `${Math.round(pct(m.alc, 255))}%`)}
  <label class="lim" title={t('Avisa com som e na tela quando o SWR chega neste valor')}
    >{t('Alarme de SWR')}
    <select value={p.swrLimit} onchange={(e) => p.setSwrLimit(Number(e.currentTarget.value))}>{#each SWR_LIMITS as l (l)}<option value={l}>{l ? l.toFixed(1) : t('desl.')}</option>{/each}</select></label
  >
</div>

<style>
  .meters {
    flex-basis: 100%;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 16px;
    padding: 4px 6px 2px;
    border-top: 1px solid var(--line);
  }
  .m {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1 1 150px;
    max-width: 240px;
    font-size: 12px;
    opacity: 0.4;
    transition: opacity 0.5s;
  }
  .m.on {
    opacity: 1;
  }
  .n {
    width: 28px;
    color: var(--muted);
    font-weight: 600;
  }
  .bar {
    flex: 1;
    height: 8px;
    border-radius: 4px;
    overflow: hidden;
    background: #0b1220;
    border: 1px solid var(--line-2);
  }
  .bar i {
    display: block;
    height: 100%;
    background: var(--f-ok, #22c55e);
    transition: width 0.15s linear;
  }
  b {
    width: 48px;
    text-align: right;
    font-weight: 600;
  }
  .bad {
    opacity: 1;
  }
  .bad .bar i {
    background: var(--f-bad, #ef4444);
  }
  .bad b,
  .bad .n {
    color: var(--t-bad, #f87171);
  }
  .lim {
    flex-direction: row;
    align-items: center;
    gap: 6px;
    text-transform: none;
    letter-spacing: 0;
    font-size: 12px;
    color: var(--muted);
  }
  .lim select {
    width: auto;
    padding: 1px 4px;
    font-size: 12px;
  }
</style>
