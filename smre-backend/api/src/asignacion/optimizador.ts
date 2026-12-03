/**
 * Asignación de mesas (maletas) a notarios por cercanía al domicilio.
 *
 * Reglas:
 *  - Cada notario recibe mesas de UN solo recinto, entre `min` y `max` (3 a 6).
 *  - Un recinto con m mesas necesita entre ceil(m/max) y floor(m/min)
 *    notarios; dentro del recinto las mesas se reparten parejas (diferencia
 *    máxima de 1 entre notarios).
 *  - Se minimiza la distancia total domicilio → recinto.
 *
 * Método: flujo de costo mínimo (caminos sucesivos más cortos con
 * potenciales). Red: fuente → notario (cap. 1) → recinto (costo = metros)
 * → sumidero. Cada recinto tiene dos salidas al sumidero: la primera, con la
 * capacidad mínima de notarios y un costo muy negativo, obliga a cubrir
 * primero todas las mesas; la segunda, con la capacidad restante y costo 0,
 * reparte a los notarios sobrantes para aliviar la carga. Para que el grafo
 * sea manejable, cada notario solo se conecta con sus `vecinos` recintos más
 * cercanos y cada recinto con sus `vecinos` notarios más cercanos.
 *
 * Es código puro (sin base de datos) para poder probarlo aislado.
 */

export type NotarioEntrada = {
  id: string;
  lat: number;
  lon: number;
  provincia?: string | null;
};

export type RecintoEntrada = {
  id: number;
  lat: number;
  lon: number;
  provincia?: string | null;
  /** Ids de las mesas en orden de número. */
  mesas: number[];
};

export type Opciones = {
  minMesas?: number;
  maxMesas?: number;
  vecinos?: number;
  /** Solo para pruebas: comprueba que el resultado sea óptimo (lento). */
  verificarOptimo?: boolean;
};

export type Asignacion = {
  notarioId: string;
  recintoId: number;
  mesas: number[];
  distanciaKm: number;
  fueraDeProvincia: boolean;
};

export type Resultado = {
  asignaciones: Asignacion[];
  /** Notarios que no hicieron falta (todos los recintos cercanos estaban cubiertos). */
  reserva: string[];
  mesasSinNotario: Array<{ recintoId: number; mesas: number[] }>;
  advertencias: string[];
  /** Presente solo con `verificarOptimo`. */
  optimo?: boolean;
};

const R_TIERRA_M = 6_371_000;
const GRANDE = 1e9;

export function distanciaM(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const rad = Math.PI / 180;
  const dLat = (lat2 - lat1) * rad;
  const dLon = (lon2 - lon1) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R_TIERRA_M * Math.asin(Math.sqrt(a));
}

/** Cuántos notarios admite un recinto según sus mesas. */
export function limitesRecinto(mesas: number, min: number, max: number) {
  if (mesas <= 0) return { kmin: 0, kmax: 0 };
  if (mesas < min) return { kmin: 1, kmax: 1 };
  return { kmin: Math.ceil(mesas / max), kmax: Math.floor(mesas / min) };
}

// ------------------------------------------------------------ red de flujo

class Red {
  // Aristas en arreglos paralelos: destino, capacidad, costo, siguiente.
  private a: number[] = [];
  private cap: number[] = [];
  private costo: number[] = [];
  private sig: number[] = [];
  private cabeza: Int32Array;

  constructor(private readonly n: number) {
    this.cabeza = new Int32Array(n).fill(-1);
  }

  agregar(u: number, v: number, capacidad: number, c: number): number {
    const id = this.a.length;
    this.a.push(v, u);
    this.cap.push(capacidad, 0);
    this.costo.push(c, -c);
    this.sig.push(this.cabeza[u], this.cabeza[v]);
    this.cabeza[u] = id;
    this.cabeza[v] = id + 1;
    return id;
  }

