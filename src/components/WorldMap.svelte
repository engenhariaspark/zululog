<script lang="ts">
  import { tint } from '../lib/skin.svelte';
  import { LOCALE, t } from '../lib/i18n';
  import { onDestroy, onMount } from 'svelte';
  import { feature, mesh } from 'topojson-client';
  import type { Topology, GeometryCollection } from 'topojson-specification';
  import world from 'world-atlas/countries-50m.json';
  import { app } from '../lib/app.svelte';
  import { cluster, lookup } from '../lib/net.svelte';
  import { bearing, distanceKm, gridToLatLon, isGrid } from '../lib/geo';
  import { greatCircle, subsolar, sunAltitude } from '../lib/sun';
  import { isConfirmed, alertFor, matrixIndex, type Alert } from '../lib/worked';
  import type { SpotItem } from '../lib/spots';

  /** Mapa-múndi: linha cinza ao vivo, sua estação, o indicativo da vez, QSOs e spots. */

  type LL = { lat: number; lon: number };

  // ------------------------------------------------ preferências
  const PREF = 'zululog.map';
  const pref = (() => {
    try {
      return { qsos: 'todos', spots: true, grey: true, ...(JSON.parse(localStorage.getItem(PREF) ?? '{}') as object) } as {
        qsos: 'nenhum' | 'recentes' | 'todos';
        spots: boolean;
        grey: boolean;
      };
    } catch {
      return { qsos: 'todos' as const, spots: true, grey: true };
    }
  })();
  let showQsos = $state(pref.qsos);
  let showSpots = $state(pref.spots);
  let showGrey = $state(pref.grey);
  $effect(() => localStorage.setItem(PREF, JSON.stringify({ qsos: showQsos, spots: showSpots, grey: showGrey })));

  // ------------------------------------------------ geometria do mundo (uma vez)
  const topo = world as unknown as Topology<{ countries: GeometryCollection; land: GeometryCollection }>;
  function ringsToPath(geo: GeoJSON.Geometry, p: Path2D) {
    const poly = (rings: number[][][]) => {
      for (const r of rings) {
        r.forEach(([lon, lat], i) => (i ? p.lineTo(lon, -lat) : p.moveTo(lon, -lat)));
        p.closePath();
      }
    };
    if (geo.type === 'Polygon') poly(geo.coordinates as number[][][]);
    else if (geo.type === 'MultiPolygon') for (const pg of geo.coordinates as number[][][][]) poly(pg);
    else if (geo.type === 'MultiLineString')
      for (const l of geo.coordinates as number[][][]) l.forEach(([lon, lat], i) => (i ? p.lineTo(lon, -lat) : p.moveTo(lon, -lat)));
  }
  const landPath = new Path2D();
  const land = feature(topo, topo.objects.land) as unknown as GeoJSON.FeatureCollection;
  for (const f of land.features) ringsToPath(f.geometry, landPath);
  const borderPath = new Path2D();
  ringsToPath(mesh(topo, topo.objects.countries, (a, b) => a !== b) as unknown as GeoJSON.Geometry, borderPath);
  const gridPath = new Path2D();
  for (let lon = -180; lon <= 180; lon += 30) {
    gridPath.moveTo(lon, -90);
    gridPath.lineTo(lon, 90);
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    gridPath.moveTo(-180, -lat);
    gridPath.lineTo(180, -lat);
  }

  // ------------------------------------------------ vista
  let wrap = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let W = $state(800);
  let H = $state(400);
  let zoom = $state(1);
  let cx = $state(0);
  let cy = $state(8);
  // enche a largura, mas sempre mostra pelo menos 135° de latitude (60°S a 75°N)
  const k = $derived(Math.min(Math.max(W / 360, H / 170), H / 135));
  const s = $derived(k * zoom);

  function clampView() {
    const halfH = H / 2 / s;
    cy = Math.max(-90 + halfH, Math.min(90 - halfH, cy));
    if (90 - halfH < -90 + halfH) cy = 0;
    cx = ((((cx + 180) % 360) + 360) % 360) - 180;
    // o mundo inteiro cabe na largura: uma cópia só, centralizada
    if (360 * s <= W + 1) cx = 0;
  }
  const X = (lon: number, off = 0) => (lon + off - cx) * s + W / 2;
  const Y = (lat: number) => (cy - lat) * s + H / 2;

  // ------------------------------------------------ dados
  let now = $state(Date.now());
  const tick = setInterval(() => (now = Date.now()), 60_000);
  onDestroy(() => clearInterval(tick));
  const sun = $derived(subsolar(new Date(now)));

  const home = $derived<LL | undefined>(isGrid(app.station.grid) ? gridToLatLon(app.station.grid) : undefined);

  function posOf(call: string, grid?: string): LL | undefined {
    if (grid && isGrid(grid)) return gridToLatLon(grid);
    const i = app.lookup(call);
    return i ? { lat: i.lat, lon: i.lon } : undefined;
  }

  interface Pt extends LL {
    kind: 'qso' | 'spot' | 'target';
    label: string;
    color: string;
    r: number;
    spot?: SpotItem;
  }

  const qsoPts = $derived.by<Pt[]>(() => {
    if (showQsos === 'nenhum') return [];
    const list = showQsos === 'recentes' ? app.log.slice(-200) : app.log;
    const agg = new Map<string, { lat: number; lon: number; n: number; conf: number; calls: string[] }>();
    for (const q of list) {
      const p = posOf(q.call, q.grid);
      if (!p) continue;
      const key = `${Math.round(p.lat * 2)},${Math.round(p.lon * 2)}`;
      let a = agg.get(key);
      if (!a) agg.set(key, (a = { lat: p.lat, lon: p.lon, n: 0, conf: 0, calls: [] }));
      a.n++;
      if (isConfirmed(q)) a.conf++;
      if (a.calls.length < 6 && !a.calls.includes(q.call)) a.calls.push(q.call);
    }
    return [...agg.values()].map((a) => ({
      lat: a.lat,
      lon: a.lon,
      kind: 'qso' as const,
      label: t('{0}{1} · {2} QSO{3}{4}', a.calls.join(', '), a.n > a.calls.length ? '…' : '', a.n, a.n > 1 ? 's' : '', a.conf ? t(', {0} confirmado{1}', a.conf, a.conf > 1 ? 's' : '') : ''),
      color: a.conf ? tint('#22c55e') : tint('#3b82f6'),
      r: Math.min(9, 4.5 + Math.log2(a.n)),
    }));
  });

  const index = $derived(matrixIndex(app.log));
  const ALERT_COLOR: Record<Alert, string> = {
    NEW_ONE: tint('#ef4444'),
    NEW_BAND: tint('#f59e0b'),
    NEW_MODE: tint('#f59e0b'),
    NEW_SLOT: tint('#f59e0b'),
    WORKED: tint('#60a5fa'),
    CONFIRMED: tint('#4ade80'),
  };
  const spotPts = $derived.by<Pt[]>(() => {
    if (!showSpots) return [];
    const out: Pt[] = [];
    for (const sp of cluster.spots.slice(0, 200)) {
      const info = app.lookup(sp.call);
      if (!info) continue;
      const al = alertFor(index(info), sp.band, sp.mode);
      out.push({
        lat: info.lat,
        lon: info.lon,
        kind: 'spot',
        label: `${sp.call} · ${sp.freqKhz.toFixed(1)} ${sp.mode} · ${info.name}`,
        color: ALERT_COLOR[al],
        r: 6,
        spot: sp,
      });
    }
    return out;
  });

  const target = $derived.by<Pt | undefined>(() => {
    const c = app.draft.call;
    if (c.length < 3) return undefined;
    const qd = lookup.data && lookup.data.call === c ? lookup.data : undefined;
    const p =
      isGrid(app.draft.grid) ? gridToLatLon(app.draft.grid) : qd?.lat !== undefined && qd?.lon !== undefined ? { lat: qd.lat, lon: qd.lon } : posOf(c);
    if (!p) return undefined;
    const extra = home ? t(' · {0} km · {1}°', Math.round(distanceKm(home, p)).toLocaleString(LOCALE), Math.round(bearing(home, p))) : '';
    return { ...p, kind: 'target', label: `${c}${extra}`, color: tint('#22d3ee'), r: 7 };
  });

  // ------------------------------------------------ linha cinza (imagem 360×180)
  const grey = document.createElement('canvas');
  grey.width = 360;
  grey.height = 180;
  $effect(() => {
    const g = grey.getContext('2d')!;
    const img = g.createImageData(360, 180);
    for (let j = 0; j < 180; j++) {
      const lat = 89.5 - j;
      for (let i = 0; i < 360; i++) {
        const alt = sunAltitude(lat, -179.5 + i, sun);
        const a = alt >= 0 ? 0 : alt <= -12 ? 0.58 : (-alt / 12) * 0.58;
        const o = (j * 360 + i) * 4;
        img.data[o] = 2;
        img.data[o + 1] = 6;
        img.data[o + 2] = 23;
        img.data[o + 3] = Math.round(a * 255);
      }
    }
    g.putImageData(img, 0, 0);
    draw();
  });

  // ------------------------------------------------ desenho
  let raf = 0;
  function draw() {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(paint);
  }
  $effect(() => {
    void [W, H, s, cx, cy, qsoPts, spotPts, target, home, showGrey, sun];
    draw();
  });

  const offsets = () => (360 * s <= W + 1 ? [0] : [-360, 0, 360].filter((o) => X(180, o) > 0 && X(-180, o) < W));

  function paint() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(W * dpr)) canvas.width = Math.round(W * dpr);
    if (canvas.height !== Math.round(H * dpr)) canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = tint('#0b1d33');
    ctx.fillRect(0, 0, W, H);
    const offs = offsets();
    for (const off of offs) {
      ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * X(0, off), dpr * Y(0));
      ctx.lineWidth = 0.6 / s;
      ctx.strokeStyle = tint('#1e3a5f66');
      ctx.stroke(gridPath);
      ctx.fillStyle = tint('#1f3b2c');
      ctx.fill(landPath);
      ctx.lineWidth = 0.7 / s;
      ctx.strokeStyle = tint('#4b6b5588');
      ctx.stroke(borderPath);
      ctx.strokeStyle = tint('#5f8a6c');
      ctx.lineWidth = 0.6 / s;
      ctx.stroke(landPath);
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (showGrey) {
      ctx.imageSmoothingEnabled = true;
      for (const off of offs) ctx.drawImage(grey, X(-180, off), Y(90), 360 * s, 180 * s);
      for (const off of offs) {
        const x = X(sun.lon, off),
          y = Y(sun.lat);
        ctx.beginPath();
        ctx.arc(x, y, 7, 0, Math.PI * 2);
        ctx.fillStyle = tint('#facc15');
        ctx.shadowColor = tint('#facc15');
        ctx.shadowBlur = 14;
        ctx.fill();
        ctx.shadowBlur = 0;
      }
    }

    // caminho até o indicativo da vez
    if (home && target) {
      const pts = greatCircle(home, target);
      ctx.strokeStyle = tint('#22d3ee');
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      // a rota que cruza ±180° continua do outro lado do mapa, mesmo com uma cópia só do mundo
      const whole = offs.length === 1 && 360 * s <= W + 1;
      ctx.save();
      if (whole) {
        ctx.beginPath();
        ctx.rect(X(-180), 0, 360 * s, H);
        ctx.clip();
      }
      for (const off of whole ? [-360, 0, 360] : offs) {
        ctx.beginPath();
        let prev: number | undefined;
        let base = 0;
        for (const p of pts) {
          // não deixa a linha atravessar o mapa na troca de -180/+180
          if (prev !== undefined && Math.abs(p.lon + base - prev) > 180) base += p.lon + base < prev ? 360 : -360;
          const lon = p.lon + base;
          const x = X(lon, off),
            y = Y(p.lat);
          if (prev === undefined) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
          prev = lon;
        }
        ctx.stroke();
      }
      ctx.restore();
      ctx.setLineDash([]);
    }

    const dot = (p: Pt) => {
      for (const off of offs) {
        const x = X(p.lon, off),
          y = Y(p.lat);
        if (x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
        ctx.beginPath();
        if (p.kind === 'spot') {
          ctx.moveTo(x, y - p.r - 1);
          ctx.lineTo(x + p.r, y + p.r - 1);
          ctx.lineTo(x - p.r, y + p.r - 1);
          ctx.closePath();
        } else ctx.arc(x, y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.globalAlpha = p.kind === 'qso' ? 0.75 : 1;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.lineWidth = 1;
        ctx.strokeStyle = tint('#020617');
        ctx.stroke();
      }
    };
    qsoPts.forEach(dot);
    spotPts.forEach(dot);

    /** etiqueta à direita (r) ou à esquerda (l) do ponto */
    const label = (p: LL, text: string, color: string, side: 'r' | 'l' = 'r') => {
      ctx.font = '600 12px "Segoe UI", sans-serif';
      const w = ctx.measureText(text).width;
      for (const off of offs) {
        const x = X(p.lon, off),
          y = Y(p.lat);
        const x0 = side === 'r' ? x + 9 : x - 19 - w;
        ctx.fillStyle = tint('#020617cc');
        ctx.fillRect(x0, y - 9, w + 10, 18);
        ctx.fillStyle = color;
        ctx.fillText(text, x0 + 5, y + 4);
      }
    };
    // DX perto de casa: as etiquetas vão para lados opostos, para uma não cobrir a outra
    let targetSide: 'r' | 'l' = 'r';
    let homeSide: 'r' | 'l' = 'r';
    if (target && home) {
      const dx = X(target.lon, 0) - X(home.lon, 0);
      const dy = Y(target.lat) - Y(home.lat);
      ctx.font = '600 12px "Segoe UI", sans-serif';
      const near = Math.abs(dy) < 22 && Math.abs(dx) < ctx.measureText(target.label).width + 30;
      if (near) [targetSide, homeSide] = dx < 0 ? ['l', 'r'] : ['r', 'l'];
    }
    if (target) {
      dot(target);
      label(target, target.label, tint('#22d3ee'), targetSide);
    }
    if (home) {
      for (const off of offs) {
        const x = X(home.lon, off),
          y = Y(home.lat);
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fillStyle = tint('#f472b6');
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
      }
      label(home, app.station.call || t('Casa'), tint('#f9a8d4'), homeSide);
    }
  }

  // ------------------------------------------------ interação
  let tip = $state<{ x: number; y: number; text: string } | null>(null);
  let drag: { x: number; y: number; cx: number; cy: number; moved: boolean } | null = null;

  function nearest(mx: number, my: number): Pt | undefined {
    let best: Pt | undefined;
    let bd = 10;
    const all = [...(target ? [target] : []), ...spotPts, ...qsoPts];
    for (const p of all)
      for (const off of offsets()) {
        const d = Math.hypot(X(p.lon, off) - mx, Y(p.lat) - my);
        if (d < bd) {
          bd = d;
          best = p;
        }
      }
    return best;
  }

  function rel(e: MouseEvent) {
    const r = canvas!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function down(e: MouseEvent) {
    if (e.button !== 0) return;
    const p = rel(e);
    drag = { x: p.x, y: p.y, cx, cy, moved: false };
  }
  function move(e: MouseEvent) {
    const p = rel(e);
    if (drag && (e.buttons & 1)) {
      if (Math.abs(p.x - drag.x) + Math.abs(p.y - drag.y) > 3) drag.moved = true;
      cx = drag.cx - (p.x - drag.x) / s;
      cy = drag.cy + (p.y - drag.y) / s;
      clampView();
      tip = null;
      return;
    }
    const n = nearest(p.x, p.y);
    tip = n ? { x: p.x, y: p.y, text: n.label + (n.kind === 'spot' ? t(' — clique para ir') : '') } : null;
  }
  function up(e: MouseEvent) {
    // só o botão esquerdo leva o rádio para o spot
    if (e.button !== 0) return;
    const was = drag;
    drag = null;
    if (!was || was.moved) return;
    const p = rel(e);
    const n = nearest(p.x, p.y);
    if (n?.spot) app.takeSpot(n.spot);
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    const p = rel(e);
    const lon = cx + (p.x - W / 2) / s;
    const lat = cy - (p.y - H / 2) / s;
    zoom = Math.max(1, Math.min(24, zoom * (e.deltaY < 0 ? 1.25 : 0.8)));
    cx = lon - (p.x - W / 2) / s;
    cy = lat + (p.y - H / 2) / s;
    clampView();
  }
  function reset() {
    zoom = 1;
    cx = 0;
    cy = 8;
    clampView();
  }
  function centerHome() {
    if (!home) return;
    cx = home.lon;
    cy = home.lat;
    zoom = Math.max(zoom, 2.5);
    clampView();
  }

  let ro: ResizeObserver | undefined;
  onMount(() => {
    ro = new ResizeObserver(([e]) => {
      W = Math.max(200, e.contentRect.width);
      H = Math.max(150, e.contentRect.height);
      clampView();
    });
    if (wrap) ro.observe(wrap);
    canvas?.addEventListener('wheel', wheel, { passive: false });
  });
  onDestroy(() => {
    ro?.disconnect();
    cancelAnimationFrame(raf);
  });

  const utc = $derived(new Date(now).toISOString().slice(11, 16));
</script>

<div class="map" bind:this={wrap}>
  <canvas
    bind:this={canvas}
    style:width="{W}px"
    style:height="{H}px"
    onmousedown={down}
    onmousemove={move}
    onmouseup={up}
    onmouseleave={() => {
      tip = null;
      drag = null;
    }}
    ondblclick={reset}
  ></canvas>

  <div class="ctl">
    <select bind:value={showQsos} title={t('QSOs no mapa')}>
      <option value="todos">{t('Todos os QSOs')}</option>
      <option value="recentes">{t('Últimos 200 QSOs')}</option>
      <option value="nenhum">{t('Sem QSOs')}</option>
    </select>
    <label><input type="checkbox" bind:checked={showSpots} /> {t('Spots')}</label>
    <label><input type="checkbox" bind:checked={showGrey} /> {t('Linha cinza')}</label>
    <button class="ghost" onclick={centerHome} disabled={!home} title={t('Aproximar na sua estação')}>{t('Minha estação')}</button>
    <button class="ghost" onclick={reset} title={t('Mundo inteiro (ou duplo clique)')}>{t('Mundo')}</button>
  </div>

  <div class="leg">
    <span><i style:background={tint('#f472b6')}></i>{t('Você')}</span>
    <span><i style:background={tint('#22d3ee')}></i>{t('Indicativo')}</span>
    <span><i style:background={tint('#3b82f6')}></i>{t('Trabalhado')}</span>
    <span><i style:background={tint('#22c55e')}></i>{t('Confirmado')}</span>
    <span><i class="tri" style:border-bottom-color={tint('#ef4444')}></i>{t('Spot país novo')}</span>
    <span><i class="tri" style:border-bottom-color={tint('#f59e0b')}></i>{t('Spot banda/modo')}</span>
    {#if showGrey}<span class="mono">☀ {utc}Z</span>{/if}
  </div>

  {#if tip}<div class="tip" style:left="{tip.x + 14}px" style:top="{tip.y + 10}px">{tip.text}</div>{/if}
</div>

<style>
  .map {
    position: relative;
    flex: 1;
    min-height: 0;
    min-width: 0;
    overflow: hidden;
    border-radius: 10px;
    border: 1px solid var(--line);
    background: var(--m-sea, #0b1d33);
  }
  canvas {
    display: block;
    cursor: grab;
  }
  canvas:active {
    cursor: grabbing;
  }
  .ctl {
    position: absolute;
    top: 8px;
    left: 8px;
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 5px 8px;
    border-radius: 8px;
    background: var(--m-box, #020617cc);
    border: 1px solid var(--line);
    font-size: 12px;
  }
  .ctl select {
    width: auto;
    padding: 2px 6px;
    font-size: 12px;
  }
  .ctl label {
    flex-direction: row;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    text-transform: none;
    letter-spacing: 0;
    color: var(--text);
  }
  .ctl input {
    width: auto;
  }
  .ctl button {
    padding: 2px 8px;
    font-size: 12px;
  }
  .leg {
    position: absolute;
    bottom: 8px;
    left: 8px;
    display: flex;
    gap: 12px;
    padding: 4px 10px;
    border-radius: 8px;
    background: var(--m-box, #020617cc);
    font-size: 11px;
    color: var(--muted);
  }
  .leg span {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .leg i {
    width: 9px;
    height: 9px;
    border-radius: 50%;
  }
  .leg i.tri {
    width: 0;
    height: 0;
    border-radius: 0;
    border-left: 5px solid transparent;
    border-right: 5px solid transparent;
    border-bottom: 9px solid;
  }
  .tip {
    position: absolute;
    pointer-events: none;
    padding: 4px 8px;
    border-radius: 6px;
    background: var(--m-box, #020617ee);
    border: 1px solid var(--line-2);
    font-size: 12px;
    white-space: nowrap;
    z-index: 2;
  }
  /* mapa estreito: os controles e a legenda quebram a linha, em vez de sair dele (0.48.2) */
  .ctl,
  .leg {
    flex-wrap: wrap;
    max-width: calc(100% - 16px);
    row-gap: 2px;
  }
  .ctl button,
  .ctl label,
  .leg span {
    white-space: nowrap;
  }
  @media (max-width: 1280px), (max-height: 620px) {
    .ctl {
      top: 4px;
      left: 4px;
      gap: 4px 6px;
      padding: 2px 6px;
      font-size: 11px;
    }
    .ctl select,
    .ctl label,
    .ctl button {
      padding: 1px 4px;
      font-size: 11px;
    }
  }
  /* o mapa vale mais que a legenda quando a tela é baixa */
  @media (max-height: 620px) {
    .leg {
      display: none;
    }
  }
</style>
