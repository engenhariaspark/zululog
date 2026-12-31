<script lang="ts">
  import { t } from '../lib/i18n';
  import { app } from '../lib/app.svelte';
  import { dx } from '../lib/dxpath.svelte';
  import { suggestedDirs } from '../lib/rotordirs';
  import { cardinal, fmtAz, longPath, rotor } from '../lib/rotor.svelte';

  /** Rosa dos ventos do rotor: onde a antena está, para onde vai e o rumo do indicativo. Clique para virar. */
  const R = 100;
  const C = 120;
  let manual = $state('');
  const dirs = $derived(rotor.cfg.dirs ?? suggestedDirs(app.station.grid));

  const pt = (az: number, r: number) => {
    const a = ((az - 90) * Math.PI) / 180;
    return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) };
  };
  const ticks = Array.from({ length: 36 }, (_, i) => i * 10);
  const LABELS: [number, string][] = [0, 90, 180, 270].map((d) => [d, cardinal(d)]);

  const az = $derived(rotor.live.az);
  const target = $derived(rotor.live.target);
  const sp = $derived(dx.path?.az);
  const tip = $derived(pt(az, R - 8));
  const tail = $derived(pt(az + 180, 18));

  function click(e: MouseEvent) {
    const svg = e.currentTarget as SVGSVGElement;
    const b = svg.getBoundingClientRect();
    const x = ((e.clientX - b.left) / b.width) * (2 * C) - C;
    const y = ((e.clientY - b.top) / b.height) * (2 * C) - C;
    if (Math.hypot(x, y) < 14) return;
    rotor.goto((Math.atan2(y, x) * 180) / Math.PI + 90);
  }
  function go() {
    const n = Number(manual.replace(',', '.'));
    if (manual.trim() !== '' && Number.isFinite(n)) rotor.goto(n);
    manual = '';
  }
</script>

