/**
 * Ruteo del transporte electoral (problema de vehículos con capacidad y flota
 * heterogénea). Código puro, sin base de datos, para poder probarlo aislado.
 *
 * Reglas duras:
 *  - Un "paquete" es un notario con TODAS sus maletas: nunca se divide.
 *  - Un vehículo lleva n notarios y M maletas si:
 *      n ≤ asientos
 *      M ≤ capacidad de carga + (asientos − n) × maletasPorAsientoLibre
 *      n × pesoPersona + M × pesoMaleta ≤ carga útil (si se conoce)
 *    Es decir, primero se garantiza el espacio de las maletas y los
 *    notarios ocupan los asientos que quedan.
 *  - Toda ruta sale del CDL, visita sus recintos y vuelve al CDL.
 *
 * Heurística (construcción secuencial + mejora local):
 *  1. Semilla: el recinto pendiente más lejano del CDL.
 *  2. Vehículo: el más chico disponible que alcanza para la demanda de los
 *     recintos cercanos a la semilla; si ninguno alcanza, el más grande.
 *  3. Llenado: se agregan los recintos por menor desvío (inserción más
 *     barata) mientras haya espacio y el desvío no supere el tope. Un
 *     recinto grande puede repartirse entre vehículos (por paquetes).
 *  4. Se cambia al vehículo más chico que aún lleve la carga (libera los
 *     grandes) y se ordenan las paradas con 2-opt.
 */

export type Punto = { lat: number; lon: number };

export type Paquete = { notarioId: string; recintoId: number; maletas: number };

export type Recinto = Punto & { id: number };

export type Vehiculo = {
  id: number;
  asientos: number;
  /** Maletas que entran en el espacio de carga. */
  capacidadMaletas: number;
  cargaMaxKg?: number | null;
};

export type OpcionesRuteo = {
  maletasPorAsientoLibre?: number;
  pesoPersonaKg?: number;
  pesoMaletaKg?: number;
  /** Distancia por carretera ≈ línea recta × factor. */
  factorVial?: number;
  velocidadKmh?: number;
  /** Radio (km) para estimar la demanda alrededor de la semilla. */
  radioDemandaKm?: number;
  /** Desvío máximo (km de carretera) que se acepta para sumar un recinto. */
  desvioMaxKm?: number;
};

export type ParadaRuta = { recintoId: number; notarios: string[]; maletas: number };

export type RutaPlan = {
  vehiculoId: number;
  paradas: ParadaRuta[];
  notarios: number;
  maletas: number;
  distanciaKm: number;
  duracionMin: number;
};

export type ResultadoRuteo = {
  rutas: RutaPlan[];
  sinRuta: Array<{ notarioId: string; motivo: string }>;
  vehiculosSinUso: number[];
  advertencias: string[];
};

type Config = Required<OpcionesRuteo>;

const DEFECTO: Config = {
  maletasPorAsientoLibre: 1,
  pesoPersonaKg: 75,
  pesoMaletaKg: 10,
  factorVial: 1.35,
  velocidadKmh: 40,
  radioDemandaKm: 15,
  desvioMaxKm: 40,
};

export function kmLineaRecta(a: Punto, b: Punto): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** ¿Lleva el vehículo n notarios y M maletas? */
export function cabe(v: Vehiculo, n: number, maletas: number, op: OpcionesRuteo = {}): boolean {
  const c = { ...DEFECTO, ...op };
  if (n > v.asientos) return false;
  if (maletas > v.capacidadMaletas + (v.asientos - n) * c.maletasPorAsientoLibre) return false;
  if (v.cargaMaxKg != null && n * c.pesoPersonaKg + maletas * c.pesoMaletaKg > v.cargaMaxKg) return false;
  return true;
}

/** Tamaño de un vehículo en "unidades" (para elegir el más chico que alcance). */
function tamano(v: Vehiculo, c: Config): number {
  return v.capacidadMaletas + v.asientos * (1 + c.maletasPorAsientoLibre);
}

// ----------------------------------------------------------- recorridos

/** Largo (km de carretera) del recorrido origen → paradas → origen. */
export function largoRecorrido(origen: Punto, paradas: Punto[], factor = DEFECTO.factorVial): number {
  if (!paradas.length) return 0;
  let total = kmLineaRecta(origen, paradas[0]);
  for (let i = 1; i < paradas.length; i++) total += kmLineaRecta(paradas[i - 1], paradas[i]);
  total += kmLineaRecta(paradas[paradas.length - 1], origen);
  return total * factor;
}

