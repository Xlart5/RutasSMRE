/**
 * Ajuste del recorrido GPS a la ruta planificada.
 *
 * El GPS del celular salta varios metros de un punto a otro: dibujado tal
 * cual, el recorrido zigzaguea aunque el vehículo haya ido por la calle
 * correcta. Mientras el vehículo va por calles de la ruta, el recorrido se
 * dibuja encima de ella, sin atajos ni partes por donde no pasó; cuando se
 * aleja, se dibujan los puntos reales como "fuera de ruta".
 *
 * Decidir punto por punto engaña: en una esquina el punto está cerca de varias
 * calles de la ruta a la vez, y una calle de ida queda a pocos metros de la de
 * vuelta. Por eso se elige la secuencia más creíble para todo el recorrido
 * (algoritmo de Viterbi): cada punto se asigna a un lugar de la ruta o a "no
 * la sigue", premiando que el avance sobre la ruta coincida con lo que
 * realmente se movió el vehículo y que vaya siempre hacia adelante. Un punto
 * que no la sigue pero está sobre una de sus calles (p. ej. volvió por la calle
 * de ida) se dibuja sobre esa calle.
 *
 * Tramos resultantes:
 * - 'ruta': puntos sobre la ruta.
 * - 'fuera': se alejó más de `toleranciaM` durante varios puntos; puntos reales.
 * Uno o dos puntos sueltos que no encajan con la ruta se descartan como error
 * del GPS.
 */

export type LatLon = [number, number];

export type TramoRecorrido =
  | { tipo: 'ruta'; puntos: LatLon[] }
  | { tipo: 'fuera'; puntos: LatLon[]; maxDistanciaM: number };

export type Opciones = {
  /** Distancia máxima a la ruta para considerar que puede ir por ella. */
  toleranciaM?: number;
  /** Puntos seguidos fuera de la tolerancia para marcar "fuera de ruta". */
  minPuntosFuera?: number;
};

const R = 6_371_000;
/** Retroceso aparente que se tolera como ruido. */
const RETROCESO_M = 40;
/** Error típico del GPS del celular. */
const SIGMA_M = 12;
/** Costo de un punto que no sigue la ruta (como estar a ~30 m de ella). */
const COSTO_LIBRE = 0.5 * (30 / SIGMA_M) ** 2;
/** Costo de dejar la ruta o volver a ella. */
const COSTO_CAMBIO = 2.5;

type Cand = { prog: number; d: number };

