/**
 * Modo demo del panel: todas las consultas se responden en el navegador con
 * datos de prueba y nada se escribe en el servidor. El simulacro mueve un
 * vehículo por cada ruta desde el CDL hasta sus recintos.
 *
 * Las rutas salen, si existen, de la última generación de rutas del sistema
 * (o de las rutas activas), con nombres de notarios inventados. Si no hay
 * ninguna, se arma un despliegue de prueba alrededor de Cochabamba.
 */

type LatLon = [number, number];

type Parada = { orden: number; nombre: string; lat: number; lon: number; idx: number };

type Bus = {
  /** chofer_id del celular de prueba (con forma de UUID). */
  id: string;
  rutaId: string;
  placa: string;
  vehiculo: string;
  notario: string;
  ci: string;
  circunscripcion: number | null;
  provincia: string | null;
  municipio: string | null;
  /** Trazado de ida: del CDL a la última parada. */
  via: LatLon[];
  /** Distancia acumulada (km) de cada punto de la vía. */
  acum: number[];
  paradas: Parada[];
  /** Retraso de salida (ms) y duración del viaje (ms) dentro del simulacro. */
  retraso: number;
  duracion: number;
  bateria: number;
  maletas: number;
};

type Escenario = { cdl: { nombre: string; lat: number; lon: number }; buses: Bus[]; origen: string };

const CLAVE = 'smre_demo';
const CLAVE_INICIO = 'smre_demo_inicio';
const CLAVE_CERRADAS = 'smre_demo_cerradas';
const PASO_MS = 1_000;
const MAX_BUSES = 40;

// ------------------------------------------------------------------ estado

export function demoActivo(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(CLAVE) === '1';
  } catch {
    return false;
  }
}

/** Entra o sale de la demo y recarga la página para que todo se vuelva a pedir. */
export function cambiarDemo(activar: boolean) {
  try {
    if (activar) {
      localStorage.setItem(CLAVE, '1');
      // Al entrar, el despliegue ya va por la mitad.
      sessionStorage.setItem(CLAVE_INICIO, String(Date.now() - 75_000));
    } else {
      localStorage.removeItem(CLAVE);
      sessionStorage.removeItem(CLAVE_INICIO);
      sessionStorage.removeItem(CLAVE_CERRADAS);
    }
  } catch {
    /* almacenamiento no disponible */
  }
  window.location.reload();
}

function inicio(): number {
  try {
    const v = Number(sessionStorage.getItem(CLAVE_INICIO));
    if (Number.isFinite(v) && v > 0) return v;
  } catch {
    /* sin almacenamiento */
  }
  const v = Date.now() - 75_000;
  try {
    sessionStorage.setItem(CLAVE_INICIO, String(v));
  } catch {
    /* sin almacenamiento */
  }
  return v;
}

/** «Probar las rutas»: todos vuelven al CDL y salen de nuevo, escalonados. */
export function iniciarSimulacro(): number {
  const v = Date.now();
  try {
    sessionStorage.setItem(CLAVE_INICIO, String(v));
    sessionStorage.removeItem(CLAVE_CERRADAS);
  } catch {
    /* sin almacenamiento */
  }
  return v;
}

/** Identifica la corrida actual: cambia con cada «Probar las rutas». */
export function corridaActual(): number {
  return inicio();
}

function cerradas(): Set<string> {
  try {
    return new Set(JSON.parse(sessionStorage.getItem(CLAVE_CERRADAS) || '[]'));
  } catch {
    return new Set();
  }
}
function cerrar(id: string) {
  const s = cerradas();
  s.add(id);
  try {
    sessionStorage.setItem(CLAVE_CERRADAS, JSON.stringify(Array.from(s)));
  } catch {
    /* sin almacenamiento */
  }
}

// --------------------------------------------------------------- geometría

