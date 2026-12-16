/** Posição do Sol e caminho do círculo máximo, para o mapa e a linha cinza. */

const RAD = Math.PI / 180;

/** Ponto onde o Sol está a pino agora (lat, lon em graus; leste positivo). */
export function subsolar(date: Date): { lat: number; lon: number } {
  // algoritmo do Almanaque Náutico simplificado (erro < 0,1°)
  const d = date.getTime() / 86_400_000 - 10957.5; // dias desde J2000
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  const decl = Math.asin(Math.sin(e) * Math.sin(L)) / RAD;
  const gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  let lon = ra - gmst * 15;
  lon = ((((lon + 180) % 360) + 360) % 360) - 180;
  return { lat: decl, lon };
}

/** Altura do Sol (graus) num ponto, dado o ponto subsolar. */
export function sunAltitude(lat: number, lon: number, sun: { lat: number; lon: number }): number {
  const s =
    Math.sin(lat * RAD) * Math.sin(sun.lat * RAD) + Math.cos(lat * RAD) * Math.cos(sun.lat * RAD) * Math.cos((lon - sun.lon) * RAD);
  return Math.asin(Math.max(-1, Math.min(1, s))) / RAD;
}

/**
 * Pontos do círculo máximo entre a e b (para desenhar o caminho curto). Anda de `a` na direção de `b`
 * com vetores perpendiculares: não perde precisão perto do antípoda, onde dividir por sen(d) daria lixo.
 * No antípoda exato qualquer direção serve: vai pelo norte.
 */
export function greatCircle(a: { lat: number; lon: number }, b: { lat: number; lon: number }, n = 96): { lat: number; lon: number }[] {
  type V = [number, number, number];
  const vec = (p: { lat: number; lon: number }): V => [Math.cos(p.lat * RAD) * Math.cos(p.lon * RAD), Math.cos(p.lat * RAD) * Math.sin(p.lon * RAD), Math.sin(p.lat * RAD)];
  const dot = (p: V, q: V) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const u = vec(a);
  const v = vec(b);
  const cos = dot(u, v);
  // parte de b perpendicular a a
  let w: V = [v[0] - cos * u[0], v[1] - cos * u[1], v[2] - cos * u[2]];
  let sin = Math.hypot(...w);
  const dist = Math.atan2(sin, cos);
  if (dist < 1e-9) return [a, b];
  if (sin < 1e-9) {
    // norte visto de a (no polo, qualquer lado)
    w = [-Math.sin(a.lat * RAD) * Math.cos(a.lon * RAD), -Math.sin(a.lat * RAD) * Math.sin(a.lon * RAD), Math.cos(a.lat * RAD)];
    sin = Math.hypot(...w);
  }
  const out: { lat: number; lon: number }[] = [];
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * dist;
    const [x, y, z] = [0, 1, 2].map((k) => Math.cos(t) * u[k] + (Math.sin(t) / sin) * w[k]);
    out.push({ lat: Math.atan2(z, Math.hypot(x, y)) / RAD, lon: Math.atan2(y, x) / RAD });
  }
  return out;
}

/**
 * Nascer e pôr do Sol (UTC, minutos desde 0h do dia) num ponto, no dia de `date`.
 * null quando o Sol não nasce ou não se põe (regiões polares).
 */
export function sunTimes(lat: number, lon: number, date: Date): { rise: number; set: number } | null {
  const noon = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate(), 12);
  const d = noon / 86_400_000 - 10957.5;
  const g = (357.529 + 0.98560028 * d) * RAD;
  const q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD;
  const e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)) / RAD;
  const decl = Math.asin(Math.sin(e) * Math.sin(L));
  // equação do tempo em minutos
  let eot = (q - ra) % 360;
  if (eot > 180) eot -= 360;
  if (eot < -180) eot += 360;
  eot *= 4;
  const φ = lat * RAD;
  const cosH = (Math.sin(-0.833 * RAD) - Math.sin(φ) * Math.sin(decl)) / (Math.cos(φ) * Math.cos(decl));
  if (cosH > 1 || cosH < -1) return null;
  const h = (Math.acos(cosH) / RAD) * 4; // minutos
  const solarNoon = 720 - lon * 4 - eot;
  const wrap = (m: number) => ((Math.round(m) % 1440) + 1440) % 1440;
  return { rise: wrap(solarNoon - h), set: wrap(solarNoon + h) };
}

/** Minutos desde 0h UTC → "HH:MM". */
export function fmtMinutes(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
