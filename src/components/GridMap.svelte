<script lang="ts">
  import { tint, skin } from '../lib/skin.svelte';
  import { t } from '../lib/i18n';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { feature, mesh } from 'topojson-client';
  import type { Topology, GeometryCollection } from 'topojson-specification';
  import world from 'world-atlas/countries-50m.json';
  import { gridToLatLon, isGrid, latLonToGrid } from '../lib/geo';
  import type { GridCell } from '../lib/awards';

  /**
   * Mapa de grids (Maidenhead, 4 letras = 2° × 1°): trabalhado em azul, confirmado em verde.
   * Roda do mouse aproxima, arrastar move, duplo clique volta para a sua região.
   */
  let { cells, home = '', near, onpick }: { cells: Map<string, GridCell>; home?: string; /** Sem grid ainda: abre nesta região. */ near?: { lat: number; lon: number }; onpick?: (grid: string) => void } = $props();
  /** Escolhendo o grid da estação: aproxima mais e o clique devolve o grid de 6 letras. */
  const maxZoom = $derived(onpick ? 400 : 40);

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
  for (const f of (feature(topo, topo.objects.land) as unknown as GeoJSON.FeatureCollection).features) ringsToPath(f.geometry, landPath);
  const borderPath = new Path2D();
  ringsToPath(mesh(topo, topo.objects.countries, (a, b) => a !== b) as unknown as GeoJSON.Geometry, borderPath);
  /** linhas dos campos (20° × 10°) */
  const fieldPath = new Path2D();
  for (let lon = -180; lon <= 180; lon += 20) {
    fieldPath.moveTo(lon, -90);
    fieldPath.lineTo(lon, 90);
  }
  for (let lat = -90; lat <= 90; lat += 10) {
    fieldPath.moveTo(-180, -lat);
    fieldPath.lineTo(180, -lat);
  }
  /** linhas dos quadrados (2° × 1°), só com zoom */
  const squarePath = new Path2D();
  for (let lon = -180; lon <= 180; lon += 2) {
    squarePath.moveTo(lon, -90);
    squarePath.lineTo(lon, 90);
  }
  for (let lat = -90; lat <= 90; lat += 1) {
    squarePath.moveTo(-180, -lat);
    squarePath.lineTo(180, -lat);
  }

  /** canto sudoeste do grid de 4 letras */
  function sw(g: string): { lon: number; lat: number } {
    return { lon: (g.charCodeAt(0) - 65) * 20 - 180 + Number(g[2]) * 2, lat: (g.charCodeAt(1) - 65) * 10 - 90 + Number(g[3]) };
  }

  // ------------------------------------------------ vista
  let wrap = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let W = $state(800);
  let H = $state(400);
  let zoom = $state(1);
  let cx = $state(0);
  let cy = $state(0);
  const k = $derived(Math.min(W / 360, H / 180));
  const s = $derived(k * zoom);
  const X = (lon: number) => (lon - cx) * s + W / 2;
  const Y = (lat: number) => (cy - lat) * s + H / 2;

  function clampView() {
    const halfW = W / 2 / s;
    const halfH = H / 2 / s;
    cx = halfW >= 180 ? 0 : Math.max(-180 + halfW, Math.min(180 - halfW, cx));
    cy = halfH >= 90 ? 0 : Math.max(-90 + halfH, Math.min(90 - halfH, cy));
  }

  const homeLL = $derived(isGrid(home) ? gridToLatLon(home) : undefined);
  function centerHome() {
    if (homeLL) {
      cx = homeLL.lon;
      cy = homeLL.lat;
      zoom = onpick ? 25 : 3;
    } else if (near) {
      cx = near.lon;
      cy = near.lat;
      zoom = 6;
    } else {
      zoom = 1;
      cx = cy = 0;
    }
    clampView();
  }

  /** Grid digitado, outro perfil ou outro país: o mapa vai até lá. O escolhido no clique já está à vista. */
  let picked = '';
  $effect(() => {
    void [homeLL?.lat, homeLL?.lon, near?.lat, near?.lon];
    if (onpick) untrack(() => (home !== picked || !home) && centerHome());
  });

  let raf = 0;
  $effect(() => {
    void [skin.id, W, H, s, cx, cy, cells, homeLL];
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(paint);
  });

  function paint() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(W * dpr)) canvas.width = Math.round(W * dpr);
    if (canvas.height !== Math.round(H * dpr)) canvas.height = Math.round(H * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = tint('#0b1d33');
    ctx.fillRect(0, 0, W, H);
    // mundo em graus
    ctx.setTransform(dpr * s, 0, 0, dpr * s, dpr * X(0), dpr * Y(0));
    ctx.fillStyle = tint('#1f3b2c');
    ctx.fill(landPath);
    ctx.lineWidth = 0.7 / s;
    ctx.strokeStyle = tint('#4b6b5588');
    ctx.stroke(borderPath);
    // grids trabalhados
    for (const c of cells.values()) {
      const p = sw(c.grid);
      ctx.fillStyle = c.status === 'C' ? tint('#22c55ecc') : tint('#3b82f6bb');
      ctx.fillRect(p.lon, -(p.lat + 1), 2, 1);
    }
    if (s >= 7) {
      ctx.lineWidth = 0.5 / s;
      ctx.strokeStyle = tint('#ffffff14');
      ctx.stroke(squarePath);
    }
    ctx.lineWidth = 1 / s;
    ctx.strokeStyle = tint('#60a5fa44');
    ctx.stroke(fieldPath);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // nomes: campos (2 letras) de longe, quadrados (4) de perto
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (s * 2 >= 26) {
      ctx.font = `${Math.min(13, s * 0.45)}px ui-monospace, monospace`;
      for (let lon = -180; lon < 180; lon += 2) {
        const x = X(lon + 1);
        if (x < -20 || x > W + 20) continue;
        for (let lat = -90; lat < 90; lat++) {
          const y = Y(lat + 0.5);
          if (y < -10 || y > H + 10) continue;
          const g =
            String.fromCharCode(65 + Math.floor((lon + 180) / 20)) +
            String.fromCharCode(65 + Math.floor((lat + 90) / 10)) +
            String(Math.floor(((lon + 180) % 20) / 2)) +
            String(Math.floor((lat + 90) % 10));
          ctx.fillStyle = cells.has(g) ? tint('#ffffff') : tint('#ffffff55');
          ctx.fillText(g, x, y);
        }
      }
    } else if (s * 20 >= 40) {
      ctx.font = `bold ${Math.min(16, s * 3)}px ui-monospace, monospace`;
      ctx.fillStyle = tint('#93c5fd88');
      for (let lon = -180; lon < 180; lon += 20)
        for (let lat = -90; lat < 90; lat += 10)
          ctx.fillText(String.fromCharCode(65 + (lon + 180) / 20) + String.fromCharCode(65 + (lat + 90) / 10), X(lon + 10), Y(lat + 5));
    }
    if (homeLL) {
      ctx.fillStyle = tint('#f472b6');
      ctx.strokeStyle = tint('#0b1d33');
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(X(homeLL.lon), Y(homeLL.lat), 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  // ------------------------------------------------ mouse
  let drag: { x: number; y: number; cx: number; cy: number } | null = null;
  let tip = $state<{ x: number; y: number; text: string } | null>(null);
  const rel = (e: MouseEvent) => {
    const r = canvas!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function gridAt(x: number, y: number): string | undefined {
    const lon = cx + (x - W / 2) / s;
    const lat = cy - (y - H / 2) / s;
    if (lon < -180 || lon >= 180 || lat < -90 || lat >= 90) return undefined;
    return (
      String.fromCharCode(65 + Math.floor((lon + 180) / 20)) +
      String.fromCharCode(65 + Math.floor((lat + 90) / 10)) +
      String(Math.floor(((lon + 180) % 20) / 2)) +
      String(Math.floor((lat + 90) % 10))
    );
  }
  function latLonAt(x: number, y: number): { lat: number; lon: number } | undefined {
    const lon = cx + (x - W / 2) / s;
    const lat = cy - (y - H / 2) / s;
    return lon < -180 || lon >= 180 || lat < -90 || lat >= 90 ? undefined : { lat, lon };
  }
  /** Soltou o botão sem arrastar: é um clique. */
  function up(e: MouseEvent) {
    const d = drag;
    drag = null;
    if (!onpick || !d) return;
    const p = rel(e);
    if (Math.hypot(p.x - d.x, p.y - d.y) > 4) return;
    const ll = latLonAt(p.x, p.y);
    if (ll) onpick((picked = latLonToGrid(ll.lat, ll.lon, 6)));
  }
  function down(e: MouseEvent) {
    const p = rel(e);
    drag = { x: p.x, y: p.y, cx, cy };
  }
  function move(e: MouseEvent) {
    const p = rel(e);
    if (drag && e.buttons & 1) {
      cx = drag.cx - (p.x - drag.x) / s;
      cy = drag.cy + (p.y - drag.y) / s;
      clampView();
      tip = null;
      return;
    }
    if (onpick) {
      const ll = latLonAt(p.x, p.y);
      tip = ll ? { x: p.x, y: p.y, text: latLonToGrid(ll.lat, ll.lon, 6) } : null;
      return;
    }
    const g = gridAt(p.x, p.y);
    if (!g) return void (tip = null);
    const c = cells.get(g);
    tip = {
      x: p.x,
      y: p.y,
      text: c
        ? t('{0} · {1} · {2} QSO(s): {3}', g, c.status === 'C' ? t('confirmado') : t('trabalhado'), c.qsos, c.calls.join(', ') + (c.qsos > c.calls.length ? '…' : ''))
        : t('{0} · falta', g),
    };
  }
  function wheel(e: WheelEvent) {
    e.preventDefault();
    const p = rel(e);
    const lon = cx + (p.x - W / 2) / s;
    const lat = cy - (p.y - H / 2) / s;
    zoom = Math.max(1, Math.min(maxZoom, zoom * (e.deltaY < 0 ? 1.25 : 0.8)));
    cx = lon - (p.x - W / 2) / s;
    cy = lat + (p.y - H / 2) / s;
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
    centerHome();
  });
  onDestroy(() => {
    ro?.disconnect();
    cancelAnimationFrame(raf);
  });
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
    ondblclick={() => !onpick && centerHome()}
  ></canvas>
  <div class="ctl">
    <button class="ghost" onclick={centerHome}>{t('Minha região')}</button>
    <button
      class="ghost"
      onclick={() => {
        zoom = 1;
        clampView();
      }}>{t('Mundo')}</button
    >
  </div>
  {#if !onpick}<div class="leg">
    <span><i style:background={tint('#3b82f6')}></i>{t('Trabalhado')}</span>
    <span><i style:background={tint('#22c55e')}></i>{t('Confirmado')}</span>
    <span><i style:background={tint('#f472b6')} class="dot"></i>{t('Você')}</span>
  </div>{/if}
  {#if tip}<div class="tip" style:left="{tip.x + 12}px" style:top="{tip.y + 12}px">{tip.text}</div>{/if}
</div>

<style>
  .map {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  canvas {
    display: block;
    cursor: grab;
  }
  .ctl {
    position: absolute;
    top: 8px;
    right: 8px;
    display: flex;
    gap: 6px;
  }
  .ctl button {
    background: var(--m-box, #0b1d33cc);
    font-size: 12px;
    padding: 3px 8px;
  }
  .leg {
    position: absolute;
    left: 8px;
    bottom: 8px;
    display: flex;
    gap: 10px;
    font-size: 11px;
    background: var(--m-box, #0b1d33cc);
    padding: 3px 8px;
    border-radius: 4px;
  }
  .leg i {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 4px;
    vertical-align: -1px;
  }
  .leg i.dot {
    border-radius: 50%;
  }
  .tip {
    position: absolute;
    pointer-events: none;
    background: var(--m-box, #0b1d33ee);
    border: 1px solid var(--line);
    padding: 3px 7px;
    border-radius: 4px;
    font-size: 12px;
    white-space: nowrap;
    z-index: 2;
  }
</style>