/**
 * Ordena las paradas (recorrido cerrado desde el origen): inserción más
 * barata + 2-opt. El largo no cambia con el sentido, así que se elige el
 * sentido en que los pasajeros (peso de cada parada) bajan antes: un notario
 * de un recinto junto al CDL no debe dar toda la vuelta.
 */
export function ordenarParadas<T extends Punto>(origen: Punto, paradas: T[], peso: (p: T) => number = () => 1): T[] {
  return mejorSentido(origen, ordenarRecorrido(origen, paradas), peso);
}

/** Kilómetros-pasajero: suma de lo que recorre cada parada hasta bajar. */
function kmPasajero<T extends Punto>(origen: Punto, orden: T[], peso: (p: T) => number): number {
  let total = 0;
  let acumulado = 0;
  let prev = origen;
  for (const p of orden) {
    acumulado += kmLineaRecta(prev, p);
    total += acumulado * peso(p);
    prev = p;
  }
  return total;
}

function mejorSentido<T extends Punto>(origen: Punto, orden: T[], peso: (p: T) => number): T[] {
  const inverso = [...orden].reverse();
  return kmPasajero(origen, inverso, peso) < kmPasajero(origen, orden, peso) ? inverso : orden;
}

function ordenarRecorrido<T extends Punto>(origen: Punto, paradas: T[]): T[] {
  if (paradas.length <= 2) return [...paradas];
  const tour: T[] = [];
  const restantes = [...paradas].sort((a, b) => kmLineaRecta(origen, b) - kmLineaRecta(origen, a));
  for (const p of restantes) {
    let mejor = 0;
    let mejorCosto = Infinity;
    for (let i = 0; i <= tour.length; i++) {
      const prev = i === 0 ? origen : tour[i - 1];
      const sig = i === tour.length ? origen : tour[i];
      const costo = kmLineaRecta(prev, p) + kmLineaRecta(p, sig) - kmLineaRecta(prev, sig);
      if (costo < mejorCosto) {
        mejorCosto = costo;
        mejor = i;
      }
    }
    tour.splice(mejor, 0, p);
  }
  // 2-opt sobre el recorrido cerrado.
  const nodos: Punto[] = [origen, ...tour, origen];
  let mejora = true;
  while (mejora) {
    mejora = false;
    for (let i = 1; i < nodos.length - 2; i++) {
      for (let k = i + 1; k < nodos.length - 1; k++) {
        const antes = kmLineaRecta(nodos[i - 1], nodos[i]) + kmLineaRecta(nodos[k], nodos[k + 1]);
        const despues = kmLineaRecta(nodos[i - 1], nodos[k]) + kmLineaRecta(nodos[i], nodos[k + 1]);
        if (despues < antes - 1e-9) {
          const tramo = nodos.slice(i, k + 1).reverse();
          nodos.splice(i, tramo.length, ...tramo);
          mejora = true;
        }
      }
    }
  }
  return nodos.slice(1, -1) as T[];
}

// ----------------------------------------------------------- algoritmo

