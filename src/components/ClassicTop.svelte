<script lang="ts">
  import ProfileSwitch from './ProfileSwitch.svelte';
  import { LOCALE, t } from '../lib/i18n';
  import { onDestroy } from 'svelte';
  import { app } from '../lib/app.svelte';
  import { rig } from '../lib/rig.svelte';
  import { rotor } from '../lib/rotor.svelte';
  import { dx } from '../lib/dxpath.svelte';
  import { prop } from '../lib/propagation.svelte';
  import { kpLabel } from '../lib/propagation';
  import { fmtMinutes, sunTimes } from '../lib/sun';
  import { gridToLatLon, isGrid } from '../lib/geo';
  import SevenSeg from './SevenSeg.svelte';
  import ToolsMenu from './ToolsMenu.svelte';

  let now = $state(new Date());
  const tick = setInterval(() => (now = new Date()), 1000);
  onDestroy(() => clearInterval(tick));

  /** 14074000 Hz → "14.074.000" (até 9 dígitos, como o mostrador do rádio). */
  function ledFreq(hz: number): string {
    const s = String(Math.round(hz)).padStart(7, ' ');
    const mhz = s.slice(0, -6).trim() || '0';
    return `${mhz}.${s.slice(-6, -3)}.${s.slice(-3)}`;
  }

  const typedHz = $derived.by(() => {
    const n = Number(app.draft.freq.replace(',', '.'));
    return app.draft.freq && isFinite(n) && n > 0 ? n * 1e6 : 0;
  });
  const rx = $derived(rig.live.connected && rig.live.freqHz ? ledFreq(rig.live.freqHz) : typedHz ? ledFreq(typedHz) : 'OFFLINE');
  const live = $derived(rig.live.connected && !!rig.live.freqHz);
  /** Split: o rádio transmite num VFO e recebe no outro. */
  const split = $derived(live && !!rig.live.txHz && rig.live.txHz !== rig.live.freqHz);
  /** VFO A e VFO B em mostradores separados, como no rádio. */
  const rxV = $derived(live ? (rig.live.rxVfo ?? 'A') : 'A');
  const txV = $derived(live ? (rig.live.txVfo ?? 'A') : 'A');
  const aHz = $derived(live ? (rig.live.vfoAHz ?? rig.live.freqHz) : 0);
  const bHz = $derived(live ? (rig.live.vfoBHz ?? (split ? rig.live.txHz! : 0)) : 0);
  const aTxt = $derived(live ? (aHz ? ledFreq(aHz) : '--.---.---') : rx);
  const bTxt = $derived(bHz ? ledFreq(bHz) : '--.---.---');
  const bTip = $derived(
    live && !bHz ? t('VFO B: este rádio não informa o VFO B pelo CAT (FT-817/857/897 e WSJT-X só mostram o VFO em uso)') : t('VFO B'),
  );
  function vfoColor(v: 'A' | 'B', hz: number): string {
    if (!live) return v === 'A' && typedHz ? '#c98b2b' : v === 'A' ? '#ffa726' : '#3a3a3a';
    if (!hz) return '#3a3a3a';
    if (txV === v && split) return '#f87171';
    return rxV === v ? '#ffa726' : '#8a6a3a';
  }
  const modeTxt = $derived(rig.live.connected && rig.live.mode ? rig.live.mode : app.draft.mode);
  const wsjtxOn = $derived(now.getTime() - rig.wsjtxSeen < 30_000);
  const utc = $derived(now.toISOString().slice(11, 19));

  const my = $derived(isGrid(app.station.grid) ? gridToLatLon(app.station.grid) : undefined);
  const sun = $derived(my ? sunTimes(my.lat, my.lon, now) : null);

  const s = $derived(prop.solar);
  const kpCls = $derived(s?.k === undefined ? '' : s.k < 3 ? 'ok' : s.k < 5 ? 'warn' : 'bad');
  import { tools } from '../lib/tools.svelte';
  import { skin } from '../lib/skin.svelte';
