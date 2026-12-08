/**
 * Cronología de un día: convierte los puntos GPS en PARADAS y TRAYECTOS.
 * Código puro (sin base de datos); la app Android usa la misma lógica
 * (Cronologia.kt) para funcionar sin conexión.
 *
 * Parada: el celular permanece dentro de `radioM` metros durante al menos
 * `minParadaMin` minutos (agrupamiento espacio-temporal con centroide que se
 * actualiza al sumar puntos). Todo lo que queda entre dos paradas es un
 * trayecto.
 */
export type PuntoCrono = {
  lat: number;
  lon: number;
  /** Milisegundos epoch. */
  ts: number;
  velocidadKmh?: number | null;
  precisionM?: number | null;
};

export type Parada = {
  tipo: 'parada';
  inicio: number;
  fin: number;
  lat: number;
  lon: number;
  puntos: number;
};

export type Trayecto = {
  tipo: 'trayecto';
  inicio: number;
  fin: number;
  distanciaKm: number;
  velocidadMaxKmh: number;
  velocidadPromKmh: number;
  modo: 'vehiculo' | 'a_pie';
  /** Índices [desde, hasta] en el arreglo de puntos depurados. */
  desde: number;
  hasta: number;
};

export type Segmento = Parada | Trayecto;

export type OpcionesCrono = {
  radioM?: number;
  minParadaMin?: number;
  /** Se descartan puntos con peor precisión que esta (m). */
  precisionMaxM?: number;
  /** Saltos más rápidos que esto se consideran error de GPS (km/h). */
  velocidadMaxKmh?: number;
};

const DEFECTO = { radioM: 75, minParadaMin: 4, precisionMaxM: 100, velocidadMaxKmh: 200 };

export function metros(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}

/** Quita puntos imprecisos, repetidos y saltos imposibles; ordena por tiempo. */
export function depurar(puntos: PuntoCrono[], op: OpcionesCrono = {}): PuntoCrono[] {
  const c = { ...DEFECTO, ...op };
  const orden = puntos
    .filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon) && (p.precisionM == null || p.precisionM <= c.precisionMaxM))
    .sort((a, b) => a.ts - b.ts);
  const salida: PuntoCrono[] = [];
  for (const p of orden) {
    const prev = salida[salida.length - 1];
    if (prev) {
      if (p.ts === prev.ts) continue;
      const horas = (p.ts - prev.ts) / 3_600_000;
      if (metros(prev, p) / 1000 / horas > c.velocidadMaxKmh) continue;
    }
    salida.push(p);
  }
  return salida;
}

export function segmentar(entrada: PuntoCrono[], op: OpcionesCrono = {}): { puntos: PuntoCrono[]; segmentos: Segmento[] } {
  const c = { ...DEFECTO, ...op };
  const puntos = depurar(entrada, c);
  const minMs = c.minParadaMin * 60_000;
  const paradas: Array<{ i: number; j: number; lat: number; lon: number }> = [];

  let i = 0;
  while (i < puntos.length) {
    let lat = puntos[i].lat;
    let lon = puntos[i].lon;
    let n = 1;
    let j = i;
    while (j + 1 < puntos.length && metros({ lat, lon }, puntos[j + 1]) <= c.radioM) {
      j++;
      n++;
      lat += (puntos[j].lat - lat) / n;
      lon += (puntos[j].lon - lon) / n;
    }
    if (puntos[j].ts - puntos[i].ts >= minMs) {
      paradas.push({ i, j, lat, lon });
      i = j + 1;
    } else {
      i++;
    }
  }

  const segmentos: Segmento[] = [];
  const trayecto = (desde: number, hasta: number) => {
    if (hasta <= desde) return;
    let dist = 0;
    let vmax = 0;
    for (let k = desde + 1; k <= hasta; k++) {
      const d = metros(puntos[k - 1], puntos[k]);
      dist += d;
      const h = (puntos[k].ts - puntos[k - 1].ts) / 3_600_000;
      vmax = Math.max(vmax, puntos[k].velocidadKmh ?? (h > 0 ? d / 1000 / h : 0));
    }
    const horas = (puntos[hasta].ts - puntos[desde].ts) / 3_600_000;
    const prom = horas > 0 ? dist / 1000 / horas : 0;
    segmentos.push({
      tipo: 'trayecto',
      inicio: puntos[desde].ts,
      fin: puntos[hasta].ts,
      distanciaKm: Math.round(dist / 100) / 10,
      velocidadMaxKmh: Math.round(vmax),
      velocidadPromKmh: Math.round(prom),
      modo: vmax > 12 ? 'vehiculo' : 'a_pie',
      desde,
      hasta,
    });
  };

  let cursor = 0;
  for (const p of paradas) {
    // El trayecto empieza en el último punto de la parada anterior y termina
    // en el primero de esta, para que la línea quede continua.
    trayecto(cursor, p.i);
    segmentos.push({ tipo: 'parada', inicio: puntos[p.i].ts, fin: puntos[p.j].ts, lat: p.lat, lon: p.lon, puntos: p.j - p.i + 1 });
    cursor = p.j;
  }
  trayecto(cursor, puntos.length - 1);
  return { puntos, segmentos };
}

