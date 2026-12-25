<script lang="ts">
  import { tint, skin } from '../lib/skin.svelte';
  import { LOCALE, t } from '../lib/i18n';
  import { onDestroy, onMount } from 'svelte';
  import { feature } from 'topojson-client';
  import type { GeometryCollection, Topology } from 'topojson-specification';
  import land50 from 'world-atlas/land-50m.json';
  import { app } from '../lib/app.svelte';
  import { dx } from '../lib/dxpath.svelte';
  import { rotor } from '../lib/rotor.svelte';
  import { subsolar, sunAltitude } from '../lib/sun';

  /** Mapa azimutal equidistante centrado na estação: o rumo é uma reta a partir do centro. */

  const RAD = Math.PI / 180;
  const HALF_KM = 20015; // meia volta da Terra

  const topo = land50 as unknown as Topology<{ land: GeometryCollection }>;
  const rings: number[][][] = (() => {
    const fc = feature(topo, topo.objects.land) as unknown as GeoJSON.FeatureCollection;
    const out: number[][][] = [];
    for (const f of fc.features) {
      const g = f.geometry;
      if (g.type === 'Polygon') out.push(...(g.coordinates as number[][][]));
      else if (g.type === 'MultiPolygon') for (const p of g.coordinates as number[][][][]) out.push(...p);
    }
    return out;
  })();

  type LL = { lat: number; lon: number };

  let box = $state<HTMLDivElement>();
  let canvas = $state<HTMLCanvasElement>();
  let size = $state({ w: 300, h: 300 });
  let now = $state(Date.now());
  const tick = setInterval(() => (now = Date.now()), 60_000);
  onDestroy(() => clearInterval(tick));

  const center = $derived<LL>(dx.myPos ?? { lat: 0, lon: 0 });

  /** (lat, lon) → (x, y) com raio 1 = antípoda. */
  function project(c: LL, p: LL): [number, number] {
    const φ1 = c.lat * RAD,
      φ2 = p.lat * RAD,
      Δλ = (p.lon - c.lon) * RAD;
    const cosd = Math.sin(φ1) * Math.sin(φ2) + Math.cos(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    const d = Math.acos(Math.max(-1, Math.min(1, cosd)));
    const az = Math.atan2(Math.sin(Δλ) * Math.cos(φ2), Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ));
    const r = d / Math.PI;
    return [r * Math.sin(az), -r * Math.cos(az)];
  }

  /** (x, y) → (lat, lon), para a sombra da noite e o clique. */
  function unproject(c: LL, x: number, y: number): LL | undefined {
    const r = Math.hypot(x, y);
    if (r > 1) return undefined;
    const d = r * Math.PI;
    const az = Math.atan2(x, -y);
    const φ1 = c.lat * RAD,
      λ1 = c.lon * RAD;
    const φ2 = Math.asin(Math.sin(φ1) * Math.cos(d) + Math.cos(φ1) * Math.sin(d) * Math.cos(az));
    const λ2 = λ1 + Math.atan2(Math.sin(az) * Math.sin(d) * Math.cos(φ1), Math.cos(d) - Math.sin(φ1) * Math.sin(φ2));
    return { lat: φ2 / RAD, lon: ((((λ2 / RAD + 180) % 360) + 360) % 360) - 180 };
  }

  /** Terra projetada: o que dá para pintar e o que só contorna (anéis que cruzam a antípoda). */
  const landPaths = $derived.by(() => {
    const c = center;
    const fill = new Path2D();
    const line = new Path2D();
    for (const r of rings) {
      const pts = r.map(([lon, lat]) => project(c, { lat, lon }));
      let broken = false;
      for (let i = 1; i < pts.length; i++) {
        if (Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) > 0.25) {
          broken = true;
          break;
        }
      }
      const p = broken ? line : fill;
      pts.forEach(([x, y], i) => {
        const jump = i > 0 && Math.hypot(x - pts[i - 1][0], y - pts[i - 1][1]) > 0.25;
        if (i === 0 || jump) p.moveTo(x, y);
        else p.lineTo(x, y);
      });
      if (!broken) p.closePath();
    }
    return { fill, line };
  });

  function draw() {
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const { w, h } = size;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const ctx = canvas.getContext('2d')!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const R = Math.min(w, h) / 2 - 14;
    const cx = w / 2;
    const cy = h / 2;
    const c = center;

    // oceano
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.fillStyle = tint('#5fb8d9');
    ctx.fill();
    ctx.clip();

    // terra
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(R, R);
    ctx.fillStyle = tint('#e9e4d4');
    ctx.fill(landPaths.fill, 'evenodd');
    ctx.lineWidth = 1 / R;
    ctx.strokeStyle = tint('#7a8a6a');
    ctx.stroke(landPaths.fill);
    ctx.stroke(landPaths.line);
    ctx.restore();

    // noite (amostra a cada 5 px)
    const sun = subsolar(new Date(now));
    const step = 5;
    for (let py = cy - R; py < cy + R; py += step) {
      for (let px = cx - R; px < cx + R; px += step) {
        const p = unproject(c, (px - cx) / R, (py - cy) / R);
        if (!p) continue;
        const alt = sunAltitude(p.lat, p.lon, sun);
        if (alt >= 0) continue;
        ctx.fillStyle = `rgba(4, 18, 48, ${Math.min(0.55, (-alt / 12) * 0.55)})`;
        ctx.fillRect(px, py, step, step);
      }
    }

    // anéis de distância (5.000 km) e raios de 30°
    ctx.strokeStyle = tint('#ffffff55');
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 4]);
    for (let km = 5000; km < HALF_KM; km += 5000) {
      ctx.beginPath();
      ctx.arc(cx, cy, (km / HALF_KM) * R, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (let a = 0; a < 360; a += 30) {
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.sin(a * RAD) * R, cy - Math.cos(a * RAD) * R);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.restore();

    // borda e graus
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, Math.PI * 2);
    ctx.strokeStyle = tint('#94a3b8');
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = tint('#cbd5e1');
    ctx.font = '10px Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let a = 0; a < 360; a += 30) {
      const lbl = a === 0 ? 'N' : a === 90 ? 'E' : a === 180 ? 'S' : a === 270 ? 'W' : String(a);
      ctx.fillText(lbl, cx + Math.sin(a * RAD) * (R + 8), cy - Math.cos(a * RAD) * (R + 8));
    }

    // rotor
    if (rotor.cfg.enabled && rotor.live.connected) {
      const a = rotor.live.az * RAD;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.sin(a) * R, cy - Math.cos(a) * R);
      ctx.strokeStyle = tint('#f97316');
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // caminho até o DX: curto cheio, longo tracejado
    if (dx.dxPos && dx.path) {
      const [x, y] = project(c, dx.dxPos);
      const a = dx.path.az * RAD;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + x * R, cy + y * R);
      ctx.strokeStyle = tint('#dc2626');
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx - Math.sin(a) * R, cy + Math.cos(a) * R);
      ctx.strokeStyle = tint('#dc262699');
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(cx + x * R, cy + y * R, 5, 0, Math.PI * 2);
      ctx.fillStyle = tint('#dc2626');
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }

    // estação
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = tint('#facc15');
    ctx.fill();
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  $effect(() => {
    // redesenha quando qualquer coisa que aparece muda
    void [skin.id, size.w, size.h, now, landPaths, dx.dxPos, dx.path, rotor.live.az, rotor.live.connected, rotor.cfg.enabled];
    draw();
  });

  let ro: ResizeObserver | undefined;
  onMount(() => {
    ro = new ResizeObserver(([e]) => {
      size = { w: Math.max(120, e.contentRect.width), h: Math.max(120, e.contentRect.height) };
    });
    if (box) ro.observe(box);
  });
  onDestroy(() => ro?.disconnect());

  /** Clique no mapa vira o rotor para lá. */
  function onClick(e: MouseEvent) {
    if (!rotor.cfg.enabled || !canvas) return;
    const r = canvas.getBoundingClientRect();
    const R = Math.min(size.w, size.h) / 2 - 14;
    const x = e.clientX - r.left - size.w / 2;
    const y = e.clientY - r.top - size.h / 2;
    if (Math.hypot(x, y) > R) return;
    void rotor.goto((Math.atan2(x, -y) / RAD + 360) % 360);
  }
