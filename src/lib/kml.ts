/**
 * Exporta o log para o Google Earth (KML): um marcador por estação, verde se confirmada
 * (LoTW ou QSL de papel), azul se só trabalhada, e a linha até ela de cada lugar de onde você a trabalhou.
 */
import { gridToLatLon, isGrid } from './geo';
import type { Qso } from './types';

export interface LatLon {
  lat: number;
  lon: number;
}

export interface KmlOptions {
  /** Indicativo da estação (nome do documento). */
  call: string;
  /** Sua posição de hoje: vale para os QSOs sem o grid da sua estação. */
  home?: LatLon;
  /** O grid dessa posição. */
  homeGrid?: string;
  /** Posição pelo país quando o QSO não tem grid. */
  countryPos: (call: string) => (LatLon & { name?: string }) | undefined;
  confirmed: (q: Qso) => boolean;
  /** Nomes das pastas e da legenda (traduzidos por quem chama). */
  labels?: { confirmed: string; worked: string; lines: string; qsos: string; bands: string; modes: string; first: string; last: string };
}

const DEF_LABELS = { confirmed: 'Confirmados', worked: 'Não confirmados', lines: 'Linhas', qsos: 'QSOs', bands: 'Bandas', modes: 'Modos', first: 'Primeiro', last: 'Último' };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const coord = (p: LatLon) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)},0`;

interface Station {
  call: string;
  pos: LatLon;
  exact: boolean;
  country: string;
  name: string;
  qsos: number;
  bands: Set<string>;
  modes: Set<string>;
  first: string;
  last: string;
  confirmed: boolean;
  /** Grids de onde você a trabalhou ('' = QSO sem o seu grid). */
  from: Set<string>;
}

/** Junta os QSOs por indicativo; posição pelo grid mais recente, senão pelo país. */
export function kmlStations(log: Qso[], o: KmlOptions): Station[] {
  // todos os QSOs entram na conta; a posição se resolve no fim (0.34.2: os sem grid antes do primeiro grid se perdiam)
  const by = new Map<string, Omit<Station, 'pos'> & { pos?: Station['pos'] }>();
  const sorted = [...log].sort((a, b) => a.start.localeCompare(b.start));
  for (const q of sorted) {
    const call = (q.call ?? '').trim().toUpperCase();
    if (!call) continue;
    const g = isGrid(q.grid) ? gridToLatLon(q.grid!) : undefined;
    let st = by.get(call);
    if (!st) {
      st = { call, exact: false, country: q.country ?? '', name: q.name ?? '', qsos: 0, bands: new Set(), modes: new Set(), first: q.start, last: q.start, confirmed: false, from: new Set() };
      by.set(call, st);
    }
    if (g) {
      st.pos = g;
      st.exact = true;
    }
    if (!st.country && q.country) st.country = q.country;
    if (q.name) st.name = q.name;
    st.qsos++;
    if (q.band) st.bands.add(q.band);
    if (q.mode) st.modes.add(q.mode);
    st.last = q.start;
    st.from.add(isGrid(q.myGrid) ? q.myGrid!.trim().toUpperCase() : '');
    if (o.confirmed(q)) st.confirmed = true;
  }
  const out: Station[] = [];
  for (const st of by.values()) {
    const c = o.countryPos(st.call);
    if (c?.name) st.country = c.name;
    const pos = st.pos ?? (c ? { lat: c.lat, lon: c.lon } : undefined);
    // sem grid e sem país: não há onde pôr no mapa
    if (pos) out.push({ ...st, pos });
  }
  return out;
}

export function writeKml(log: Qso[], o: KmlOptions): string {
  const L = o.labels ?? DEF_LABELS;
  const list = kmlStations(log, o);
  const day = (iso: string) => iso.slice(0, 10);
  const mark = (s: Station) =>
    `<Placemark><name>${esc(s.call)}</name><styleUrl>#${s.confirmed ? 'conf' : 'work'}</styleUrl>` +
    `<description>${esc(
      [s.name, s.country, `${L.qsos}: ${s.qsos}`, `${L.bands}: ${[...s.bands].join(' ')}`, `${L.modes}: ${[...s.modes].join(' ')}`, `${L.first}: ${day(s.first)}`, `${L.last}: ${day(s.last)}`]
        .filter(Boolean)
        .join('\n'),
    )}</description><Point><coordinates>${coord(s.pos)}</coordinates></Point></Placemark>`;
  const folder = (name: string, items: string[]) => `<Folder><name>${esc(name)}</name>${items.join('')}</Folder>`;
  const conf = list.filter((s) => s.confirmed);
  const work = list.filter((s) => !s.confirmed);
  // a linha sai de onde o QSO foi feito, e não do perfil em uso ao exportar (0.48.0)
  const homeGrid = (o.homeGrid ?? '').trim().toUpperCase();
  const origin = (g: string): LatLon | undefined =>
    // GI75 e GI75SU são a mesma estação: um grid só está mais curto
    !g || (o.home && homeGrid && (homeGrid.startsWith(g) || g.startsWith(homeGrid))) ? o.home : gridToLatLon(g);
  const others = new Map<string, LatLon>();
  const lines = list.flatMap((s) => {
    const from = new Map<string, LatLon>();
    for (const g of s.from) {
      const p = origin(g);
      if (!p) continue;
      from.set(coord(p), p);
      if (p !== o.home) others.set(g, p);
    }
    return [...from.values()].map(
        (p) =>
          `<Placemark><name>${esc(s.call)}</name><styleUrl>#${s.confirmed ? 'lconf' : 'lwork'}</styleUrl><LineString><tessellate>1</tessellate><coordinates>${coord(p)} ${coord(s.pos)}</coordinates></LineString></Placemark>`,
    );
  });
  const icon = (id: string, color: string) =>
    `<Style id="${id}"><IconStyle><color>${color}</color><scale>0.8</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle><LabelStyle><scale>0.7</scale></LabelStyle></Style>`;
  const line = (id: string, color: string) => `<Style id="${id}"><LineStyle><color>${color}</color><width>1.5</width></LineStyle></Style>`;
  const place = (name: string, p: LatLon) => `<Placemark><name>${esc(name)}</name><styleUrl>#home</styleUrl><Point><coordinates>${coord(p)}</coordinates></Point></Placemark>`;
  const home = (o.home ? place(o.call, o.home) : '') + [...others].map(([g, p]) => place(`${o.call} ${g}`.trim(), p)).join('');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(o.call || 'Papa Yankee Logger')}</name>` +
    // KML usa aabbggrr
    icon('conf', 'ff5ec522') +
    icon('work', 'fff6823b') +
    icon('home', 'ffb672f4') +
    line('lconf', '995ec522') +
    line('lwork', '66f6823b') +
    home +
    folder(`${L.confirmed} (${conf.length})`, conf.map(mark)) +
    folder(`${L.worked} (${work.length})`, work.map(mark)) +
    (lines.length ? folder(L.lines, lines) : '') +
    `</Document></kml>\n`
  );
}