  /**
   * Certificado de optimalidad: un flujo es de costo mínimo si y solo si la
   * red residual no tiene ciclos de costo negativo (Bellman-Ford).
   */
  hayCicloNegativo(): boolean {
    const d = new Float64Array(this.n);
    for (let paso = 0; paso < this.n; paso++) {
      let cambio = false;
      for (let e = 0; e < this.a.length; e++) {
        if (this.cap[e] <= 0) continue;
        const u = this.a[e ^ 1];
        const v = this.a[e];
        if (d[u] + this.costo[e] < d[v] - 1e-6) {
          d[v] = d[u] + this.costo[e];
          cambio = true;
        }
      }
      if (!cambio) return false;
    }
    return true;
  }

  flujoEn(arista: number): number {
    return this.cap[arista + 1];
  }

  /** Caminos sucesivos más cortos con potenciales de Johnson (Dijkstra). */
  costoMinimo(s: number, t: number, potencialInicial: Float64Array): number {
    const n = this.n;
    const h = potencialInicial;
    const dist = new Float64Array(n);
    const previa = new Int32Array(n);
    let flujo = 0;

    for (;;) {
      dist.fill(Infinity);
      previa.fill(-1);
      dist[s] = 0;
      const monticulo = new MonticuloMin();
      monticulo.push(0, s);
      while (monticulo.size) {
        const [d, u] = monticulo.pop();
        if (d > dist[u]) continue;
        for (let e = this.cabeza[u]; e !== -1; e = this.sig[e]) {
          if (this.cap[e] <= 0) continue;
          const v = this.a[e];
          const nd = d + this.costo[e] + h[u] - h[v];
          if (nd < dist[v] - 1e-9) {
            dist[v] = nd;
            previa[v] = e;
            monticulo.push(nd, v);
          }
        }
      }
      if (dist[t] === Infinity) break;
      for (let v = 0; v < n; v++) if (dist[v] < Infinity) h[v] += dist[v];
      // Todas las capacidades desde la fuente valen 1: se aumenta de a 1.
      for (let v = t; v !== s; v = this.a[previa[v] ^ 1]) {
        this.cap[previa[v]] -= 1;
        this.cap[previa[v] ^ 1] += 1;
      }
      flujo++;
    }
    return flujo;
  }
}

class MonticuloMin {
  private claves: number[] = [];
  private valores: number[] = [];

  get size() {
    return this.claves.length;
  }

  push(clave: number, valor: number) {
    const c = this.claves;
    const v = this.valores;
    let i = c.length;
    c.push(clave);
    v.push(valor);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (c[p] <= clave) break;
      c[i] = c[p];
      v[i] = v[p];
      i = p;
    }
    c[i] = clave;
    v[i] = valor;
  }

  pop(): [number, number] {
    const c = this.claves;
    const v = this.valores;
    const arriba: [number, number] = [c[0], v[0]];
    const ultimaC = c.pop()!;
    const ultimaV = v.pop()!;
    if (c.length) {
      let i = 0;
      const n = c.length;
      for (;;) {
        let h = 2 * i + 1;
        if (h >= n) break;
        if (h + 1 < n && c[h + 1] < c[h]) h++;
        if (c[h] >= ultimaC) break;
        c[i] = c[h];
        v[i] = v[h];
        i = h;
      }
      c[i] = ultimaC;
      v[i] = ultimaV;
    }
    return arriba;
  }
}

/** Índices de los `k` menores valores de `d` (selección parcial). */
function masCercanos(d: Float64Array, k: number): number[] {
  const idx = Array.from({ length: d.length }, (_, i) => i);
  idx.sort((x, y) => d[x] - d[y]);
  return idx.slice(0, k);
}

// ------------------------------------------------------------ algoritmo