</script>

<div class="az">
  <div class="cv" bind:this={box}>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
    <canvas bind:this={canvas} style:width="{size.w}px" style:height="{size.h}px" onclick={onClick} class:aim={rotor.cfg.enabled} title={rotor.cfg.enabled ? t('Clique para virar a antena') : ''}></canvas>
    {#if !dx.myPos}<div class="warn">{t('Coloque o grid da estação em Configurações para centralizar o mapa.')}</div>{/if}
  </div>
  <div class="bar mono">
    <span class="g" title={t('Grid da estação')}>{app.station.grid || '—'}</span>
    <span>SP <b>{dx.path ? dx.path.az.toFixed(1).replace('.', LOCALE === 'en-US' ? '.' : ',') : '—'}</b></span>
    <span>LP <b>{dx.path ? ((dx.path.az + 180) % 360).toFixed(1).replace('.', LOCALE === 'en-US' ? '.' : ',') : '—'}</b></span>
    <span><b>{dx.path ? Math.round(dx.path.km).toLocaleString(LOCALE) : '0'}</b> km</span>
  </div>
</div>

<style>
  .az {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--s-in, #0b1626);
    border: 1px solid var(--line);
    border-radius: 4px;
  }
  .cv {
    flex: 1;
    min-height: 0;
    position: relative;
    overflow: hidden;
  }
  canvas {
    position: absolute;
    inset: 0;
    display: block;
  }
  canvas.aim {
    cursor: crosshair;
  }
  .warn {
    position: absolute;
    left: 8px;
    right: 8px;
    bottom: 8px;
    font-size: 12px;
    background: #000a;
    padding: 4px 8px;
    border-radius: 4px;
  }
  .bar {
    display: flex;
    gap: 14px;
    padding: 3px 8px;
    font-size: 12px;
    border-top: 1px solid var(--line);
    color: var(--muted);
  }
  .bar b {
    color: var(--text);
  }
  .g {
    background: #22c55e33;
    color: var(--t-ok, #86efac);
    padding: 0 6px;
    border-radius: 2px;
  }
</style>