<div class="pop" role="dialog" aria-label={t('Rotor')}>
  <div class="top">
    <b>{rotor.cfg.name || t('Rotor')}</b>
    <button class="ghost x" onclick={() => (rotor.open = false)} aria-label={t('Fechar')}>✕</button>
  </div>

  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <svg viewBox="0 0 240 240" width="240" height="240" onclick={click} role="img" aria-label={t('Rosa dos ventos')}>
    <circle cx={C} cy={C} r={R + 6} class="ring" />
    {#each ticks as tk (tk)}
      {@const a = pt(tk, R + 6)}
      {@const b = pt(tk, tk % 30 === 0 ? R - 6 : R)}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} class="tick" class:major={tk % 30 === 0} />
    {/each}
    {#each LABELS as [deg, l] (deg)}
      {@const p = pt(deg, R - 18)}
      <text x={p.x} y={p.y} class="lbl" class:north={deg === 0}>{l}</text>
    {/each}
    {#if sp !== undefined}
      {@const s = pt(sp, R + 6)}
      {@const l = pt(longPath(sp), R + 6)}
      <circle cx={s.x} cy={s.y} r="6" class="sp"><title>{t('Rumo curto {0}°', fmtAz(sp))}</title></circle>
      <circle cx={l.x} cy={l.y} r="5" class="lp"><title>{t('Rumo longo {0}°', fmtAz(longPath(sp)))}</title></circle>
    {/if}
    {#if target !== null}
      {@const tg = pt(target, R)}
      <line x1={C} y1={C} x2={tg.x} y2={tg.y} class="target" />
    {/if}
    <line x1={tail.x} y1={tail.y} x2={tip.x} y2={tip.y} class="needle" class:off={!rotor.live.connected} />
    <circle cx={C} cy={C} r="6" class="hub" />
  </svg>

  <div class="read">
    <span class="mono big" class:off={!rotor.live.connected}>{fmtAz(az)}°</span>
    <span class="muted">{cardinal(az)}{target !== null ? ` → ${fmtAz(target)}°` : ''}</span>
    {#if rotor.cfg.elevation}<span class="mono el" title={t('Elevação')}>EL {rotor.live.el !== null && rotor.live.el !== undefined ? Math.round(rotor.live.el) + '°' : '—'}</span>{/if}
    {#if rotor.cfg.server && rotor.live.clients}<span class="muted" title={t('Programa de satélite ligado no Papa Yankee Logger')}>🛰 {t('Gpredict ligado')}</span>{/if}
  </div>
  {#if !rotor.live.connected}
    <p class="err">{rotor.live.error ?? t('Rotor desligado.')}</p>
  {/if}

  <div class="btns">
    {#if sp !== undefined}
      <button onclick={() => rotor.goto(sp!)} title={t('Ctrl+R')}>{t('Curto {0}°', fmtAz(sp))}</button>
      <button class="ghost" onclick={() => rotor.goto(longPath(sp!))} title={t('Ctrl+Shift+R')}>{t('Longo {0}°', fmtAz(longPath(sp!)))}</button>
    {/if}
    <button class="stop" onclick={() => rotor.stop()}>{t('Parar')}</button>
  </div>
  {#if dirs.length || rotor.cfg.park !== null}
    <div class="dirs">
      {#each dirs as d, i (i)}
        <button class="dir" disabled={!rotor.live.connected} onclick={() => rotor.goto(d.az)} title="{d.label} {fmtAz(d.az)}°">{d.label} <span class="mono">{fmtAz(d.az)}°</span></button>
      {/each}
      {#if rotor.cfg.park !== null}
        <button class="dir park" disabled={!rotor.live.connected} onclick={() => rotor.goto(rotor.cfg.park!)}>{t('Descanso')} <span class="mono">{fmtAz(rotor.cfg.park)}°</span></button>
      {/if}
    </div>
  {/if}
  <form class="manual" onsubmit={(e) => (e.preventDefault(), go())}>
    <input class="mono" bind:value={manual} placeholder={t('graus')} inputmode="numeric" />
    <button type="submit">{t('Ir')}</button>
  </form>
  <p class="hint">{t('Clique na rosa para virar para aquele lado.')}</p>
</div>

<style>
  .pop {
    position: fixed;
    top: 58px;
    right: 260px;
    z-index: 45;
    width: 300px;
    padding: 10px 14px 12px;
    background: var(--panel);
    border: 1px solid var(--line-2);
    border-radius: 12px;
    box-shadow: 0 16px 40px #000a;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .x {
    padding: 2px 8px;
  }
  svg {
    align-self: center;
    cursor: crosshair;
  }
  .ring {
    fill: var(--s-in, #0b1a30);
    stroke: var(--line-2);
    stroke-width: 1.5;
  }
  .tick {
    stroke: var(--dim);
    stroke-width: 1;
  }
  .tick.major {
    stroke: var(--muted);
    stroke-width: 2;
  }
  .lbl {
    fill: var(--muted);
    font-size: 15px;
    font-weight: 700;
    text-anchor: middle;
    dominant-baseline: central;
  }
  .lbl.north {
    fill: #f87171;
  }
  .needle {
    stroke: var(--accent);
    stroke-width: 5;
    stroke-linecap: round;
    transition: all 0.4s;
  }
  .needle.off {
    stroke: var(--dim);
  }
  .hub {
    fill: var(--accent);
  }
  .target {
    stroke: #fbbf24;
    stroke-width: 2;
    stroke-dasharray: 5 4;
  }
  .sp {
    fill: var(--f-ok, #4ade80);
  }
  .lp {
    fill: none;
    stroke: #4ade80;
    stroke-width: 2;
  }
  .read {
    display: flex;
    align-items: baseline;
    gap: 10px;
    justify-content: center;
  }
  .big {
    font-size: 30px;
    font-weight: 700;
    color: var(--accent);
  }
  .big.off {
    color: var(--dim);
  }
  .muted {
    color: var(--muted);
  }
  .err {
    margin: 0;
    color: var(--t-bad, #fca5a5);
    font-size: 12px;
    text-align: center;
  }
  .btns {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
    justify-content: center;
  }
  .stop {
    background: #7f1d1d;
    border-color: #b91c1c;
  }
  .dirs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 4px;
  }
  .dir {
    display: flex;
    justify-content: space-between;
    gap: 6px;
    padding: 3px 8px;
    font-size: 12px;
    white-space: nowrap;
    overflow: hidden;
  }
  .dir span {
    color: var(--muted);
  }
  .dir:disabled {
    opacity: 0.5;
  }
  .park {
    grid-column: 1 / -1;
  }
  .manual {
    display: flex;
    gap: 6px;
  }
  .manual input {
    flex: 1;
  }
  .hint {
    margin: 0;
    font-size: 11px;
    color: var(--muted);
    text-align: center;
  }
</style>