</script>

<header class="ctop">
  <button class="brand" onclick={() => tools.run('about')} title={t('Sobre o Papa Yankee Logger')}>
    <img src="/icone.svg" alt="" width="30" height="30" />
    <span class="br" title={t('Papa Yankee Logger — sistema brasileiro, feito no Brasil por PR8EP')}>
      <img src="/bandeira-br.svg" alt={t('Brasil')} width="22" height="15" />
      <span>{t('Feito no Brasil')}</span>
    </span>
  </button>

  <button class="led" class:live onclick={() => (rig.active ? app.openSettings('radio') : app.openWizard(1))} title={rig.live.error ?? t('Rádio (clique para configurar)')}>
    <span class="digits">
      {#each ['A', 'B'] as const as v (v)}
        {@const hz = v === 'A' ? aHz : bHz}
        <span class="vfo" class:cur={live && rxV === v} title={v === 'B' ? bTip : t('VFO A')}>
          <span class="vlbl">
            <b>VFO {v}</b>
            <span class="tags">
              {#if live && rxV === v}<i class="rx">RX</i>{/if}
              {#if live && txV === v && hz}<i class="tx">TX</i>{/if}
            </span>
          </span>
          <SevenSeg text={v === 'A' ? aTxt : bTxt} digits={10} height={30} color={vfoColor(v, hz)} />
        </span>
      {/each}
      {#if split}<i class="splitTag">SPLIT</i>{/if}
    </span>
    <span class="lbl r"><i class="mode">{modeTxt}</i><i class:on={rig.wsjtxCfg.enabled && wsjtxOn} title="WSJT-X">{rig.wsjtx?.transmitting && wsjtxOn ? 'TX' : 'RX'}</i></span>
  </button>

  <div class="rot" class:dis={!rotor.cfg.enabled}>
    <div class="col">
      <span class="h">{t('Azimute')}</span>
      <button class="led small" onclick={() => (rotor.cfg.enabled ? (rotor.open = !rotor.open) : app.openSettings('rotor'))} title={rotor.cfg.enabled ? t('Rotor: clique para a rosa dos ventos') : t('Configurar o rotor')}>
        <SevenSeg text={rotor.cfg.enabled && rotor.live.connected ? String(Math.round(rotor.live.az) % 360).padStart(3, ' ') : '---'} height={24} color="#ffa726" />
      </button>
    </div>
    <div class="col">
      <span class="h">{t('Rumo DX')}</span>
      <span class="sp mono">
        <span title={t('Rumo curto')}>{dx.path ? Math.round(dx.path.az) + '°' : '—'}</span>
        <span class="dim" title={t('Rumo longo')}>{dx.path ? Math.round((dx.path.az + 180) % 360) + '°' : ''}</span>
      </span>
    </div>
    {#if rotor.cfg.enabled}
      <div class="col btns">
        <button class="small" disabled={!dx.path || !rotor.live.connected} onclick={() => rotor.goto(dx.path!.az)} title={t('Virar a antena para o rumo curto (Ctrl+R)')}>{t('Curto')}</button>
        <button class="small" disabled={!dx.path || !rotor.live.connected} onclick={() => rotor.goto(dx.path!.az + 180)} title={t('Virar para o rumo longo (Ctrl+Shift+R)')}>{t('Longo')}</button>
        <button class="small" disabled={!rotor.live.connected} onclick={() => rotor.stop()}>{t('Parar')}</button>
      </div>
    {/if}
  </div>

  <div class="clock">
    <span class="mono utc">{utc}<small>Z</small></span>
    {#if app.station.call}<button class="ghost st mono" onclick={() => app.openSettings()} title={t('Configurar a estação')}>{app.station.call} · {app.station.grid || '—'}</button>{/if}
    <ProfileSwitch />
  </div>

  <ToolsMenu />
  <nav class="tools">
    <button class="ico" onclick={() => app.importAdif()} title={t('Importar log (ADIF, CSV ou Cabrillo)')} aria-label={t('Importar log (ADIF, CSV ou Cabrillo)')}>
      <svg viewBox="0 0 24 24"><path d="M12 3v12m0 0-4-4m4 4 4-4M4 17v3h16v-3" /></svg>
    </button>
    <button class="ico" onclick={() => app.exportAdif()} disabled={!app.log.length} title={t('Exportar ADIF')} aria-label={t('Exportar ADIF')}>
      <svg viewBox="0 0 24 24"><path d="M12 15V3m0 0L8 7m4-4 4 4M4 17v3h16v-3" /></svg>
    </button>
    <button class="ico" onclick={() => app.setBottom('cluster')} title={t('DX Cluster (F8)')} aria-label="Cluster">
      <svg viewBox="0 0 24 24"><path d="M5 12a7 7 0 0 1 14 0M8 12a4 4 0 0 1 8 0" /><circle cx="12" cy="12" r="1.5" /><path d="M12 13.5V21" /></svg>
    </button>
    <button class="ico" onclick={() => app.setBottom('prop')} title={t('Propagação (F9)')} aria-label={t('Propagação')}>
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1" /></svg>
    </button>
    <button class="ico" onclick={() => app.setLayout('moderna')} title={t('Trocar para a tela moderna')} aria-label={t('Tela moderna')}>
      <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2" /><path d="M3 10h18M10 10v10" /></svg>
    </button>
    <button class="ico" onclick={() => skin.next()} title={t('Aparência: {0}. Clique para trocar.', t(skin.label))} aria-label={t('Trocar a aparência')}>
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" /><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor" /></svg>
    </button>
    <button class="ico" onclick={() => app.openSettings()} title={t('Configurações')} aria-label={t('Configurações')}>
      <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" /></svg>
    </button>
  </nav>

  <button class="solar mono" onclick={() => app.setBottom('prop')} title={prop.solarError ? t('Propagação: {0}', prop.solarError) : t('Dados do hamqsl.com (N0NBH) · {0}', s?.updated ?? '')}>
    {#if s}
      <span class={kpCls}>Kp {s.k?.toLocaleString(LOCALE) ?? '—'} ({t(kpLabel(s.k))})</span>
      <span>A {s.a ?? '—'}</span>
      <span>SFI {s.sfi ?? '—'}</span>
      <span>{t('Manchas')} {s.sunspots ?? '—'}</span>
    {:else}
      <span class="dim">{prop.solarError ? t('Propagação indisponível') : t('Propagação…')}</span>
    {/if}
    {#if sun}<span>☀ {fmtMinutes(sun.rise)}Z</span><span>☾ {fmtMinutes(sun.set)}Z</span>{/if}
  </button>
</header>

<style>
  button.brand {
    background: none;
    border: none;
    padding: 0;
    cursor: pointer;
    color: inherit;
    font: inherit;
    text-align: left;
  }

  .ctop {
    display: flex;
    align-items: center;
    gap: 14px;
    padding: 6px 12px;
    background: linear-gradient(180deg, var(--s-bar1, #1b2738), var(--s-bar2, #121b29));
    border-bottom: 1px solid var(--l-bar, #000);
    flex-wrap: wrap;
  }
  .brand {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .br {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 2px 8px 2px 3px;
    border: 1px solid rgba(0, 156, 59, 0.55);
    border-radius: 999px;
    background: linear-gradient(90deg, rgba(0, 156, 59, 0.22), rgba(255, 223, 0, 0.1));
    white-space: nowrap;
  }
  .br img {
    border-radius: 2px;
    box-shadow: 0 0 0 1px rgba(255, 255, 255, 0.15);
  }
  .br span {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--t-br, #ffdf00);
  }
  /* mostrador: sempre preto, como num rádio; o texto dentro dele não segue a aparência */
  .led,
  .solar {
    --text: #e6eef9;
    --muted: #8fa6c6;
    --dim: #5c7396;
  }
  .led {
    display: flex;
    align-items: center;
    gap: 8px;
    background: #050505;
    border: 1px solid #333;
    border-radius: 4px;
    padding: 4px 8px;
    box-shadow: inset 0 0 12px #000;
  }
  .led:hover {
    border-color: #555;
  }
  .led.small {
    padding: 3px 6px;
  }
  .digits {
    display: flex;
    gap: 14px;
  }
  .lbl {
    display: flex;
    flex-direction: column;
    font-size: 10px;
    color: #9aa4b2;
    line-height: 1.5;
  }
  .lbl i {
    font-style: normal;
    font-weight: 700;
  }
  .vfo {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 1px 4px;
    border-radius: 3px;
  }
  .vfo.cur {
    background: #ffa72610;
  }
  .vlbl {
    display: flex;
    flex-direction: column;
    font-size: 10px;
    line-height: 1.4;
    color: #9aa4b2;
    min-width: 38px;
  }
  .vlbl b {
    font-weight: 700;
  }
  .tags {
    display: flex;
    gap: 3px;
    min-height: 14px;
  }
  .tags i {
    font-style: normal;
    font-weight: 700;
  }
  .tags .rx {
    color: #22c55e;
  }
  .tags .tx {
    color: #f87171;
  }
  .splitTag {
    align-self: center;
    font-style: normal;
    font-size: 10px;
    font-weight: 700;
    color: #f87171;
  }
  .lbl.r i {
    color: #555;
  }
  .lbl.r i.on {
    color: #22c55e;
  }
  .lbl .mode {
    color: #ffa726 !important;
    min-width: 34px;
  }
  .rot {
    display: flex;
    gap: 12px;
    align-items: flex-end;
  }
  .rot.dis {
    opacity: 0.7;
  }
  .col {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .h {
    font-size: 10px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
  }
  .sp {
    display: flex;
    gap: 8px;
    font-size: 16px;
    font-weight: 700;
    color: var(--accent);
    padding: 4px 0;
  }
  .dim {
    color: var(--dim);
    font-weight: 400;
  }
  .btns {
    flex-direction: row;
    gap: 4px;
  }
  .small {
    padding: 2px 8px;
    font-size: 11px;
  }
  button:disabled {
    opacity: 0.45;
    cursor: default;
  }
  .clock {
    display: flex;
    flex-direction: column;
    align-items: center;
    line-height: 1.1;
  }
  .utc {
    font-size: 22px;
    font-weight: 700;
    color: var(--accent);
  }
  .utc small {
    font-size: 12px;
    color: var(--muted);
  }
  .st {
    padding: 0 6px;
    font-size: 12px;
    font-weight: 700;
  }
  .tools {
    display: flex;
    gap: 2px;
  }
  .ico {
    padding: 5px;
    background: transparent;
    border-color: transparent;
    color: var(--muted);
  }
  .ico:hover {
    color: var(--text);
    background: var(--panel-2);
  }
  .ico svg {
    width: 20px;
    height: 20px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.8;
    stroke-linecap: round;
    stroke-linejoin: round;
    display: block;
  }
  .solar {
    margin-left: auto;
    display: flex;
    gap: 12px;
    background: #000;
    border: 1px solid #222;
    border-radius: 3px;
    padding: 3px 10px;
    font-size: 12px;
    font-weight: 700;
    color: #facc15;
  }
  .solar .ok {
    color: #4ade80;
  }
  .solar .warn {
    color: #fb923c;
  }
  .solar .bad {
    color: #f87171;
  }
  /* tela estreita ou baixa: o topo encolhe para sobrar lugar para o mapa e o log (0.48.2) */
  @media (max-width: 1200px), (max-height: 620px) {
    .ctop {
      zoom: 0.85;
      gap: 6px 10px;
      padding: 4px 12px;
    }
    .br span {
      display: none;
    }
    .br {
      padding: 2px 3px;
    }
  }
</style>
