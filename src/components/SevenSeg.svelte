<script lang="ts">
  /** Mostrador de 7 segmentos (frequência, azimute). Ponto e vírgula grudam no dígito anterior. */
  let { text, digits = 0, height = 30, color = '#ffa726' }: { text: string; digits?: number; height?: number; color?: string } =
    $props();

  const W = 16;
  const H = 28;
  const T = 3.2;
  const G = 0.9;
  const ADV = W + 5;

  function hseg(yc: number) {
    const x0 = T / 2 + G;
    const x1 = W - T / 2 - G;
    const h = T / 2;
    return `${x0},${yc} ${x0 + h},${yc - h} ${x1 - h},${yc - h} ${x1},${yc} ${x1 - h},${yc + h} ${x0 + h},${yc + h}`;
  }
  function vseg(xc: number, y0: number, y1: number) {
    const h = T / 2;
    return `${xc},${y0} ${xc + h},${y0 + h} ${xc + h},${y1 - h} ${xc},${y1} ${xc - h},${y1 - h} ${xc - h},${y0 + h}`;
  }
  const L = T / 2;
  const R = W - T / 2;
  const SEG: Record<string, string> = {
    a: hseg(T / 2),
    g: hseg(H / 2),
    d: hseg(H - T / 2),
    f: vseg(L, T / 2 + G, H / 2 - G),
    b: vseg(R, T / 2 + G, H / 2 - G),
    e: vseg(L, H / 2 + G, H - T / 2 - G),
    c: vseg(R, H / 2 + G, H - T / 2 - G),
  };
  const ALL = 'abcdefg';
  const MAP: Record<string, string> = {
    '0': 'abcdef', '1': 'bc', '2': 'abdeg', '3': 'abcdg', '4': 'bcfg', '5': 'acdfg', '6': 'acdefg', '7': 'abc', '8': ALL, '9': 'abcdfg',
    '-': 'g', ' ': '', '_': 'd', A: 'abcefg', B: 'cdefg', C: 'adef', D: 'bcdeg', E: 'adefg', F: 'aefg', G: 'acdef', H: 'bcefg',
    I: 'ef', J: 'bcde', L: 'def', N: 'ceg', O: 'abcdef', P: 'abefg', R: 'eg', S: 'acdfg', T: 'defg', U: 'bcdef', Y: 'bcdfg',
  };

  /** Cada célula: segmentos acesos e se tem ponto depois. */
  const cells = $derived.by(() => {
    const out: { on: string; dot: boolean }[] = [];
    for (const ch of text.toUpperCase()) {
      if ((ch === '.' || ch === ',') && out.length) out[out.length - 1].dot = true;
      else out.push({ on: MAP[ch] ?? '', dot: false });
    }
    while (out.length < digits) out.unshift({ on: '', dot: false });
    return out;
  });
  const width = $derived(cells.length * ADV);
</script>

<svg class="seg7" viewBox="-2 -1 {width + 2} {H + 2}" height={height} width={(height * (width + 2)) / (H + 2)} role="img" aria-label={text} style:--glow={color}>
  <g transform="skewX(-7) translate(3 0)">
    {#each cells as c, i (i)}
      <g transform="translate({i * ADV} 0)">
        {#each ALL as s (s)}
          <polygon points={SEG[s]} fill={c.on.includes(s) ? color : 'currentColor'} class:off={!c.on.includes(s)} />
        {/each}
        <rect x={W + 0.8} y={H - T} width={T} height={T} rx="0.6" fill={c.dot ? color : 'currentColor'} class:off={!c.dot} />
      </g>
    {/each}
  </g>
</svg>

<style>
  .seg7 {
    color: #ffffff;
    display: block;
    flex: none;
  }
  .off {
    opacity: 0.07;
  }
  polygon:not(.off),
  rect:not(.off) {
    filter: drop-shadow(0 0 2px var(--glow));
  }
</style>