export function ajustarARuta(puntos: LatLon[], ruta: LatLon[], op: Opciones = {}): TramoRecorrido[] {
  const tol = op.toleranciaM ?? 50;
  const minFuera = op.minPuntosFuera ?? 3;
  const n = puntos.length;
  if (n === 0) return [];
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
  const metros = (a: LatLon, b: LatLon) => Math.hypot((a[1] - b[1]) * kx, (a[0] - b[0]) * ky);
  const distanciaRuta = (p: LatLon) => {
    const px = p[1] * kx, py = p[0] * ky;
    let d = Infinity;
    for (let i = 0; i < nSeg; i++) {
      const ax = rx[i], ay = ry[i];
      const dx = rx[i + 1] - ax, dy = ry[i + 1] - ay;
      const l2 = dx * dx + dy * dy;
      const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
      d = Math.min(d, Math.hypot(px - (ax + t * dx), py - (ay + t * dy)));
    }
    return d;
  };
  /** La recta de a a b va por encima de alguna calle de la ruta. */
  const porLaRuta = (a: LatLon, b: LatLon) =>
    [0.25, 0.5, 0.75].every((f) => distanciaRuta([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]) < 3);
  /**
   * Empalme corto entre dos posiciones de la ruta que no son seguidas (pasó de
   * una pasada de la ruta a otra): directo si es muy corto o va por una calle
   * de la ruta, o por una esquina de la ruta. Si no hay, null: no se inventa.
   */
  const unir = (a: LatLon, b: LatLon): LatLon[] | null => {
    const d = metros(a, b);
    if (d <= 20 || (d <= 80 && porLaRuta(a, b))) return [b];
    if (d > 80) return null;
    let mejor: LatLon | null = null, largo = Infinity;
    for (const v of ruta) {
      const s = metros(a, v) + metros(v, b);
      if (s < largo && s <= 1.5 * d + 20 && porLaRuta(a, v) && porLaRuta(v, b)) { mejor = v; largo = s; }
    }
    return mejor ? [mejor, b] : null;
  };

  // 1) Lugares posibles de cada punto sobre la ruta: uno por cada pasada de la
  //    ruta cerca del punto (la más cercana de cada tramo continuo).
  const cands: Cand[][] = [];
  const dmin: number[] = [];
  const progMin: number[] = []; // posición del punto de la ruta más cercano
  // Índice por celdas: cada punto sólo mira los segmentos de la ruta cercanos.
  const celda = Math.max(2 * tol, 100);
  const clave = (cx: number, cy: number) => cx * 1_000_003 + cy;
  const indice = new Map<number, number[]>();
  for (let i = 0; i < nSeg; i++) {
    const x0 = Math.floor(Math.min(rx[i], rx[i + 1]) / celda), x1 = Math.floor(Math.max(rx[i], rx[i + 1]) / celda);
    const y0 = Math.floor(Math.min(ry[i], ry[i + 1]) / celda), y1 = Math.floor(Math.max(ry[i], ry[i + 1]) / celda);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const k = clave(cx, cy);
      const l = indice.get(k);
      if (l) l.push(i);
      else indice.set(k, [i]);
    }
  }
  const proyectarEn = (px: number, py: number, i: number) => {
    const ax = rx[i], ay = ry[i];
    const dx = rx[i + 1] - ax, dy = ry[i + 1] - ay;
    const l2 = dx * dx + dy * dy;
    const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2));
    return { d: Math.hypot(px - (ax + t * dx), py - (ay + t * dy)), prog: acum[i] + t * (acum[i + 1] - acum[i]) };
  };
  for (const p of puntos) {
    const px = p[1] * kx, py = p[0] * ky;
    let minimo = Infinity, progMinimo = 0;
    const cerca: Cand[] = [];
    const vistos = new Set<number>();
    for (let cx = Math.floor((px - tol) / celda); cx <= Math.floor((px + tol) / celda); cx++) {
      for (let cy = Math.floor((py - tol) / celda); cy <= Math.floor((py + tol) / celda); cy++) {
        for (const i of indice.get(clave(cx, cy)) ?? []) {
          if (vistos.has(i)) continue;
          vistos.add(i);
          const { d, prog } = proyectarEn(px, py, i);
          if (d < minimo) { minimo = d; progMinimo = prog; }
          if (d <= tol) cerca.push({ prog, d });
        }
      }
    }
    if (minimo > tol) {
      // Lejos de la ruta (poco común): distancia exacta recorriéndola entera.
      for (let i = 0; i < nSeg; i++) {
        const { d, prog } = proyectarEn(px, py, i);
        if (d < minimo) { minimo = d; progMinimo = prog; }
      }
    }
    cerca.sort((a, b) => a.prog - b.prog);
    const lista: Cand[] = [];
    for (const c of cerca) {
      const ult = lista[lista.length - 1];
      if (ult && c.prog - ult.prog <= tol) {
        if (c.d < ult.d) lista[lista.length - 1] = c;
      } else lista.push(c);
    }
    cands.push(lista);
    dmin.push(minimo);
    progMin.push(progMinimo);
  }

  // 2) Viterbi. Estado k < K: el lugar k de la ruta; estado K: no la sigue.
  const emision = (i: number, k: number) => {
    const lista = cands[i];
    if (k === lista.length) return COSTO_LIBRE;
    const c = lista[k];
    // Si hay otra calle de la ruta bastante más cerca, va por esa y no por esta.
    return 0.5 * (c.d / SIGMA_M) ** 2 + Math.max(0, c.d - dmin[i] - 10) / 5;
  };
  const costo: number[][] = [];
  const previo: number[][] = [];
  const ultimoProg: number[][] = []; // posición sobre la ruta del mejor camino
  {
    const K = cands[0].length;
    costo.push(Array.from({ length: K + 1 }, (_, k) => emision(0, k)));
    previo.push(new Array(K + 1).fill(-1));
    ultimoProg.push(Array.from({ length: K + 1 }, (_, k) => (k < K ? cands[0][k].prog : -Infinity)));
  }
  for (let i = 1; i < n; i++) {
    const A = cands[i - 1], B = cands[i];
    const recto = metros(puntos[i - 1], puntos[i]);
    const escala = 25 + 0.2 * recto;
    const cAnt = costo[i - 1], uAnt = ultimoProg[i - 1];
    const fila: number[] = [], back: number[] = [], prog: number[] = [];
    for (let kb = 0; kb <= B.length; kb++) {
      let mejor = Infinity, desde = -1;
      for (let ka = 0; ka <= A.length; ka++) {
        if (cAnt[ka] === Infinity) continue;
        let t: number;
        if (kb === B.length) t = ka === A.length ? 0 : COSTO_CAMBIO;
        else if (ka === A.length) t = B[kb].prog >= uAnt[ka] - RETROCESO_M ? COSTO_CAMBIO : Infinity;
        else {
          const delta = B[kb].prog - A[ka].prog;
          t = delta < -RETROCESO_M ? Infinity : Math.abs(Math.max(0, delta) - recto) / escala;
        }
        if (cAnt[ka] + t < mejor) { mejor = cAnt[ka] + t; desde = ka; }
      }
      fila.push(mejor + emision(i, kb));
      back.push(desde);
      prog.push(kb < B.length ? Math.max(B[kb].prog, desde >= 0 ? uAnt[desde] : -Infinity) : desde >= 0 ? uAnt[desde] : -Infinity);
    }
    costo.push(fila);
    previo.push(back);
    ultimoProg.push(prog);
  }
  const estado: number[] = new Array(n);
  {
    const f = costo[n - 1];
    let k = 0;
    for (let j = 1; j < f.length; j++) if (f[j] < f[k]) k = j;
    for (let i = n - 1; i >= 0; i--) {
      estado[i] = k;
      k = previo[i][k];
    }
  }

  // 3) Clasificar cada punto. Uno o dos puntos seguidos que no encajan con la
  //    ruta (un salto lejos, un salto hacia atrás) son error del GPS. Un punto
  //    que no sigue la ruta pero está sobre una de sus calles va en esa calle.
  type Item = { p: LatLon; sigue: boolean; prog: number | null; lejos: boolean; d: number };
  const items: Item[] = puntos.map((p, i) => {
    const k = estado[i];
    const sigue = k < cands[i].length;
    const lejos = !sigue && dmin[i] > tol;
    return { p, sigue, prog: sigue ? cands[i][k].prog : lejos ? null : progMin[i], lejos, d: dmin[i] };
  });
  const vivos: Item[] = [];
  for (let i = 0; i < n; ) {
    if (items[i].sigue) { vivos.push(items[i++]); continue; }
    let j = i;
    while (j < n && !items[j].sigue) j++;
    if (j - i >= minFuera) for (let k = i; k < j; k++) vivos.push(items[k]);
    i = j;
  }

  // 4) Armar los tramos. Cada tramo empieza donde terminó el anterior.
  const tramos: TramoRecorrido[] = [];
  let actual: LatLon[] = [];
  let tipo: 'ruta' | 'fuera' | null = null;
  let maxD = 0;
  let hasta: number | null = null; // hasta dónde se dibujó sobre la ruta
  let ultimoReal: LatLon | null = null;

  const cerrar = () => {
    if (tipo && actual.length >= 2) {
      tramos.push(tipo === 'fuera' ? { tipo, puntos: actual, maxDistanciaM: Math.round(maxD) } : { tipo, puntos: actual });
    }
    actual = [];
    tipo = null;
    maxD = 0;
  };

  for (const it of vivos) {
    if (it.prog != null) {
      const b = it.prog;
      const q = puntoEn(b);
      if (tipo === 'ruta' && hasta != null) {
        // Siguiendo la ruta sólo se avanza; por sus calles al revés, en ambos sentidos.
        if (b > hasta || (!it.sigue && b < hasta)) {
          const recto = metros(ultimoReal!, it.p);
          if (Math.abs(b - hasta) <= 1.5 * recto + 40) {
            // Fue por la ruta: se recorren sus vértices entre las dos posiciones.
            if (b > hasta) {
              for (let k = segEn(hasta) + 1; k <= nSeg && acum[k] < b; k++) if (acum[k] > hasta) actual.push(ruta[k]);
            } else {
              for (let k = segEn(hasta); k >= 0 && acum[k] > b; k--) if (acum[k] < hasta) actual.push(ruta[k]);
            }
            actual.push(q);
          } else {
            // Se saltó parte de la ruta (no pasó por ahí): se une sólo si el
            // empalme va por calles de la ruta; si no, se corta.
            const empalme = unir(actual[actual.length - 1], q);
            if (empalme) actual.push(...empalme);
            else {
              cerrar();
              tipo = 'ruta';
              actual = [q];
            }
          }
          hasta = b;
        }
        // Si no: ruido hacia atrás o detenido; no se dibuja nada.
      } else {
        // Vuelve a la ruta: el tramo fuera de ruta llega hasta aquí.
        if (tipo) actual.push(q);
        cerrar();
        tipo = 'ruta';
        actual = [q];
        hasta = b;
      }
      ultimoReal = it.p;
      continue;
    }
    // Lejos de la ruta: puntos reales.
    if (tipo === 'fuera') actual.push(it.p);
    else {
      const inicio = actual.length ? actual[actual.length - 1] : null;
      cerrar();
      tipo = 'fuera';
      actual = inicio ? [inicio, it.p] : [it.p];
    }
    hasta = null;
    maxD = Math.max(maxD, it.d);
    ultimoReal = it.p;
  }
  cerrar();
  return tramos;
}