export function planificarRutas(
  origen: Punto,
  recintos: Recinto[],
  paquetes: Paquete[],
  flota: Vehiculo[],
  opciones: OpcionesRuteo = {},
): ResultadoRuteo {
  const c: Config = { ...DEFECTO, ...opciones };
  const advertencias: string[] = [];
  const porId = new Map(recintos.map((r) => [r.id, r]));
  const sinRuta: ResultadoRuteo['sinRuta'] = [];

  // Pendientes por recinto, paquetes grandes primero (se acomodan mejor).
  const pendientes = new Map<number, Paquete[]>();
  for (const p of paquetes) {
    if (!porId.has(p.recintoId)) {
      sinRuta.push({ notarioId: p.notarioId, motivo: 'Su recinto no tiene coordenadas' });
      continue;
    }
    const lista = pendientes.get(p.recintoId) ?? [];
    lista.push(p);
    pendientes.set(p.recintoId, lista);
  }
  for (const lista of pendientes.values()) lista.sort((a, b) => b.maletas - a.maletas);

  // Paquetes que no entran en ningún vehículo de la flota (ni vacío).
  for (const [rid, lista] of pendientes) {
    const quedan = lista.filter((p) => flota.some((v) => cabe(v, 1, p.maletas, c)));
    for (const p of lista) {
      if (!quedan.includes(p)) {
        sinRuta.push({ notarioId: p.notarioId, motivo: `Sus ${p.maletas} maletas no entran en ningún vehículo` });
      }
    }
    if (quedan.length) pendientes.set(rid, quedan);
    else pendientes.delete(rid);
  }

  const disponibles = [...flota].sort((a, b) => tamano(a, c) - tamano(b, c));
  const kmOrigen = (r: Recinto) => kmLineaRecta(origen, r) * c.factorVial;
  const rutas: RutaPlan[] = [];

  while (pendientes.size && disponibles.length) {
    // 1. Semilla: el recinto pendiente más lejano.
    let semilla: Recinto | null = null;
    for (const rid of pendientes.keys()) {
      const r = porId.get(rid)!;
      if (!semilla || kmOrigen(r) > kmOrigen(semilla)) semilla = r;
    }
    const s = semilla!;

    // 2. Demanda cercana y vehículo más chico que alcance.
    let nDem = 0;
    let mDem = 0;
    for (const [rid, lista] of pendientes) {
      if (kmLineaRecta(s, porId.get(rid)!) <= c.radioDemandaKm) {
        nDem += lista.length;
        mDem += lista.reduce((t, p) => t + p.maletas, 0);
      }
    }
    let idxVehiculo = disponibles.findIndex((v) => cabe(v, nDem, mDem, c));
    if (idxVehiculo < 0) idxVehiculo = disponibles.length - 1;
    // Debe llevar al menos un paquete de la semilla.
    const minSemilla = Math.min(...pendientes.get(s.id)!.map((p) => p.maletas));
    if (!cabe(disponibles[idxVehiculo], 1, minSemilla, c)) {
      const alt = disponibles.findIndex((v) => cabe(v, 1, minSemilla, c));
      if (alt < 0) {
        for (const p of pendientes.get(s.id)!) {
          sinRuta.push({ notarioId: p.notarioId, motivo: 'Ningún vehículo disponible lleva sus maletas' });
        }
        pendientes.delete(s.id);
        continue;
      }
      idxVehiculo = alt;
    }
    const vehiculo = disponibles[idxVehiculo];

    // 3. Llenado por menor desvío.
    const paradas: Array<Recinto & { paquetes: Paquete[] }> = [];
    let n = 0;
    let m = 0;
    const tomar = (r: Recinto): boolean => {
      const lista = pendientes.get(r.id)!;
      const llevados: Paquete[] = [];
      for (const p of [...lista]) {
        if (cabe(vehiculo, n + 1, m + p.maletas, c)) {
          llevados.push(p);
          n += 1;
          m += p.maletas;
        }
      }
      if (!llevados.length) return false;
      const resto = lista.filter((p) => !llevados.includes(p));
      if (resto.length) pendientes.set(r.id, resto);
      else pendientes.delete(r.id);
      const existente = paradas.find((x) => x.id === r.id);
      if (existente) existente.paquetes.push(...llevados);
      else paradas.push({ ...r, paquetes: llevados });
      return true;
    };
    tomar(s);

    for (;;) {
      let mejor: Recinto | null = null;
      let mejorCosto = Infinity;
      const recorrido: Punto[] = [origen, ...paradas, origen];
      for (const [rid, lista] of pendientes) {
        if (!lista.some((p) => cabe(vehiculo, n + 1, m + p.maletas, c))) continue;
        const r = porId.get(rid)!;
        let costo = Infinity;
        for (let i = 0; i < recorrido.length - 1; i++) {
          const d = kmLineaRecta(recorrido[i], r) + kmLineaRecta(r, recorrido[i + 1]) - kmLineaRecta(recorrido[i], recorrido[i + 1]);
          if (d < costo) costo = d;
        }
        if (costo < mejorCosto) {
          mejorCosto = costo;
          mejor = r;
        }
      }
      if (!mejor || mejorCosto * c.factorVial > c.desvioMaxKm) break;
      tomar(mejor);
    }

    // 4. Vehículo más chico que aún lleve la carga.
    disponibles.splice(idxVehiculo, 1);
    let usado = vehiculo;
    const menor = disponibles.findIndex((v) => tamano(v, c) < tamano(vehiculo, c) && cabe(v, n, m, c));
    if (menor >= 0) {
      usado = disponibles[menor];
      disponibles.splice(menor, 1, vehiculo);
      disponibles.sort((a, b) => tamano(a, c) - tamano(b, c));
    }

    const orden = ordenarParadas(origen, paradas, (p) => p.paquetes.length);
    const distanciaKm = largoRecorrido(origen, orden, c.factorVial);
    rutas.push({
      vehiculoId: usado.id,
      paradas: orden.map((p) => ({
        recintoId: p.id,
        notarios: p.paquetes.map((x) => x.notarioId),
        maletas: p.paquetes.reduce((t, x) => t + x.maletas, 0),
      })),
      notarios: n,
      maletas: m,
      distanciaKm: Math.round(distanciaKm * 10) / 10,
      duracionMin: Math.round((distanciaKm / c.velocidadKmh) * 60),
    });
  }

  // 5. Segunda pasada: si se acabaron los vehículos, los notarios que quedan
  //    van a la ruta con espacio que menos se desvíe (sin tope de desvío).
  if (pendientes.size) {
    const flotaPorId = new Map(flota.map((v) => [v.id, v]));
    const restantes = [...pendientes.values()].flat().sort((a, b) => b.maletas - a.maletas);
    for (const p of restantes) {
      const r = porId.get(p.recintoId)!;
      let mejor: RutaPlan | null = null;
      let mejorCosto = Infinity;
      for (const ruta of rutas) {
        if (!cabe(flotaPorId.get(ruta.vehiculoId)!, ruta.notarios + 1, ruta.maletas + p.maletas, c)) continue;
        let costo = Infinity;
        if (ruta.paradas.some((x) => x.recintoId === p.recintoId)) costo = 0;
        else {
          const recorrido: Punto[] = [origen, ...ruta.paradas.map((x) => porId.get(x.recintoId)!), origen];
          for (let i = 0; i < recorrido.length - 1; i++) {
            const d = kmLineaRecta(recorrido[i], r) + kmLineaRecta(r, recorrido[i + 1]) - kmLineaRecta(recorrido[i], recorrido[i + 1]);
            if (d < costo) costo = d;
          }
        }
        if (costo < mejorCosto) {
          mejorCosto = costo;
          mejor = ruta;
        }
      }
      if (!mejor) continue;
      const lista = pendientes.get(p.recintoId)!.filter((x) => x !== p);
      if (lista.length) pendientes.set(p.recintoId, lista);
      else pendientes.delete(p.recintoId);
      const parada = mejor.paradas.find((x) => x.recintoId === p.recintoId);
      if (parada) {
        parada.notarios.push(p.notarioId);
        parada.maletas += p.maletas;
      } else {
        mejor.paradas.push({ recintoId: p.recintoId, notarios: [p.notarioId], maletas: p.maletas });
        const orden = ordenarParadas(
          origen,
          mejor.paradas.map((x) => ({ ...x, ...porId.get(x.recintoId)! })),
          (x) => x.notarios.length,
        );
        mejor.paradas = orden.map((x) => ({ recintoId: x.recintoId, notarios: x.notarios, maletas: x.maletas }));
        const km = largoRecorrido(origen, orden, c.factorVial);
        mejor.distanciaKm = Math.round(km * 10) / 10;
        mejor.duracionMin = Math.round((km / c.velocidadKmh) * 60);
      }
      mejor.notarios += 1;
      mejor.maletas += p.maletas;
    }
  }

  if (pendientes.size) {
    let total = 0;
    for (const lista of pendientes.values()) {
      for (const p of lista) {
        sinRuta.push({ notarioId: p.notarioId, motivo: 'No alcanzan los vehículos' });
        total++;
      }
    }
    advertencias.push(`Faltan vehículos: ${total} notarios (con sus maletas) quedaron sin ruta.`);
  }
  if (disponibles.length) {
    advertencias.push(`${disponibles.length} vehículos quedaron sin usar (disponibles como reserva).`);
  }
  return {
    rutas,
    sinRuta,
    vehiculosSinUso: disponibles.map((v) => v.id),
    advertencias,
  };
}