export function asignarMesas(
  notarios: NotarioEntrada[],
  recintos: RecintoEntrada[],
  opciones: Opciones = {},
): Resultado {
  const min = opciones.minMesas ?? 3;
  const max = opciones.maxMesas ?? 6;
  const vecinos = opciones.vecinos ?? 25;
  const advertencias: string[] = [];

  const conMesas = recintos.filter((r) => r.mesas.length > 0);
  const N = notarios.length;
  const R = conMesas.length;
  const limites = conMesas.map((r) => limitesRecinto(r.mesas.length, min, max));
  const pequenos = conMesas.filter((r) => r.mesas.length < min).length;
  if (pequenos) {
    advertencias.push(
      `${pequenos} recintos tienen menos de ${min} mesas: cada uno necesita su propio notario, que llevará solo esas mesas.`,
    );
  }
  // Valor (en mesas cubiertas) de cada puesto obligatorio de un recinto: el
  // t-ésimo notario cubre hasta `max` mesas más. Así, cuando faltan
  // notarios, se prioriza cubrir más mesas y no más recintos.
  const valorPuesto = (m: number, t: number) =>
    Math.min(m, t * max) - Math.min(m, (t - 1) * max);

  // Distancias (metros, enteras) notario × recinto.
  const dist: Float64Array[] = notarios.map((n) => {
    const fila = new Float64Array(R);
    conMesas.forEach((r, j) => {
      fila[j] = Math.round(distanciaM(n.lat, n.lon, r.lat, r.lon));
    });
    return fila;
  });

  // Aristas candidatas: k recintos más cercanos a cada notario y k notarios
  // más cercanos a cada recinto.
  const pares = new Set<number>();
  const clave = (i: number, j: number) => i * R + j;
  for (let i = 0; i < N; i++) {
    for (const j of masCercanos(dist[i], Math.min(vecinos, R))) pares.add(clave(i, j));
  }
  for (let j = 0; j < R; j++) {
    const columna = new Float64Array(N);
    for (let i = 0; i < N; i++) columna[i] = dist[i][j];
    const k = Math.min(Math.max(vecinos, limites[j].kmax * 3), N);
    for (const i of masCercanos(columna, k)) pares.add(clave(i, j));
  }

  const resolver = () => {
    // Nodos: 0 fuente · 1..N notarios · N+1..N+R recintos · N+R+1 sumidero.
    const S = 0;
    const T = N + R + 1;
    const red = new Red(N + R + 2);
    for (let i = 0; i < N; i++) red.agregar(S, 1 + i, 1, 0);
    const aristaPar = new Map<number, number>();
    for (const p of pares) {
      const i = Math.floor(p / R);
      const j = p % R;
      aristaPar.set(p, red.agregar(1 + i, 1 + N + j, 1, dist[i][j]));
    }
    for (let j = 0; j < R; j++) {
      const { kmin, kmax } = limites[j];
      const m = conMesas[j].mesas.length;
      for (let t = 1; t <= kmin; t++) red.agregar(1 + N + j, T, 1, -GRANDE * valorPuesto(m, t));
      if (kmax > kmin) red.agregar(1 + N + j, T, kmax - kmin, 0);
    }

    // Potencial inicial: el grafo es acíclico (fuente → notarios → recintos →
    // sumidero), así que basta una pasada en orden para las distancias.
    const h = new Float64Array(N + R + 2);
    const mejorRecinto = new Float64Array(R).fill(Infinity);
    for (const p of pares) {
      const i = Math.floor(p / R);
      const j = p % R;
      mejorRecinto[j] = Math.min(mejorRecinto[j], dist[i][j]);
    }
    let mejorT = Infinity;
    for (let j = 0; j < R; j++) {
      h[1 + N + j] = mejorRecinto[j];
      if (mejorRecinto[j] < Infinity) {
        const salida = limites[j].kmin > 0 ? -GRANDE * valorPuesto(conMesas[j].mesas.length, 1) : 0;
        mejorT = Math.min(mejorT, mejorRecinto[j] + salida);
      }
    }
    h[T] = mejorT === Infinity ? 0 : mejorT;
    for (let j = 0; j < R; j++) if (h[1 + N + j] === Infinity) h[1 + N + j] = 0;

    red.costoMinimo(S, T, h);
    const optimo = opciones.verificarOptimo ? !red.hayCicloNegativo() : undefined;

    // Leer el flujo: qué notarios quedaron en cada recinto.
    const porRecinto: number[][] = conMesas.map(() => []);
    const asignado = new Array<boolean>(N).fill(false);
    for (const [p, e] of aristaPar) {
      if (red.flujoEn(e) > 0) {
        const i = Math.floor(p / R);
        const j = p % R;
        porRecinto[j].push(i);
        asignado[i] = true;
      }
    }
    return { porRecinto, asignado, optimo };
  };

  // Si quedan mesas sin cubrir y notarios en reserva, se conecta a esos
  // notarios con los recintos incompletos y se resuelve de nuevo: cubrir
  // todas las maletas pesa más que la distancia.
  let solucion = resolver();
  for (let ronda = 0; ronda < 3; ronda++) {
    const deficit = conMesas
      .map((_, j) => j)
      .filter((j) => solucion.porRecinto[j].length < limites[j].kmin);
    const libres = notarios.map((_, i) => i).filter((i) => !solucion.asignado[i]);
    if (!deficit.length || !libres.length) break;
    let nuevos = 0;
    for (const i of libres) {
      for (const j of deficit) {
        const p = clave(i, j);
        if (!pares.has(p)) {
          pares.add(p);
          nuevos++;
        }
      }
    }
    if (!nuevos) break;
    solucion = resolver();
  }
  const { porRecinto, asignado, optimo } = solucion;

  const asignaciones: Asignacion[] = [];
  const mesasSinNotario: Resultado['mesasSinNotario'] = [];
  conMesas.forEach((r, j) => {
    // Los más cercanos primero: si sobran mesas, ellos las llevan.
    const lista = porRecinto[j].sort((x, y) => dist[x][j] - dist[y][j]);
    const m = r.mesas.length;
    const k = lista.length;
    if (k === 0) {
      mesasSinNotario.push({ recintoId: r.id, mesas: [...r.mesas] });
      return;
    }
    const tope = m < min ? m : max;
    const porNotario = Math.min(Math.floor(m / k), tope);
    let extra = Math.min(m - porNotario * k, porNotario < tope ? k : 0);
    let cursor = 0;
    for (const i of lista) {
      const cantidad = porNotario + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
      const n = notarios[i];
      asignaciones.push({
        notarioId: n.id,
        recintoId: r.id,
        mesas: r.mesas.slice(cursor, cursor + cantidad),
        distanciaKm: Math.round(dist[i][j] / 10) / 100,
        fueraDeProvincia: !!(n.provincia && r.provincia && n.provincia !== r.provincia),
      });
      cursor += cantidad;
    }
    if (cursor < m) {
      mesasSinNotario.push({ recintoId: r.id, mesas: r.mesas.slice(cursor) });
    }
  });

  const reserva = notarios.filter((_, i) => !asignado[i]).map((n) => n.id);
  if (mesasSinNotario.length) {
    const total = mesasSinNotario.reduce((s, x) => s + x.mesas.length, 0);
    advertencias.push(
      `${total} mesas en ${mesasSinNotario.length} recintos quedaron sin notario: faltan notarios cerca de esos recintos.`,
    );
  }
  return { asignaciones, reserva, mesasSinNotario, advertencias, optimo };
}

