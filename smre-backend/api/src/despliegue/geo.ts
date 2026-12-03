/** Geometría mínima para el seguimiento en vivo (código puro). */
export type Punto = { lat: number; lon: number };

export function km(a: Punto, b: Punto): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** Distancia (km) de un punto a un segmento, en proyección local (sirve a escala de un departamento). */
export function kmASegmento(p: Punto, a: Punto, b: Punto): number {
  const kx = 111.32 * Math.cos((p.lat * Math.PI) / 180);
  const ky = 110.57;
  const ax = (a.lon - p.lon) * kx;
  const ay = (a.lat - p.lat) * ky;
  const bx = (b.lon - p.lon) * kx;
  const by = (b.lat - p.lat) * ky;
  const dx = bx - ax;
  const dy = by - ay;
  const largo2 = dx * dx + dy * dy;
  const t = largo2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / largo2));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Distancia (km) de un punto al recorrido (polilínea). */
export function kmARecorrido(p: Punto, recorrido: Punto[]): number {
  if (!recorrido.length) return Infinity;
  if (recorrido.length === 1) return km(p, recorrido[0]);
  let min = Infinity;
  for (let i = 0; i < recorrido.length - 1; i++) min = Math.min(min, kmASegmento(p, recorrido[i], recorrido[i + 1]));
  return min;
}

/** Mediana por coordenada: el "centro" del grupo, robusto ante un notario alejado. */
export function mediana(puntos: Punto[]): Punto {
  const med = (v: number[]) => {
    const o = [...v].sort((x, y) => x - y);
    const m = Math.floor(o.length / 2);
    return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
  };
  return { lat: med(puntos.map((p) => p.lat)), lon: med(puntos.map((p) => p.lon)) };
}