function km(a: LatLon, b: LatLon): number {
  const r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r;
  const dLon = (b[1] - a[1]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

function acumulado(via: LatLon[]): number[] {
  const acum = [0];
  for (let i = 1; i < via.length; i++) acum.push(acum[i - 1] + km(via[i - 1], via[i]));
  return acum;
}

/** Punto a `d` km del inicio de la vía. */
function enDistancia(bus: Bus, d: number): { p: LatLon; i: number } {
  const { via, acum } = bus;
  if (d <= 0) return { p: via[0], i: 0 };
  const total = acum[acum.length - 1];
  if (d >= total) return { p: via[via.length - 1], i: via.length - 1 };
  let lo = 0;
  let hi = acum.length - 1;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (acum[m] <= d) lo = m;
    else hi = m;
  }
  const f = (d - acum[lo]) / Math.max(acum[hi] - acum[lo], 1e-9);
  return { p: [via[lo][0] + (via[hi][0] - via[lo][0]) * f, via[lo][1] + (via[hi][1] - via[lo][1]) * f], i: lo };
}

/** Avance (0–1) de un vehículo en el instante `t`. */
function avance(bus: Bus, t: number): number {
  const x = (t - inicio() - bus.retraso) / bus.duracion;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  // Velocidad pareja, con arranque y frenado cortos (5 % del viaje).
  const a = 0.05;
  if (x < a) return (x * x) / (2 * a * (1 - a));
  if (x > 1 - a) return 1 - ((1 - x) * (1 - x)) / (2 * a * (1 - a));
  return (x - a / 2) / (1 - a);
}

// ----------------------------------------------------------- datos de prueba

const NOMBRES = ['María', 'Juan', 'Rosa', 'Carlos', 'Ana', 'Luis', 'Elena', 'Jorge', 'Patricia', 'Miguel', 'Lucía', 'Fernando', 'Carmen', 'Raúl', 'Silvia', 'Óscar', 'Gabriela', 'Hugo', 'Verónica', 'Marco'];
const APELLIDOS = ['Quispe', 'Mamani', 'Rojas', 'Flores', 'Vargas', 'Choque', 'Gutiérrez', 'Torrez', 'Céspedes', 'Arce', 'Villarroel', 'Montaño', 'Zurita', 'Coca', 'Salazar', 'Herbas', 'Camacho', 'Soliz'];
const VEHICULOS = ['Minibús Toyota Hiace', 'Bus Nissan Civilian', 'Vagoneta Toyota Land Cruiser', 'Minibús Hyundai H1', 'Camioneta Toyota Hilux'];

function azar(semilla: number) {
  let s = semilla >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

function idDemo(i: number) {
  return `de000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`;
}

function armarBus(
  i: number,
  via: LatLon[],
  paradas: { nombre: string; lat: number; lon: number }[],
  zona: { circunscripcion: number | null; provincia: string | null; municipio: string | null },
): Bus | null {
  if (via.length < 2 || paradas.length === 0) return null;
  // Cada parada en el primer punto cercano de la vía, en orden: así la ida
  // termina en la última parada aunque la vía vuelva al CDL.
  let desde = 0;
  const ps: Parada[] = [];
  paradas.forEach((p, k) => {
    let mejor = desde;
    let dm = Infinity;
    for (let j = desde; j < via.length; j++) {
      const d = km(via[j], [p.lat, p.lon]);
      if (d < dm) {
        dm = d;
        mejor = j;
      }
    }
    desde = mejor;
    ps.push({ orden: k + 1, nombre: p.nombre, lat: p.lat, lon: p.lon, idx: mejor });
  });
  const ida = via.slice(0, Math.max(2, ps[ps.length - 1].idx + 1));
  const acum = acumulado(ida);
  const total = acum[acum.length - 1];
  const r = azar(i * 7919 + 13);
  const nombre = `${NOMBRES[Math.floor(r() * NOMBRES.length)]} ${APELLIDOS[Math.floor(r() * APELLIDOS.length)]} ${APELLIDOS[Math.floor(r() * APELLIDOS.length)]}`;
  const letras = String.fromCharCode(65 + Math.floor(r() * 26), 65 + Math.floor(r() * 26), 65 + Math.floor(r() * 26));
  return {
    id: idDemo(i),
    rutaId: `de100000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
    placa: `${1000 + Math.floor(r() * 8999)}${letras}`,
    vehiculo: VEHICULOS[i % VEHICULOS.length],
    notario: nombre,
    ci: String(3_000_000 + Math.floor(r() * 6_000_000)),
    ...zona,
    via: ida,
    acum,
    paradas: ps,
    // Salen del CDL uno tras otro y tardan según la distancia (40 s – 2 min).
    retraso: i * 3_500 + Math.floor(r() * 2_000),
    duracion: Math.min(120_000, Math.max(40_000, total * 6_000)),
    bateria: 35 + Math.floor(r() * 60),
    maletas: paradas.length * (2 + Math.floor(r() * 4)),
  };
}

/** Despliegue de prueba alrededor del CDL de Cochabamba (sin datos del servidor). */
function escenarioSintetico(): Escenario {
  const cdl = { nombre: 'CDL Cochabamba (demo)', lat: -17.3935, lon: -66.157 };
  const zonas = [
    { circunscripcion: 25, provincia: 'Cercado', municipio: 'Cochabamba' },
    { circunscripcion: 26, provincia: 'Cercado', municipio: 'Cochabamba' },
    { circunscripcion: 27, provincia: 'Quillacollo', municipio: 'Quillacollo' },
    { circunscripcion: 28, provincia: 'Chapare', municipio: 'Sacaba' },
  ];
  const buses: Bus[] = [];
  for (let i = 0; i < 14; i++) {
    const r = azar(i * 104729 + 7);
    const ang = (i / 14) * 2 * Math.PI + r() * 0.3;
    const dist = 0.03 + r() * 0.06;
    // Vía en escalones (como cuadras), con un leve ruido.
    const via: LatLon[] = [[cdl.lat, cdl.lon]];
    const paradas: { nombre: string; lat: number; lon: number }[] = [];
    let [la, lo] = [cdl.lat, cdl.lon];
    const pasos = 10;
    for (let k = 1; k <= pasos; k++) {
      const objetivo: LatLon = [cdl.lat + Math.sin(ang) * dist * (k / pasos), cdl.lon + Math.cos(ang) * dist * (k / pasos)];
      if (k % 2) {
        la = objetivo[0];
        via.push([la, lo]);
        lo = objetivo[1];
      } else {
        lo = objetivo[1];
        via.push([la, lo]);
        la = objetivo[0];
      }
      via.push([la + (r() - 0.5) * 0.0006, lo + (r() - 0.5) * 0.0006]);
      if (k === 6 || k === pasos) paradas.push({ nombre: `U.E. Demo ${i + 1}${k === 6 ? 'A' : 'B'}`, lat: via[via.length - 1][0], lon: via[via.length - 1][1] });
    }
    const b = armarBus(i, via, paradas, zonas[i % zonas.length]);
    if (b) buses.push(b);
  }
  return { cdl, buses, origen: 'Despliegue de prueba en Cochabamba' };
}

type FetchReal = (path: string) => Promise<Response>;

async function json(real: FetchReal, path: string): Promise<any> {
  try {
    const r = await real(path);
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

/** Rutas de la última generación de rutas (todos los vehículos de un CDL). */
async function desdeRuteo(real: FetchReal): Promise<Escenario | null> {
  const lotes = await json(real, '/ruteo/lotes');
  if (!Array.isArray(lotes)) return null;
  for (const l of lotes.slice(0, 4)) {
    const lote = await json(real, `/ruteo/lotes/${l.id}`);
    if (!lote?.cdl || !Array.isArray(lote.rutas) || lote.rutas.length === 0) continue;
    const geo = (await json(real, `/ruteo/lotes/${l.id}/geometrias`)) ?? {};
    const buses: Bus[] = [];
    lote.rutas.slice(0, MAX_BUSES).forEach((r: any) => {
      const paradas = (r.paradas ?? [])
        .filter((p: any) => p.recinto && Number.isFinite(p.recinto.lat) && Number.isFinite(p.recinto.lon))
        .map((p: any) => ({ nombre: p.recinto.nombre, lat: p.recinto.lat, lon: p.recinto.lon, municipio: p.recinto.municipio }));
      if (paradas.length === 0) return;
      const via: LatLon[] = geo[String(r.vehiculoId)] ?? [[lote.cdl.lat, lote.cdl.lon], ...paradas.map((p: any) => [p.lat, p.lon] as LatLon)];
      const b = armarBus(buses.length, via, paradas, { circunscripcion: null, provincia: null, municipio: paradas[0].municipio ?? null });
      if (b) buses.push(b);
    });
    if (buses.length > 0) return { cdl: { nombre: lote.cdl.nombre ?? 'CDL', lat: lote.cdl.lat, lon: lote.cdl.lon }, buses, origen: `Rutas generadas desde ${lote.cdl.nombre ?? 'el CDL'}` };
  }
  return null;
}

/** Rutas activas del despliegue (si no hay generación de rutas). */
async function desdeRutasActivas(real: FetchReal): Promise<Escenario | null> {
  const d = await json(real, '/despliegue/rutas-mapa?todas=1');
  const rutas = Array.isArray(d?.rutas) ? d.rutas : [];
  const zonas = new Map<string, any>();
  for (const z of Array.isArray(d?.zonas) ? d.zonas : []) if (z.municipio) zonas.set(z.municipio, z);
  const buses: Bus[] = [];
  rutas.slice(0, MAX_BUSES).forEach((r: any) => {
    if (!Array.isArray(r.geometria) || r.geometria.length < 2) return;
    const paradas = (r.paradas ?? []).map((p: any) => ({ nombre: p.nombre, lat: p.latitud, lon: p.longitud, municipio: p.municipio }));
    const z = zonas.get(paradas[0]?.municipio) ?? { circunscripcion: null, provincia: null, municipio: paradas[0]?.municipio ?? null };
    const b = armarBus(buses.length, r.geometria, paradas, z);
    if (b) buses.push(b);
  });
  if (buses.length < 3) return null;
  const o = buses[0].via[0];
  return { cdl: { nombre: 'CDL', lat: o[0], lon: o[1] }, buses, origen: 'Rutas activas del despliegue' };
}

let escenario: Promise<Escenario> | null = null;

function obtenerEscenario(real: FetchReal): Promise<Escenario> {
  if (!escenario) {
    escenario = (async () => (await desdeRuteo(real)) ?? (await desdeRutasActivas(real)) ?? escenarioSintetico())();
  }
  return escenario;
}

// ------------------------------------------------------------ simulación

type PuntoDemo = {
  id: string;
  event_id: string;
  chofer_id: string;
  ruta_id: string;
  latitud: number;
  longitud: number;
  velocidad_kmh: number;
  timestamp_evento: string;
};

function velocidad(bus: Bus, k: number): number {
  return Math.round(28 + 14 * Math.abs(Math.sin(k * 0.7 + bus.retraso)));
}

/** Puntos GPS de un vehículo, cada 2 s, desde su salida hasta `t`. */
function puntosBus(bus: Bus, t: number): PuntoDemo[] {
  const ini = inicio();
  const salida = ini + bus.retraso;
  const fin = Math.min(t, salida + bus.duracion);
  const total = bus.acum[bus.acum.length - 1];
  const sal: PuntoDemo[] = [];
  // En el CDL: un punto antes de salir para que se vea estacionado.
  for (let ts = Math.min(salida, t), k = 0; ts <= fin || k === 0; ts += PASO_MS, k++) {
    const { p } = enDistancia(bus, avance(bus, ts) * total);
    const quieto = ts < salida + 1 || ts >= salida + bus.duracion;
    sal.push({
      id: `${ini}-${bus.id}-${k}`,
      event_id: `${ini}-${bus.id}-${k}`,
      chofer_id: bus.id,
      ruta_id: bus.rutaId,
      latitud: p[0],
      longitud: p[1],
      velocidad_kmh: quieto ? 0 : velocidad(bus, k),
      timestamp_evento: new Date(ts).toISOString(),
    });
    if (ts >= fin) break;
  }
  if (t >= salida + bus.duracion) {
    const ult = bus.via[bus.via.length - 1];
    const k = sal.length;
    sal.push({ ...sal[sal.length - 1], id: `${ini}-${bus.id}-${k}`, event_id: `${ini}-${bus.id}-${k}`, latitud: ult[0], longitud: ult[1], velocidad_kmh: 0 });
  }
  return sal;
}

export type EstadoSimulacro = { total: number; enCdl: number; enCamino: number; llegaron: number; origen: string };

/** Puntos de todos los vehículos hasta ahora (para el mapa en vivo). */
export async function puntosDemo(real: FetchReal): Promise<{ puntos: PuntoDemo[]; estado: EstadoSimulacro }> {
  const e = await obtenerEscenario(real);
  const t = Date.now();
  const puntos = e.buses.flatMap((b) => puntosBus(b, t));
  let enCdl = 0;
  let llegaron = 0;
  for (const b of e.buses) {
    const a = avance(b, t);
    if (a <= 0) enCdl++;
    else if (a >= 1) llegaron++;
  }
  return { puntos, estado: { total: e.buses.length, enCdl, enCamino: e.buses.length - enCdl - llegaron, llegaron, origen: e.origen } };
}

function rutaMapa(b: Bus) {
  return {
    id: b.rutaId,
    codigo: `R-${b.placa}`,
    estado: 'en_curso',
    placa: b.placa,
    vehiculo: b.vehiculo,
    geometria: b.via,
    paradas: b.paradas.map((p) => ({ orden: p.orden, nombre: p.nombre, codigo: `D-${p.orden}`, latitud: p.lat, longitud: p.lon, municipio: b.municipio })),
    notarios: [{ choferId: b.id, nombre: b.notario, recinto: b.paradas[b.paradas.length - 1].nombre }],
  };
}

function zonaDe(b: Bus) {
  return { circunscripcion: b.circunscripcion, provincia: b.provincia, municipio: b.municipio };
}

/** Alertas de prueba: aparecen a medida que avanza el simulacro. */
function alertas(e: Escenario, t: number) {
  const tipos: [string, string, (b: Bus) => string, number][] = [
    ['fuera_de_ruta', 'alta', () => 'A 140 m de su ruta asignada', 0.35],
    ['bateria_baja', 'media', (b) => `Batería al ${Math.min(b.bateria, 14)} %`, 0.5],
    ['parada_prolongada', 'media', () => 'Detenido 6 min fuera de un recinto', 0.6],
    ['exceso_velocidad', 'baja', () => '72 km/h en zona urbana', 0.25],
    ['sin_conexion', 'alta', () => 'Sin señal hace 5 min', 0.7],
  ];
  const cerr = cerradas();
  const ini = inicio();
  const lista: any[] = [];
  e.buses.forEach((b, i) => {
    if (i % 3 !== 1) return;
    const [tipo, severidad, msg, en] = tipos[Math.floor(i / 3) % tipos.length];
    // Momento en que el vehículo pasa por esa fracción del viaje.
    const momento = ini + b.retraso + b.duracion * en;
    if (momento > t) return;
    const id = `${ini}-${i}`;
    lista.push({
      id,
      tipo,
      severidad,
      estado: cerr.has(id) ? 'cerrada' : 'abierta',
      chofer_id: b.id,
      mensaje: msg(b),
      creada_en: new Date(momento).toISOString(),
      resuelta_en: cerr.has(id) ? new Date(t).toISOString() : null,
      notario: b.notario,
      recinto: b.paradas[b.paradas.length - 1].nombre,
      ...zonaDe(b),
      dispositivo: 'Celular de prueba',
      imei_ultimos: b.id.slice(-4),
      placa: b.placa,
    });
  });
  return lista.sort((a, b) => b.creada_en.localeCompare(a.creada_en));
}

function posiciones(e: Escenario, t: number) {
  const al = alertas(e, t).filter((a) => a.estado === 'abierta');
  const notarios = e.buses.map((b) => {
    const a = avance(b, t);
    const { p } = enDistancia(b, a * b.acum[b.acum.length - 1]);
    const alertasBus = al.filter((x) => x.chofer_id === b.id);
    return {
      choferId: b.id,
      notarioId: b.id,
      nombre: b.notario,
      ci: b.ci,
      estado: a >= 1 ? 'en_recinto' : a > 0 ? 'en_viaje' : 'asignado',
      provincia: b.provincia,
      circunscripcion: b.circunscripcion,
      recinto: b.paradas[b.paradas.length - 1].nombre,
      rutaId: b.rutaId,
      placa: b.placa,
      vehiculo: b.vehiculo,
      lat: p[0],
      lon: p[1],
      velocidadKmh: a > 0 && a < 1 ? velocidad(b, Math.floor(t / PASO_MS)) : 0,
      bateria: b.bateria,
      ts: new Date(t).toISOString(),
      maletas: b.maletas,
      maletasEnCamino: a > 0 && a < 1 ? b.maletas : 0,
      enViaje: a > 0 && a < 1,
      sinSenal: alertasBus.some((x) => x.tipo === 'sin_conexion'),
      separado: false,
      fueraDeRuta: alertasBus.some((x) => x.tipo === 'fuera_de_ruta'),
      distanciaGrupoKm: 0,
      distanciaRutaKm: alertasBus.some((x) => x.tipo === 'fuera_de_ruta') ? 0.14 : 0,
    };
  });
  const enViaje = notarios.filter((n) => n.enViaje).length;
  const maletas: Record<string, number> = { en_custodia: 0, en_camino: 0, en_recinto: 0 };
  notarios.forEach((n, i) => {
    const m = e.buses[i].maletas;
    if (n.estado === 'asignado') maletas.en_custodia += m;
    else if (n.enViaje) maletas.en_camino += m;
    else maletas.en_recinto += m;
  });
  return {
    umbrales: { separacionKm: 0.3, fueraDeRutaKm: 0.1, sinSenalMin: 5 },
    resumen: {
      conPosicion: notarios.length,
      enViaje,
      sinSenal: notarios.filter((n) => n.sinSenal).length,
      separados: 0,
      fueraDeRuta: notarios.filter((n) => n.fueraDeRuta).length,
      vehiculosEnRuta: enViaje,
      maletas,
    },
    notarios,
    vehiculos: notarios.map((n) => ({
      rutaId: n.rutaId,
      placa: n.placa,
      vehiculo: n.vehiculo,
      lat: n.lat,
      lon: n.lon,
      notarios: 1,
      maletas: n.maletas,
      velocidadKmh: n.velocidadKmh,
      alertas: al.filter((x) => x.chofer_id === n.choferId).length,
    })),
  };
}

function cronologia(e: Escenario, b: Bus, t: number, fecha: string) {
  const pts = puntosBus(b, t);
  const recorrido = pts.map((p) => [p.latitud, p.longitud, Date.parse(p.timestamp_evento)] as [number, number, number]);
  const ini = recorrido[0]?.[2] ?? t;
  const salida = inicio() + b.retraso;
  const llegada = salida + b.duracion;
  const a = avance(b, t);
  const distanciaKm = Number((a * b.acum[b.acum.length - 1]).toFixed(2));
  const segmentos: any[] = [
    { tipo: 'parada', inicio: ini, fin: Math.max(ini, Math.min(salida, t)), lat: e.cdl.lat, lon: e.cdl.lon, puntos: 1, lugar: e.cdl.nombre, lugarTipo: 'cdl', cerca: null },
  ];
  if (a > 0) {
    const fin = Math.min(t, llegada);
    const min = (fin - salida) / 60_000;
    segmentos.push({ tipo: 'trayecto', inicio: salida, fin, distanciaKm, velocidadMaxKmh: 42, velocidadPromKmh: Math.round(distanciaKm / Math.max(min / 60, 1e-6)), modo: 'vehiculo' });
  }
  if (a >= 1) {
    const u = b.paradas[b.paradas.length - 1];
    segmentos.push({ tipo: 'parada', inicio: llegada, fin: Math.max(llegada, t), lat: u.lat, lon: u.lon, puntos: 1, lugar: u.nombre, lugarTipo: 'recinto', cerca: null });
  }
  const eventos = [{ clase: 'notario', tipo: 'inicio_recorrido', detalle: null, referencia: null, ts: salida, segmento: 0 }];
  if (a > 0) eventos.push({ clase: 'maleta', tipo: 'en_camino', detalle: `${b.maletas} maletas`, referencia: null, ts: salida, segmento: 1 });
  if (a >= 1) eventos.push({ clase: 'maleta', tipo: 'llegada_recinto', detalle: `${b.maletas} maletas`, referencia: null, ts: llegada, segmento: 2 });
  return {
    fecha,
    persona: { nombre: b.notario, ci: b.ci, recinto: b.paradas[b.paradas.length - 1].nombre },
    resumen: {
      distanciaKm,
      enMovimientoMin: Math.round(Math.max(0, Math.min(t, llegada) - salida) / 60_000),
      detenidoMin: 0,
      paradas: segmentos.filter((s) => s.tipo === 'parada').length,
      trayectos: segmentos.filter((s) => s.tipo === 'trayecto').length,
      puntos: recorrido.length,
      inicio: ini,
      fin: recorrido[recorrido.length - 1]?.[2] ?? t,
    },
    segmentos,
    eventos: eventos.filter((x) => x.ts <= t),
    recorrido,
  };
}

// --------------------------------------------------------------- respuestas

function responder(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Respuesta de demo para una consulta del panel. Nada llega al servidor salvo el perfil. */
export async function respuestaDemo(path: string, init: RequestInit, real: FetchReal): Promise<Response> {
  const metodo = (init.method || 'GET').toUpperCase();
  const [ruta, qs] = path.split('?');
  const q = new URLSearchParams(qs || '');

  // El perfil es el del usuario real (nombre y permisos en el menú).
  if (ruta === '/auth/perfil') return real(path);

  const cierre = ruta.match(/^\/alertas\/([^/]+)\/cerrar$/);
  if (cierre) {
    cerrar(decodeURIComponent(cierre[1]));
    return responder({ id: cierre[1], estado: 'cerrada' });
  }
  if (metodo !== 'GET') return responder({ ok: true, demo: true, mensaje: 'Modo demo: no se guardó nada.' });

  const e = await obtenerEscenario(real);
  const t = Date.now();

  if (ruta === '/gps/historial') {
    const chofer = q.get('chofer_id') || q.get('choferId');
    const buses = chofer ? e.buses.filter((b) => b.id === chofer) : e.buses;
    return responder(buses.flatMap((b) => puntosBus(b, t)));
  }

  if (ruta === '/despliegue/rutas-mapa') {
    const circ = q.get('circunscripcion');
    const prov = q.get('provincia');
    const mun = q.get('municipio');
    const id = q.get('ruta');
    const zonas = new Map<string, unknown>();
    e.buses.forEach((b) => zonas.set(`${b.circunscripcion}|${b.provincia}|${b.municipio}`, zonaDe(b)));
    const hayFiltro = !!(circ || prov || mun || id);
    const rutas = !hayFiltro && q.get('todas') !== '1'
      ? []
      : e.buses.filter(
          (b) =>
            (!id || b.rutaId === id) &&
            (!circ || String(b.circunscripcion) === circ) &&
            (!prov || b.provincia === prov) &&
            (!mun || b.municipio === mun),
        );
    return responder({ zonas: Array.from(zonas.values()), rutas: rutas.map(rutaMapa) });
  }

  if (ruta === '/alertas') {
    const est = q.get('estado');
    const circ = q.get('circunscripcion');
    const prov = q.get('provincia');
    const mun = q.get('municipio');
    const lim = Number(q.get('limite')) || 200;
    return responder(
      alertas(e, t)
        .filter(
          (a) =>
            (!est || a.estado === est) &&
            (!circ || String(a.circunscripcion) === circ) &&
            (!prov || a.provincia === prov) &&
            (!mun || a.municipio === mun),
        )
        .slice(0, lim),
    );
  }

  if (ruta === '/despliegue/posiciones') return responder(posiciones(e, t));

  if (ruta === '/demo/estado') return responder({ corrida: inicio(), ...(await puntosDemo(real)).estado });

  if (ruta === '/timeline/dispositivos') {
    return responder({ dispositivos: e.buses.map((b) => ({ chofer_id: b.id, nombre: b.notario, ci: b.ci, placa: b.placa, puntos: puntosBus(b, t).length })) });
  }
  const tl = ruta.match(/^\/timeline\/([^/]+)$/);
  if (tl) {
    const b = e.buses.find((x) => x.id === tl[1]);
    if (!b) return responder({ message: 'Sin datos de ese celular en la demo.' }, 404);
    return responder(cronologia(e, b, t, q.get('fecha') || new Date(t).toISOString().slice(0, 10)));
  }

  return responder({ message: 'Esta sección todavía no tiene datos de demostración.' }, 503);
}