/** Indicadores de una propuesta (para comparar y mostrar en el panel). */
export function metricas(resultado: Resultado, totalMesas: number) {
  const a = resultado.asignaciones;
  const d = a.map((x) => x.distanciaKm).sort((x, y) => x - y);
  const carga: Record<string, number> = {};
  for (const x of a) carga[x.mesas.length] = (carga[x.mesas.length] ?? 0) + 1;
  const sinNotario = resultado.mesasSinNotario.reduce((s, x) => s + x.mesas.length, 0);
  return {
    notariosAsignados: a.length,
    notariosReserva: resultado.reserva.length,
    mesasTotales: totalMesas,
    mesasAsignadas: totalMesas - sinNotario,
    mesasSinNotario: sinNotario,
    recintosSinCubrir: resultado.mesasSinNotario.length,
    distanciaPromedioKm: d.length ? Math.round((d.reduce((s, x) => s + x, 0) / d.length) * 100) / 100 : 0,
    distanciaP90Km: d.length ? d[Math.floor(d.length * 0.9)] ?? d[d.length - 1] : 0,
    distanciaMaximaKm: d.length ? d[d.length - 1] : 0,
    fueraDeProvincia: a.filter((x) => x.fueraDeProvincia).length,
    cargaPorNotario: carga,
  };
}
