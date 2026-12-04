/**
 * Ajuste del recorrido GPS a la ruta planificada.
 *
 * El GPS del celular salta varios metros de un punto a otro: dibujado tal
 * cual, el recorrido zigzaguea aunque el vehículo haya ido por la calle
 * correcta. Mientras el vehículo está a menos de `toleranciaM` de la ruta, el
 * recorrido se dibuja exactamente encima de la ruta, desde donde estaba hasta
 * donde llegó, siguiendo sus calles. Nunca se une con una recta: si el avance
 * no es creíble (un salto hacia atrás o demasiado lejos), el tramo se corta en
 * vez de inventar por dónde pasó. Cuando se aleja más que eso durante varios
 * puntos seguidos, ese tramo se devuelve aparte, con los puntos reales, como
 * "fuera de ruta". Uno o dos puntos sueltos lejos de la ruta son error del GPS.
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

const R = 6_371_000;
/** Retroceso aparente que se tolera como ruido (no se dibuja hacia atrás). */
const RETROCESO_M = 40;

export function ajustarARuta(puntos: LatLon[], ruta: LatLon[], op: Opciones = {}): TramoRecorrido[] {
  const tol = op.toleranciaM ?? 50;
  const minFuera = op.minPuntosFuera ?? 3;
  if (puntos.length === 0) return [];
  if (ruta.length < 2) return [{ tipo: 'ruta', puntos: puntos.slice() }];

  // Plano local en metros (suficiente a escala de ciudad / departamento).
  const lat0 = (ruta[0][0] * Math.PI) / 180;
  const kx = (Math.PI / 180) * R * Math.cos(lat0);
  const ky = (Math.PI / 180) * R;
  const rx = ruta.map((p) => p[1] * kx);
  const ry = ruta.map((p) => p[0] * ky);
  // Distancia acumulada a lo largo de la ruta: la "posición" sobre ella.
  const acum = [0];
  for (let i = 1; i < ruta.length; i++) acum.push(acum[i - 1] + Math.hypot(rx[i] - rx[i - 1], ry[i] - ry[i - 1]));
  const nSeg = ruta.length - 1;

  /** Primer segmento cuyo final está en `prog` o después. */
  const segEn = (prog: number) => {
    let lo = 0, hi = nSeg - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (acum[mid + 1] < prog) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const puntoEn = (prog: number): LatLon => {
    const s = segEn(prog);
    const l = acum[s + 1] - acum[s];
    const t = l === 0 ? 0 : Math.max(0, Math.min(1, (prog - acum[s]) / l));
    return [(ry[s] + t * (ry[s + 1] - ry[s])) / ky, (rx[s] + t * (rx[s + 1] - rx[s])) / kx];
  };

  type Cand = { prog: number; d: number };
  /**
   * Posición sobre la ruta del punto. La ruta puede pasar dos veces por la
   * misma calle (ida y vuelta): entre las opciones dentro de la tolerancia se
   * elige la primera que no queda detrás de donde ya iba el vehículo.
   */
  const ubicar = (p: LatLon, desde: number | null): Cand => {
    if (desde != null) {
      // Primero cerca de donde iba: si ahí está, es la opción más temprana.
      const ini = segEn(Math.max(0, desde - RETROCESO_M));
      const c = buscar(p, desde, ini, Math.min(nSeg, ini + 400));
      if (c.d <= tol && c.prog >= desde - RETROCESO_M) return c;
    }
    return buscar(p, desde, 0, nSeg);
  };
  const buscar = (p: LatLon, desde: number | null, i0: number, i1: number): Cand => {
    const px = p[1] * kx, py = p[0] * ky;
    let cercano: Cand = { prog: 0, d: Infinity };
    let adelante: Cand | null = null;
    let atras: Cand | null = null;
    const minimo = desde == null ? -Infinity : desde - RETROCESO_M;
    for (let i = i0; i < i1; i++) {
      const ax = rx[i], ay = ry[i];
      const dx = rx[i + 1] - ax, dy = ry[i + 1] - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      const prog = acum[i] + t * (acum[i + 1] - acum[i]);
      if (d < cercano.d) cercano = { prog, d };
      if (d > tol) continue;
      if (prog >= minimo) {
        // La más temprana hacia adelante; en el mismo tramo de calle, la más cercana.
        if (!adelante || prog < adelante.prog - tol || (Math.abs(prog - adelante.prog) <= tol && d < adelante.d)) adelante = { prog, d };
      } else if (!atras || prog > atras.prog) {
        atras = { prog, d };
      }
    }
    return adelante ?? atras ?? cercano;
  };

  // 1) Ubicar cada punto sobre la ruta.
  type Clase = { p: LatLon; c: Cand; en: boolean };
  const clases: Clase[] = [];
  let posicion: number | null = null;
  for (const p of puntos) {
    const c = ubicar(p, posicion);
    const en = c.d <= tol;
    if (en) posicion = posicion == null ? c.prog : Math.max(posicion, c.prog);
    clases.push({ p, c, en });
  }

  // 2) Armar los tramos.
  const tramos: TramoRecorrido[] = [];
  let actual: LatLon[] = [];
  let hasta: number | null = null; // hasta dónde llega el tramo actual sobre la ruta
  let ultimoReal: LatLon | null = null; // punto real que dio esa posición

  const cerrarRuta = () => {
    if (actual.length >= 2) tramos.push({ tipo: 'ruta', puntos: actual });
    actual = [];
    hasta = null;
  };

  let i = 0;
  while (i < clases.length) {
    const c = clases[i];
    if (c.en) {
      const b = c.c.prog;
      if (hasta == null) {
        actual = [puntoEn(b)];
        hasta = b;
        ultimoReal = c.p;
      } else if (b > hasta) {
        // Avance creíble: lo recorrido por la ruta no puede ser mucho más que
        // la distancia real entre los dos puntos del GPS.
        const recto = Math.hypot((c.p[1] - ultimoReal![1]) * kx, (c.p[0] - ultimoReal![0]) * ky);
        if (b - hasta <= Math.max(2 * recto, recto + 2 * tol + 100)) {
          for (let k = segEn(hasta) + 1; k <= nSeg && acum[k] < b; k++) if (acum[k] > hasta) actual.push(ruta[k]);
          actual.push(puntoEn(b));
        } else {
          // No se sabe por dónde fue: se corta en vez de inventarlo.
          cerrarRuta();
          actual = [puntoEn(b)];
        }
        hasta = b;
        ultimoReal = c.p;
      }
      // b <= hasta: ruido hacia atrás o detenido, no se dibuja nada.
      i++;
      continue;
    }
    // Racha de puntos fuera de la tolerancia.
    let j = i;
    while (j < clases.length && !clases[j].en) j++;
    const racha = clases.slice(i, j);
    if (racha.length >= minFuera) {
      const inicio = hasta != null ? puntoEn(hasta) : null;
      cerrarRuta();
      const fin = j < clases.length ? puntoEn(clases[j].c.prog) : null;
      tramos.push({
        tipo: 'fuera',
        puntos: [...(inicio ? [inicio] : []), ...racha.map((x) => x.p), ...(fin ? [fin] : [])],
        maxDistanciaM: Math.round(Math.max(...racha.map((x) => x.c.d))),
      });
    }
    i = j;
  }
  cerrarRuta();
  return tramos;
}
