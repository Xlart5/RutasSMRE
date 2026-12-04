/**
 * Ajuste del recorrido GPS a la ruta planificada.
 *
 * El GPS del celular salta varios metros de un punto a otro: dibujado tal
 * cual, el recorrido zigzaguea aunque el vehículo haya ido por la calle
 * correcta. Si un punto cae a menos de `toleranciaM` de la ruta, se reemplaza
 * por su proyección sobre la ruta, y entre dos puntos ajustados se sigue el
 * trazado de la ruta. Cuando el vehículo se aleja más que eso durante varios
 * puntos seguidos, ese tramo se devuelve aparte como "fuera de ruta" con los
 * puntos reales. Un punto suelto lejos de la ruta se toma como error del GPS.
 */

export type LatLon = [number, number];

export type TramoRecorrido =
  | { tipo: 'ruta'; puntos: LatLon[] }
  | { tipo: 'fuera'; puntos: LatLon[]; maxDistanciaM: number };

export type Opciones = {
  /** Distancia máxima a la ruta para considerar que va por ella. */
  toleranciaM?: number;
  /** Puntos seguidos fuera de la tolerancia para marcar "fuera de ruta". */
  minPuntosFuera?: number;
};

type Proyeccion = { seg: number; t: number; d: number; lat: number; lon: number };

const R = 6_371_000;

export function ajustarARuta(puntos: LatLon[], ruta: LatLon[], op: Opciones = {}): TramoRecorrido[] {
  const tol = op.toleranciaM ?? 50;
  const minFuera = op.minPuntosFuera ?? 3;
  if (puntos.length === 0) return [];
  if (ruta.length < 2) return [{ tipo: 'ruta', puntos: puntos.slice() }];

  // Plano local en metros (suficiente a escala de ciudad / departamento).
  const lat0 = (ruta[0][0] * Math.PI) / 180;
  const kx = (Math.PI / 180) * R * Math.cos(lat0);
  const ky = (Math.PI / 180) * R;
  const xy = (p: LatLon) => [p[1] * kx, p[0] * ky] as const;
  const rx = ruta.map((p) => p[1] * kx);
  const ry = ruta.map((p) => p[0] * ky);
  // Distancia acumulada a lo largo de la ruta, para comparar avances.
  const acum = [0];
  for (let i = 1; i < ruta.length; i++) acum.push(acum[i - 1] + Math.hypot(rx[i] - rx[i - 1], ry[i] - ry[i - 1]));
  const nSeg = ruta.length - 1;

  const proyectar = (p: LatLon, desde: number, hasta: number): Proyeccion => {
    const [px, py] = xy(p);
    let mejor: Proyeccion = { seg: 0, t: 0, d: Infinity, lat: 0, lon: 0 };
    for (let i = Math.max(0, desde); i < Math.min(nSeg, hasta); i++) {
      const ax = rx[i], ay = ry[i];
      const dx = rx[i + 1] - ax, dy = ry[i + 1] - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      const qx = ax + t * dx, qy = ay + t * dy;
      const d = Math.hypot(px - qx, py - qy);
      if (d < mejor.d) mejor = { seg: i, t, d, lat: qy / ky, lon: qx / kx };
    }
    return mejor;
  };
  const avance = (q: Proyeccion) => acum[q.seg] + q.t * (acum[q.seg + 1] - acum[q.seg]);

  // 1) Clasificar cada punto: sobre la ruta (con su proyección) o fuera.
  type Clase = { p: LatLon; q: Proyeccion; en: boolean };
  const clases: Clase[] = [];
  let ultimoSeg = 0;
  for (const p of puntos) {
    // Primero cerca de donde iba (la ruta puede pasar dos veces por la misma calle).
    let q = proyectar(p, ultimoSeg - 30, ultimoSeg + 400);
    if (q.d > tol) {
      const todo = proyectar(p, 0, nSeg);
      if (todo.d <= tol || todo.d < q.d) q = todo;
    }
    const en = q.d <= tol;
    if (en) ultimoSeg = q.seg;
    clases.push({ p, q, en });
  }

  // 2) Armar los tramos. Un grupo corto de puntos fuera es ruido del GPS.
  const tramos: TramoRecorrido[] = [];
  let actual: LatLon[] = [];
  let previo: Proyeccion | null = null;

  const cerrarRuta = () => {
    if (actual.length >= 2) tramos.push({ tipo: 'ruta', puntos: actual });
    actual = [];
  };

  let i = 0;
  while (i < clases.length) {
    const c = clases[i];
    if (c.en) {
      if (previo) {
        const a = avance(previo);
        const b = avance(c.q);
        const recto = Math.hypot(
          (c.q.lon - previo.lon) * kx,
          (c.q.lat - previo.lat) * ky,
        );
        // Avanza por la ruta: se siguen sus vértices entre las dos proyecciones.
        if (b >= a && b - a <= Math.max(3 * recto, recto + 300)) {
          for (let k = previo.seg + 1; k <= c.q.seg; k++) actual.push(ruta[k]);
        }
      }
      actual.push([c.q.lat, c.q.lon]);
      previo = c.q;
      i++;
      continue;
    }
    // Racha de puntos fuera de la tolerancia.
    let j = i;
    while (j < clases.length && !clases[j].en) j++;
    const racha = clases.slice(i, j);
    const alFinal = j === clases.length;
    if (racha.length >= minFuera) {
      const inicio: LatLon | null = previo ? [previo.lat, previo.lon] : null;
      cerrarRuta();
      const fin = !alFinal ? clases[j].q : null;
      tramos.push({
        tipo: 'fuera',
        puntos: [
          ...(inicio ? [inicio] : []),
          ...racha.map((x) => x.p),
          ...(fin ? [[fin.lat, fin.lon] as LatLon] : []),
        ],
        maxDistanciaM: Math.round(Math.max(...racha.map((x) => x.q.d))),
      });
      // El tramo sobre la ruta se retoma donde vuelve a ella.
      previo = null;
    }
    i = j;
  }
  cerrarRuta();
  return tramos;
}