/** Punto con el estado de la conexión del celular cuando se capturó. */
export type PuntoConexion = {
  ts: number;
  /** false: el celular no tenía internet y guardó el punto en su cola. */
  conectado?: boolean | null;
  /** Cuándo llegó el punto al servidor (ms epoch). */
  recibido?: number | null;
};

export type TramoSinConexion = {
  /** Primer punto capturado sin conexión. */
  inicio: number;
  /** Primer punto capturado de nuevo con conexión (o el último sin ella, si sigue así). */
  fin: number;
  duracionMs: number;
  /** Puntos que el celular guardó en su cola durante el corte. */
  puntos: number;
  /** Cuándo llegó al servidor el primero de esos puntos (el envío de la cola). */
  enviadoEn: number | null;
  /** true si el último punto del día todavía es sin conexión. */
  enCurso: boolean;
};

/**
 * Tramos en que el celular perdió la conexión: puntos seguidos capturados con
 * `conectado = false`. El tramo termina con el primer punto capturado otra vez
 * con conexión. Se ignoran cortes más cortos que `minMs`, salvo el que sigue
 * en curso.
 */
export function tramosSinConexion(entrada: PuntoConexion[], minMs = 60_000): TramoSinConexion[] {
  const puntos = entrada.filter((p) => Number.isFinite(p.ts)).sort((a, b) => a.ts - b.ts);
  const tramos: TramoSinConexion[] = [];
  let actual: { inicio: number; ultimo: number; puntos: number; enviadoEn: number | null } | null = null;

  const cerrar = (fin: number, enCurso: boolean) => {
    if (!actual) return;
    const duracionMs = fin - actual.inicio;
    if (enCurso || duracionMs >= minMs) {
      tramos.push({ inicio: actual.inicio, fin, duracionMs, puntos: actual.puntos, enviadoEn: actual.enviadoEn, enCurso });
    }
    actual = null;
  };

  for (const p of puntos) {
    if (p.conectado === false) {
      if (!actual) actual = { inicio: p.ts, ultimo: p.ts, puntos: 0, enviadoEn: null };
      actual.ultimo = p.ts;
      actual.puntos++;
      if (p.recibido != null && Number.isFinite(p.recibido)) {
        actual.enviadoEn = actual.enviadoEn == null ? p.recibido : Math.min(actual.enviadoEn, p.recibido);
      }
    } else if (actual) {
      cerrar(p.ts, false);
    }
  }
  if (actual) cerrar((actual as { ultimo: number }).ultimo, true);
  return tramos;
}

/** Resumen del día. */
export function resumir(segmentos: Segmento[]) {
  const tray = segmentos.filter((s): s is Trayecto => s.tipo === 'trayecto');
  const par = segmentos.filter((s): s is Parada => s.tipo === 'parada');
  const min = (ms: number) => Math.round(ms / 60_000);
  return {
    distanciaKm: Math.round(tray.reduce((t, s) => t + s.distanciaKm, 0) * 10) / 10,
    enMovimientoMin: min(tray.reduce((t, s) => t + (s.fin - s.inicio), 0)),
    detenidoMin: min(par.reduce((t, s) => t + (s.fin - s.inicio), 0)),
    paradas: par.length,
    trayectos: tray.length,
  };
}

/** Douglas-Peucker (en metros, proyección local) conservando el tiempo de cada punto. */
export function simplificar(puntos: PuntoCrono[], toleranciaM = 10): PuntoCrono[] {
  if (puntos.length <= 2) return [...puntos];
  const lat0 = (puntos[0].lat * Math.PI) / 180;
  const xy = puntos.map((p) => [p.lon * 111_320 * Math.cos(lat0), p.lat * 110_574]);
  const conservar = new Uint8Array(puntos.length);
  conservar[0] = conservar[puntos.length - 1] = 1;
  const pila: Array<[number, number]> = [[0, puntos.length - 1]];
  while (pila.length) {
    const [a, b] = pila.pop()!;
    const [ax, ay] = xy[a];
    const [bx, by] = xy[b];
    const dx = bx - ax;
    const dy = by - ay;
    const largo = Math.hypot(dx, dy) || 1;
    let maxD = 0;
    let idx = -1;
    for (let k = a + 1; k < b; k++) {
      const d = Math.abs(dy * xy[k][0] - dx * xy[k][1] + bx * ay - by * ax) / largo;
      if (d > maxD) {
        maxD = d;
        idx = k;
      }
    }
    if (idx >= 0 && maxD > toleranciaM) {
      conservar[idx] = 1;
      pila.push([a, idx], [idx, b]);
    }
  }
  return puntos.filter((_, k) => conservar[k]);
}
