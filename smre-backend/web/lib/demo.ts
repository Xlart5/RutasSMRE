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

type Parada = { orden: number; nombre: string; lat: number; lon: number; idx: number; codigo?: string; mesas?: number };

type Cdl = { nombre: string; lat: number; lon: number };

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
  /** CDL de salida (si hay varios). */
  cdl?: Cdl;
};

type NotarioDemo = {
  id: string;
  nombres: string;
  apellidos: string;
  ci: string;
  telefono: string;
  bus: Bus;
  parada: Parada;
  /** Fracción del viaje en que el vehículo llega a su recinto. */
  frac: number;
  domicilio: LatLon;
  mesas: number[];
};

/** `orden`: posición de la maleta en la fila de despacho de su vehículo. */
type MaletaDemo = { id: string; codigo: string; mesa: number; notario: NotarioDemo; orden: number };

type Chofer = { nombre: string; ci: string; telefono: string; licencia: string };

type Base = { cdl: { nombre: string; lat: number; lon: number }; buses: Bus[]; origen: string };

type Escenario = {
  cdl: { nombre: string; lat: number; lon: number };
  buses: Bus[];
  origen: string;
  notarios: NotarioDemo[];
  maletas: MaletaDemo[];
  choferes: Map<string, Chofer>;
};

const CLAVE = 'smre_demo';
const CLAVE_INICIO = 'smre_demo_inicio';
const CLAVE_CERRADAS = 'smre_demo_cerradas';
const PASO_MS = 1_000;
const MAX_BUSES = 60;
/** Recintos de prueba por municipio y mesas que lleva cada notario (como la asignación real). */
const RECINTOS_POR_MUNICIPIO = 4;
const MAX_MESAS_POR_NOTARIO = 6;
/** Tiempo que la línea del CDL tarda en entregar las maletas de un vehículo. */
const DESPACHO_MS = 20_000;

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

/**
 * «Reiniciar demo»: vuelve al principio de la jornada (todos en el CDL, sin
 * alertas cerradas) y recarga la página para que cada vista se pida de nuevo.
 */
export function reiniciarDemo() {
  try {
    localStorage.setItem(CLAVE, '1');
    sessionStorage.setItem(CLAVE_INICIO, String(Date.now()));
    sessionStorage.removeItem(CLAVE_CERRADAS);
  } catch {
    /* almacenamiento no disponible */
  }
  window.location.reload();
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
  paradas: { nombre: string; lat: number; lon: number; codigo?: string; mesas?: number }[],
  zona: { circunscripcion: number | null; provincia: string | null; municipio: string | null },
  extra: { vehiculo?: string; cdl?: Cdl } = {},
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
    ps.push({ orden: k + 1, nombre: p.nombre, lat: p.lat, lon: p.lon, idx: mejor, codigo: p.codigo, mesas: p.mesas });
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
    vehiculo: extra.vehiculo ?? VEHICULOS[i % VEHICULOS.length],
    cdl: extra.cdl,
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
function escenarioSintetico(): Base {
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
async function desdeRuteo(real: FetchReal): Promise<Base | null> {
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
async function desdeRutasActivas(real: FetchReal): Promise<Base | null> {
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

const cdlDe = (e: Base, b: Bus): Cdl => b.cdl ?? e.cdl;

/** Vehículo según cuántos notarios lleva. */
function vehiculoPara(notarios: number): string {
  if (notarios <= 4) return 'Camioneta Toyota Hilux';
  if (notarios <= 7) return 'Vagoneta Toyota Land Cruiser';
  if (notarios <= 11) return 'Minibús Hyundai H1';
  if (notarios <= 14) return 'Minibús Toyota Hiace';
  return 'Bus Nissan Civilian';
}

const notariosPara = (mesas: number) => Math.max(1, Math.ceil(mesas / MAX_MESAS_POR_NOTARIO));

/**
 * Despliegue de prueba con el catálogo real: hasta 4 recintos por municipio,
 * cada uno con los notarios que necesita según sus mesas (6 mesas por
 * notario como máximo). Cada municipio sale del CDL más cercano en uno o
 * más vehículos, y el trazado va por calles (OSRM del servidor).
 */
async function desdeCatalogo(real: FetchReal): Promise<Base | null> {
  const cdlsCrudos = await json(real, '/maletas/cdl');
  const cdls: Cdl[] = (Array.isArray(cdlsCrudos) ? cdlsCrudos : [])
    .filter((c: any) => Number.isFinite(c.latitud) && Number.isFinite(c.longitud))
    .map((c: any) => ({ nombre: c.nombre, lat: c.latitud, lon: c.longitud }));
  if (cdls.length === 0) return null;

  const recintos: any[] = [];
  for (let pagina = 1; pagina <= 10; pagina++) {
    const d = await json(real, `/recintos?limit=200&page=${pagina}`);
    if (!Array.isArray(d?.items)) break;
    recintos.push(...d.items);
    if (recintos.length >= (d.total ?? 0) || d.items.length === 0) break;
  }
  const validos = recintos.filter(
    (r) => r.latitud != null && r.longitud != null && Number.isFinite(Number(r.latitud)) && r.estado_verificacion !== 'depurado',
  );
  if (validos.length === 0) return null;

  // Recintos por municipio: hasta 4, repartidos entre grandes y chicos.
  const porMunicipio = new Map<string, any[]>();
  for (const r of validos) {
    const k = `${r.provincia ?? ''}|${r.municipio ?? 'Sin municipio'}`;
    if (!porMunicipio.has(k)) porMunicipio.set(k, []);
    porMunicipio.get(k)!.push(r);
  }
  type Plan = { cdl: Cdl; zona: any; paradas: { nombre: string; lat: number; lon: number; codigo: string; mesas: number }[]; notarios: number };
  const planes: Plan[] = [];
  Array.from(porMunicipio.values()).forEach((lista) => {
    lista.sort((a, b) => (Number(b.num_mesas) || 0) - (Number(a.num_mesas) || 0));
    const n = Math.min(RECINTOS_POR_MUNICIPIO, lista.length);
    const elegidos = Array.from({ length: n }, (_, k) => lista[Math.floor((k * lista.length) / n)]);
    const paradas = elegidos.map((r) => ({
      nombre: r.nombre,
      codigo: r.codigo,
      lat: Number(r.latitud),
      lon: Number(r.longitud),
      mesas: Math.max(1, Number(r.num_mesas) || 1),
    }));
    const centro: LatLon = [paradas.reduce((s, p) => s + p.lat, 0) / n, paradas.reduce((s, p) => s + p.lon, 0) / n];
    const cdl = cdls.reduce((m, c) => (km([c.lat, c.lon], centro) < km([m.lat, m.lon], centro) ? c : m), cdls[0]);
    // Orden de visita: el más cercano primero.
    const orden: typeof paradas = [];
    let aqui: LatLon = [cdl.lat, cdl.lon];
    const resto = [...paradas];
    while (resto.length) {
      let j = 0;
      resto.forEach((p, k) => {
        if (km(aqui, [p.lat, p.lon]) < km(aqui, [resto[j].lat, resto[j].lon])) j = k;
      });
      const [p] = resto.splice(j, 1);
      orden.push(p);
      aqui = [p.lat, p.lon];
    }
    // Un vehículo lleva hasta 26 notarios; si son más, se reparten.
    const zona = { circunscripcion: elegidos[0].circunscripcion ?? null, provincia: elegidos[0].provincia ?? null, municipio: elegidos[0].municipio ?? null };
    let actual: Plan = { cdl, zona, paradas: [], notarios: 0 };
    for (const p of orden) {
      const k = notariosPara(p.mesas);
      if (actual.paradas.length && actual.notarios + k > 26) {
        planes.push(actual);
        actual = { cdl, zona, paradas: [], notarios: 0 };
      }
      actual.paradas.push(p);
      actual.notarios += k;
    }
    if (actual.paradas.length) planes.push(actual);
  });
  planes.sort((a, b) => km([a.cdl.lat, a.cdl.lon], [a.paradas[0].lat, a.paradas[0].lon]) - km([b.cdl.lat, b.cdl.lon], [b.paradas[0].lat, b.paradas[0].lon]));
  const usados = planes.slice(0, MAX_BUSES);

  // Trazado por calles, de a 6 consultas a la vez.
  const vias: (LatLon[] | null)[] = new Array(usados.length).fill(null);
  for (let i = 0; i < usados.length; i += 6) {
    await Promise.all(
      usados.slice(i, i + 6).map(async (pl, k) => {
        const puntos = [[pl.cdl.lat, pl.cdl.lon], ...pl.paradas.map((p) => [p.lat, p.lon])]
          .map(([a, b]) => `${a.toFixed(5)},${b.toFixed(5)}`)
          .join('|');
        const d = await json(real, `/rutas/trazado?puntos=${encodeURIComponent(puntos)}`);
        if (Array.isArray(d?.puntos) && d.puntos.length > 1) vias[i + k] = d.puntos;
      }),
    );
  }
  const buses: Bus[] = [];
  usados.forEach((pl, i) => {
    const via = vias[i] ?? [[pl.cdl.lat, pl.cdl.lon] as LatLon, ...pl.paradas.map((p) => [p.lat, p.lon] as LatLon)];
    const b = armarBus(buses.length, via, pl.paradas, pl.zona, { vehiculo: vehiculoPara(pl.notarios), cdl: pl.cdl });
    if (b) buses.push(b);
  });
  if (buses.length === 0) return null;
  const municipios = new Set(usados.map((p) => p.zona.municipio)).size;
  return { cdl: cdls[0], buses, origen: `${municipios} municipios con recintos reales` };
}

let escenario: Promise<Escenario> | null = null;

function obtenerEscenario(real: FetchReal): Promise<Escenario> {
  if (!escenario) {
    escenario = (async () => poblar((await desdeCatalogo(real)) ?? (await desdeRuteo(real)) ?? (await desdeRutasActivas(real)) ?? escenarioSintetico()))();
  }
  return escenario;
}

/**
 * Personas y maletas de prueba: 1–2 notarios por recinto de cada ruta (el
 * primero de cada vehículo lleva el celular que se ve en el mapa), 2–5
 * maletas por notario y un chofer por vehículo.
 */
function poblar(e: Base): Escenario {
  const notarios: NotarioDemo[] = [];
  const maletas: MaletaDemo[] = [];
  const choferes = new Map<string, Chofer>();
  let mesa = 1;
  let nNot = 0;
  e.buses.forEach((b, i) => {
    const r = azar(i * 31337 + 101);
    const total = b.acum[b.acum.length - 1] || 1;
    const nombre = () => NOMBRES[Math.floor(r() * NOMBRES.length)];
    const apellido = () => APELLIDOS[Math.floor(r() * APELLIDOS.length)];
    choferes.set(b.id, {
      nombre: `${nombre()} ${apellido()} ${apellido()}`,
      ci: String(2_000_000 + Math.floor(r() * 7_000_000)),
      telefono: `7${Math.floor(1_000_000 + r() * 8_999_999)}`,
      licencia: `B-${Math.floor(100_000 + r() * 899_999)}`,
    });
    let cuenta = 0;
    b.paradas.forEach((p, k) => {
      // Con mesas reales: los notarios que necesita el recinto (6 mesas cada
      // uno como máximo), repartiendo las mesas como la asignación.
      const cuantos = p.mesas ? notariosPara(p.mesas) : k === 0 || r() < 0.5 ? (r() < 0.5 ? 2 : 1) : 1;
      const base = p.mesas ? Math.floor(p.mesas / cuantos) : 0;
      let sobra = p.mesas ? p.mesas - base * cuantos : 0;
      for (let c = 0; c < cuantos; c++) {
        const primero = cuenta === 0;
        const [nom, ape] = primero ? [b.notario.split(' ')[0], b.notario.split(' ').slice(1).join(' ')] : [nombre(), `${apellido()} ${apellido()}`];
        const n: NotarioDemo = {
          id: primero ? b.id : `de200000-0000-4000-8000-${String(++nNot).padStart(12, '0')}`,
          nombres: nom,
          apellidos: ape,
          ci: primero ? b.ci : String(3_000_000 + Math.floor(r() * 6_000_000)),
          telefono: `6${Math.floor(1_000_000 + r() * 8_999_999)}`,
          bus: b,
          parada: p,
          frac: (b.acum[p.idx] ?? total) / total,
          domicilio: [p.lat + (r() - 0.5) * 0.02, p.lon + (r() - 0.5) * 0.02],
          mesas: [],
        };
        const cuantas = p.mesas ? base + (sobra-- > 0 ? 1 : 0) : 2 + Math.floor(r() * 4);
        for (let m = 0; m < cuantas; m++) {
          n.mesas.push(mesa);
          maletas.push({
            id: `de300000-0000-4000-8000-${String(maletas.length + 1).padStart(12, '0')}`,
            codigo: `SMRE-MAL-DEMO-${String(maletas.length + 1).padStart(4, '0')}`,
            mesa: mesa++,
            notario: n,
            orden: maletas.filter((x) => x.notario.bus === b).length,
          });
        }
        notarios.push(n);
        cuenta++;
      }
    });
    b.maletas = maletas.filter((m) => m.notario.bus === b).length;
  });
  // Con muchos vehículos, salen más seguido (todos salen en 1,5 min como máximo).
  const paso = Math.min(3_500, 90_000 / Math.max(e.buses.length, 1));
  // Antes de salir, cada vehículo pasa DESPACHO_MS en su línea del CDL recibiendo sus maletas.
  e.buses.forEach((b, i) => (b.retraso = DESPACHO_MS + Math.round(i * paso + (b.retraso % 1_000))));
  return { ...e, notarios, maletas, choferes };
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
/**
 * Puntos GPS del celular de un notario, cada segundo: viaja en su vehículo
 * hasta su recinto y ahí se queda. `desde` devuelve sólo los nuevos.
 */
function puntosNotario(n: NotarioDemo, t: number, desde = 0): PuntoDemo[] {
  const bus = n.bus;
  const ini = inicio();
  const salida = ini + bus.retraso;
  const llegada = momentoEn(bus, n.frac);
  const total = bus.acum[bus.acum.length - 1];
  // Cada celular va unos metros corrido del otro: no se tapan del todo.
  let h = 0;
  for (const c of n.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const dLat = ((h % 21) - 10) * 0.000008;
  const dLon = (((h >> 5) % 21) - 10) * 0.000008;
  const punto = (k: number, ts: number, quieto: boolean, fijo?: LatLon): PuntoDemo => {
    const p = fijo ?? enDistancia(bus, Math.min(avance(bus, ts), n.frac) * total).p;
    return {
      id: `${ini}-${n.id}-${k}`,
      event_id: `${ini}-${n.id}-${k}`,
      chofer_id: n.id,
      ruta_id: bus.rutaId,
      latitud: p[0] + dLat,
      longitud: p[1] + dLon,
      velocidad_kmh: quieto ? 0 : velocidad(bus, k),
      timestamp_evento: new Date(ts).toISOString(),
    };
  };
  const sal: PuntoDemo[] = [];
  if (t < salida) {
    // En el CDL, esperando la salida.
    if (!desde) sal.push(punto(0, t, true));
    return sal;
  }
  const fin = Math.min(t, llegada);
  const k0 = desde > salida ? Math.ceil((desde - salida) / PASO_MS) : 0;
  for (let k = k0, ts = salida + k0 * PASO_MS; ts <= fin; k++, ts += PASO_MS) sal.push(punto(k, ts, k === 0));
  if (t >= llegada && (!desde || desde <= llegada + PASO_MS)) {
    sal.push(punto(999_999, llegada, true, [n.parada.lat, n.parada.lon]));
  }
  return sal;
}

export type EstadoSimulacro = { total: number; enCdl: number; enCamino: number; llegaron: number; origen: string };

/** Puntos de todos los vehículos hasta ahora (para el mapa en vivo). */
export async function puntosDemo(real: FetchReal): Promise<{ puntos: PuntoDemo[]; estado: EstadoSimulacro }> {
  const e = await obtenerEscenario(real);
  const t = Date.now();
  const puntos: PuntoDemo[] = [];
  let enCdl = 0;
  let llegaron = 0;
  for (const b of e.buses) {
    const a = avance(b, t);
    if (a <= 0) enCdl++;
    else if (a >= 1) llegaron++;
  }
  return { puntos, estado: { total: e.buses.length, enCdl, enCamino: e.buses.length - enCdl - llegaron, llegaron, origen: e.origen } };
}

function rutaMapa(b: Bus, e: Escenario) {
  return {
    id: b.rutaId,
    codigo: `R-${b.placa}`,
    estado: 'en_curso',
    placa: b.placa,
    vehiculo: b.vehiculo,
    geometria: b.via,
    paradas: b.paradas.map((p) => ({ orden: p.orden, nombre: p.nombre, codigo: `D-${p.orden}`, latitud: p.lat, longitud: p.lon, municipio: b.municipio })),
    notarios: e.notarios
      .filter((n) => n.bus === b)
      .map((n) => ({ choferId: n.id, nombre: `${n.nombres} ${n.apellidos}`, recinto: n.parada.nombre })),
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
  const maletasDe = (n: NotarioDemo) => e.maletas.filter((m) => m.notario === n).length;
  const notarios = e.notarios.map((n) => {
    const b = n.bus;
    const a = avance(b, t);
    // Cada notario va en el vehículo hasta su recinto y ahí se queda.
    const { p } = enDistancia(b, Math.min(a, n.frac) * b.acum[b.acum.length - 1]);
    const enViaje = a > 0 && a < n.frac;
    const alertasN = al.filter((x) => x.chofer_id === n.id);
    const m = maletasDe(n);
    return {
      choferId: n.id,
      notarioId: n.id,
      nombre: `${n.nombres} ${n.apellidos}`,
      ci: n.ci,
      estado: a >= n.frac ? 'en_recinto' : a > 0 ? 'en_viaje' : 'asignado',
      provincia: b.provincia,
      circunscripcion: b.circunscripcion,
      recinto: n.parada.nombre,
      rutaId: b.rutaId,
      placa: b.placa,
      vehiculo: b.vehiculo,
      lat: p[0],
      lon: p[1],
      velocidadKmh: enViaje ? velocidad(b, Math.floor(t / PASO_MS)) : 0,
      bateria: n.id === b.id ? b.bateria : 40 + ((n.ci.charCodeAt(3) * 7) % 55),
      ts: new Date(t).toISOString(),
      maletas: m,
      maletasEnCamino: enViaje ? m : 0,
      enViaje,
      sinSenal: alertasN.some((x) => x.tipo === 'sin_conexion'),
      separado: false,
      fueraDeRuta: alertasN.some((x) => x.tipo === 'fuera_de_ruta'),
      distanciaGrupoKm: 0,
      distanciaRutaKm: alertasN.some((x) => x.tipo === 'fuera_de_ruta') ? 0.14 : 0,
    };
  });
  const maletas: Record<string, number> = {};
  for (const m of e.maletas) {
    const est = estadoMaleta(m, t);
    maletas[est] = (maletas[est] ?? 0) + 1;
  }
  return {
    umbrales: { separacionKm: 0.3, fueraDeRutaKm: 0.1, sinSenalMin: 5 },
    resumen: {
      conPosicion: notarios.length,
      enViaje: notarios.filter((n) => n.enViaje).length,
      sinSenal: notarios.filter((n) => n.sinSenal).length,
      separados: 0,
      fueraDeRuta: notarios.filter((n) => n.fueraDeRuta).length,
      vehiculosEnRuta: e.buses.filter((b) => avance(b, t) > 0 && avance(b, t) < 1).length,
      maletas,
    },
    notarios,
    vehiculos: e.buses.map((b) => {
      const a = avance(b, t);
      const { p } = enDistancia(b, a * b.acum[b.acum.length - 1]);
      const abordo = e.notarios.filter((n) => n.bus === b && a < n.frac);
      return {
        rutaId: b.rutaId,
        placa: b.placa,
        vehiculo: b.vehiculo,
        lat: p[0],
        lon: p[1],
        notarios: abordo.length,
        maletas: abordo.reduce((s, n) => s + maletasDe(n), 0),
        velocidadKmh: a > 0 && a < 1 ? velocidad(b, Math.floor(t / PASO_MS)) : 0,
        alertas: al.filter((x) => x.chofer_id === b.id).length,
      };
    }),
  };
}

// ------------------------------------------------- notarios, maletas, vehículos

/** Instante en que el vehículo llega a la fracción `frac` de su viaje. */
function momentoEn(b: Bus, frac: number): number {
  let lo = inicio() + b.retraso;
  let hi = lo + b.duracion;
  for (let k = 0; k < 30; k++) {
    const m = (lo + hi) / 2;
    if (avance(b, m) >= frac) hi = m;
    else lo = m;
  }
  return hi;
}

/**
 * Despacho del CDL: en los DESPACHO_MS antes de que salga su vehículo, la
 * línea entrega sus maletas a los notarios una por una.
 */
function despachoMaleta(m: MaletaDemo): number {
  const b = m.notario.bus;
  return inicio() + b.retraso - DESPACHO_MS + Math.round((m.orden * DESPACHO_MS * 0.9) / Math.max(b.maletas, 1));
}

function estadoMaleta(m: MaletaDemo, t: number): string {
  if (t < despachoMaleta(m)) return 'registrada';
  const a = avance(m.notario.bus, t);
  if (a <= 0) return 'en_custodia';
  return a < m.notario.frac ? 'en_camino' : 'en_recinto';
}

const ETIQUETA_MALETA: Record<string, string> = {
  registrada: 'Registrada en el CDL',
  en_custodia: 'En custodia',
  en_camino: 'En camino / bus',
  en_recinto: 'En recinto',
};
const SIGUIENTE: Record<string, [string, string]> = {
  registrada: ['salida_cdl', 'Salida del CDL'],
  en_custodia: ['en_camino', 'En camino / en bus'],
  en_camino: ['llegada_recinto', 'Llegada al recinto electoral'],
  en_recinto: ['salida_recinto', 'Salida del recinto'],
};

function eventosMaleta(e: Escenario, m: MaletaDemo, t: number) {
  const b = m.notario.bus;
  const ini = inicio();
  const salida = ini + b.retraso;
  const nombre = `${m.notario.nombres} ${m.notario.apellidos}`;
  const ev = (k: number, tipo: string, ts: number, ant: string | null, nue: string, lat: number, lon: number, obs: string | null = null) => ({
    id: `${m.id}-${k}`,
    tipo,
    estado_anterior: ant,
    estado_nuevo: nue,
    latitud: lat,
    longitud: lon,
    actor: nombre,
    tiene_foto: false,
    observaciones: obs,
    metadata: { demo: true },
    creado_en: new Date(ts).toISOString(),
  });
  const lista = [
    ev(1, 'registro', ini - 2 * 3600_000, null, 'registrada', cdlDe(e, b).lat, cdlDe(e, b).lon, `Mesa ${m.mesa}`),
  ];
  const despacho = despachoMaleta(m);
  if (t >= despacho) lista.push(ev(2, 'salida_cdl', despacho, 'registrada', 'en_custodia', cdlDe(e, b).lat, cdlDe(e, b).lon, `Entregada a ${nombre}`));
  if (t >= salida) lista.push(ev(3, 'en_camino', salida, 'en_custodia', 'en_camino', cdlDe(e, b).lat, cdlDe(e, b).lon, `Vehículo ${b.placa}`));
  const llegada = momentoEn(b, m.notario.frac);
  if (avance(b, t) >= m.notario.frac) lista.push(ev(4, 'llegada_recinto', llegada, 'en_camino', 'en_recinto', m.notario.parada.lat, m.notario.parada.lon));
  return lista;
}

function maletaJson(e: Escenario, m: MaletaDemo, t: number, detalle = false) {
  const n = m.notario;
  const estado = estadoMaleta(m, t);
  const eventos = eventosMaleta(e, m, t);
  const ultimo = eventos[eventos.length - 1];
  const [sig, sigEt] = SIGUIENTE[estado] ?? [null, null];
  return {
    id: m.id,
    codigo_qr: m.codigo,
    estado,
    estado_etiqueta: ETIQUETA_MALETA[estado] ?? estado,
    descripcion: `Mesa ${m.mesa}`,
    ruta_id: n.bus.rutaId,
    chofer_id: n.id,
    creada_por: 'demo',
    creada_en: eventos[0].creado_en,
    actualizada_en: ultimo.creado_en,
    transporte: n.bus.placa,
    tiene_acta_entrega: estado === 'en_recinto',
    tiene_acta_recojo: false,
    recinto_id: null,
    recinto_codigo: n.parada.codigo ?? `D-${n.parada.orden}`,
    recinto_nombre: n.parada.nombre,
    recinto_direccion: n.bus.municipio,
    recinto_latitud: n.parada.lat,
    recinto_longitud: n.parada.lon,
    cdl_id: null,
    cdl_codigo: 'CDL',
    cdl_nombre: cdlDe(e, n.bus).nombre,
    total_eventos: eventos.length,
    ultimo_evento: ultimo.tipo,
    ...(detalle
      ? {
          qrPayload: m.codigo,
          siguienteEvento: sig,
          siguienteEtiqueta: sigEt,
          lugarRequerido: sig === 'llegada_recinto' ? 'recinto' : null,
          requiereRecinto: sig === 'llegada_recinto',
          radioMetros: 150,
          eventos: [...eventos].reverse(),
        }
      : {}),
  };
}

function notarioJson(n: NotarioDemo, t: number) {
  const a = avance(n.bus, t);
  return {
    id: n.id,
    ci: n.ci,
    nombres: n.nombres,
    apellidos: n.apellidos,
    telefono: n.telefono,
    correo: null,
    domicilio_direccion: `Calle de prueba ${n.mesas[0]}, ${n.bus.municipio ?? 'Cochabamba'}`,
    domicilio_lat: n.domicilio[0],
    domicilio_lon: n.domicilio[1],
    provincia: n.bus.provincia,
    municipio: n.bus.municipio,
    circunscripcion: n.bus.circunscripcion,
    recinto_id: null,
    recinto_codigo: n.parada.codigo ?? `D-${n.parada.orden}`,
    recinto_nombre: n.parada.nombre,
    app_vinculada: true,
    estado: a > 0 ? 'activo' : 'asignado',
    observaciones: `Mesas ${n.mesas.join(', ')} · vehículo ${n.bus.placa}`,
  };
}

const MODELO: Record<string, { tipo: string; marca: string; modelo: string; asientos: number; maletas: number; volumen: number }> = {
  'Minibús Toyota Hiace': { tipo: 'minibus', marca: 'Toyota', modelo: 'Hiace', asientos: 14, maletas: 12, volumen: 900 },
  'Bus Nissan Civilian': { tipo: 'bus', marca: 'Nissan', modelo: 'Civilian', asientos: 26, maletas: 30, volumen: 2200 },
  'Vagoneta Toyota Land Cruiser': { tipo: 'vagoneta', marca: 'Toyota', modelo: 'Land Cruiser', asientos: 7, maletas: 6, volumen: 500 },
  'Minibús Hyundai H1': { tipo: 'minibus', marca: 'Hyundai', modelo: 'H1', asientos: 11, maletas: 10, volumen: 800 },
  'Camioneta Toyota Hilux': { tipo: 'camioneta', marca: 'Toyota', modelo: 'Hilux', asientos: 5, maletas: 15, volumen: 1100 },
};

function vehiculoJson(e: Escenario, b: Bus, t: number) {
  const md = MODELO[b.vehiculo];
  const ch = e.choferes.get(b.id)!;
  const a = avance(b, t);
  return {
    id: b.rutaId,
    placa: b.placa,
    modelo_id: null,
    tipo: md.tipo,
    marca: md.marca,
    modelo: md.modelo,
    anio: 2010 + (b.placa.charCodeAt(1) % 14),
    color: ['Blanco', 'Plata', 'Azul', 'Rojo'][b.placa.charCodeAt(2) % 4],
    propietario: 'Cooperativa de prueba',
    chofer_nombre: ch.nombre,
    chofer_ci: ch.ci,
    chofer_telefono: ch.telefono,
    chofer_licencia: ch.licencia,
    asientos: md.asientos,
    volumen_carga_l: md.volumen,
    carga_max_kg: null,
    carga_largo_cm: null,
    carga_ancho_cm: null,
    carga_alto_cm: null,
    capacidad_maletas: md.maletas,
    estado: a > 0 ? 'en_ruta' : 'asignado',
    cdl_id: null,
    cdl_nombre: cdlDe(e, b).nombre,
    observaciones: `Ruta R-${b.placa}`,
    modelo_verificado: true,
    capacidad: { maletas: md.maletas, porVolumen: md.maletas, porPeso: null, cabeMaleta: true, manual: false },
  };
}

/** Imagen de prueba en lugar del QR real. */
function qrDemo(codigo: string): Response {
  const celdas: string[] = [];
  let h = 0;
  for (const c of codigo) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const r = azar(h);
  for (let y = 0; y < 21; y++)
    for (let x = 0; x < 21; x++) {
      const marco = (x < 7 && y < 7) || (x > 13 && y < 7) || (x < 7 && y > 13);
      const lleno = marco ? (x % 6 === 0 || y % 6 === 0 || (x % 7 >= 2 && x % 7 <= 4 && y % 7 >= 2 && y % 7 <= 4)) && !(x === 20 || y === 20) : r() < 0.5;
      if (lleno) celdas.push(`<rect x="${x + 2}" y="${y + 2}" width="1" height="1"/>`);
    }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 25 29" width="250" height="290"><rect width="25" height="29" fill="#fff"/><g fill="#0f172a">${celdas.join('')}</g><text x="12.5" y="27" font-size="1.6" text-anchor="middle" font-family="sans-serif" fill="#b45309">DEMO · ${codigo}</text></svg>`;
  return new Response(svg, { status: 200, headers: { 'Content-Type': 'image/svg+xml' } });
}

function paginar<T>(lista: T[], q: URLSearchParams) {
  const limite = Math.max(1, Number(q.get('limit')) || 50);
  const pagina = Math.max(1, Number(q.get('page')) || 1);
  return { items: lista.slice((pagina - 1) * limite, pagina * limite), total: lista.length, page: pagina, limit: limite };
}

const sinAcentos = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/**
 * Corte de conexión de prueba: dos de cada tres notarios pierden la señal a
 * mitad de camino (del 35 % al 60 % del viaje) y la recuperan antes de llegar.
 * Mientras tanto el celular guarda sus puntos y los envía al volver.
 */
function corteDemo(n: NotarioDemo, t: number) {
  let h = 0;
  for (const c of n.id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  if (h % 3 === 0) return [];
  const salida = inicio() + n.bus.retraso;
  const llegada = momentoEn(n.bus, n.frac);
  const desde = salida + (llegada - salida) * 0.35;
  const hasta = salida + (llegada - salida) * 0.6;
  if (t < desde) return [];
  const enCurso = t < hasta;
  const fin = enCurso ? t : hasta;
  return [{
    inicio: desde,
    fin,
    duracionMs: fin - desde,
    puntos: Math.max(1, Math.round((fin - desde) / PASO_MS)),
    enviadoEn: enCurso ? null : hasta + 2_000,
    enCurso,
    segmento: 1,
  }];
}

function cronologia(e: Escenario, n: NotarioDemo, t: number, fecha: string) {
  const b = n.bus;
  const pts = puntosNotario(n, t);
  const recorrido = pts.map((p) => [p.latitud, p.longitud, Date.parse(p.timestamp_evento)] as [number, number, number]);
  const ini = recorrido[0]?.[2] ?? t;
  const salida = inicio() + b.retraso;
  const llegada = momentoEn(b, n.frac);
  const a = Math.min(avance(b, t), n.frac) / Math.max(n.frac, 1e-9);
  const distanciaKm = Number((Math.min(avance(b, t), n.frac) * b.acum[b.acum.length - 1]).toFixed(2));
  const segmentos: any[] = [
    { tipo: 'parada', inicio: ini, fin: Math.max(ini, Math.min(salida, t)), lat: cdlDe(e, b).lat, lon: cdlDe(e, b).lon, puntos: 1, lugar: cdlDe(e, b).nombre, lugarTipo: 'cdl', cerca: null },
  ];
  if (a > 0) {
    const fin = Math.min(t, llegada);
    const min = (fin - salida) / 60_000;
    segmentos.push({ tipo: 'trayecto', inicio: salida, fin, distanciaKm, velocidadMaxKmh: 42, velocidadPromKmh: Math.round(distanciaKm / Math.max(min / 60, 1e-6)), modo: 'vehiculo' });
  }
  if (a >= 1) {
    const u = n.parada;
    segmentos.push({ tipo: 'parada', inicio: llegada, fin: Math.max(llegada, t), lat: u.lat, lon: u.lon, puntos: 1, lugar: u.nombre, lugarTipo: 'recinto', cerca: null });
  }
  const eventos = [{ clase: 'notario', tipo: 'inicio_recorrido', detalle: null, referencia: null, ts: salida, segmento: 0 }];
  const cortes = corteDemo(n, t);
  if (a > 0) eventos.push({ clase: 'maleta', tipo: 'en_camino', detalle: `${n.mesas.length} maletas`, referencia: null, ts: salida, segmento: 1 });
  if (a >= 1) eventos.push({ clase: 'maleta', tipo: 'llegada_recinto', detalle: `${n.mesas.length} maletas`, referencia: null, ts: llegada, segmento: 2 });
  return {
    fecha,
    persona: { nombre: `${n.nombres} ${n.apellidos}`, ci: n.ci, recinto: n.parada.nombre },
    resumen: {
      distanciaKm,
      enMovimientoMin: Math.round(Math.max(0, Math.min(t, llegada) - salida) / 60_000),
      detenidoMin: 0,
      paradas: segmentos.filter((s) => s.tipo === 'parada').length,
      trayectos: segmentos.filter((s) => s.tipo === 'trayecto').length,
      puntos: recorrido.length,
      inicio: ini,
      fin: recorrido[recorrido.length - 1]?.[2] ?? t,
      cortes: cortes.length,
      sinConexionMin: Math.round(cortes.reduce((s, c) => s + c.duracionMs, 0) / 60_000),
    },
    segmentos,
    eventos: eventos.filter((x) => x.ts <= t),
    sinConexion: cortes,
    recorrido,
  };
}

// --------------------------------------------------------------- respuestas

// ------------------------------------------------------ despacho del CDL

/** Líneas de despacho del CDL: cada vehículo se despacha por una de ellas. */
const LINEAS_CDL = 6;
const lineaDe = (e: Escenario, b: Bus) => (e.buses.indexOf(b) % LINEAS_CDL) + 1;

function operadoresCdl(e: Escenario) {
  const r = azar(4242);
  const ini = inicio();
  return Array.from({ length: LINEAS_CDL }, (_, i) => {
    const bus = e.buses.find((b) => lineaDe(e, b) === i + 1);
    return {
      id: `de400000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`,
      nombre: `${NOMBRES[Math.floor(r() * NOMBRES.length)]} ${APELLIDOS[Math.floor(r() * APELLIDOS.length)]} ${APELLIDOS[Math.floor(r() * APELLIDOS.length)]}`,
      carnet: String(4_000_000 + Math.floor(r() * 5_000_000)),
      linea: i + 1,
      circunscripcion: bus?.circunscripcion ?? 25,
      cdl_id: null,
      cdl_codigo: 'CDL',
      cdl_nombre: bus ? cdlDe(e, bus).nombre : e.cdl.nombre,
      activo: true,
      creado_en: new Date(ini - 3 * 24 * 3600_000).toISOString(),
      ultimo_acceso: new Date(ini - 3 * 3600_000).toISOString(),
    };
  });
}

type EscaneoCdl = {
  id: string;
  operador_id: string;
  operador_nombre: string;
  linea: number;
  circunscripcion: number;
  cdl_id: null;
  cdl_codigo: string;
  codigo: string;
  modo: string;
  tipo: string;
  estado_anterior: string | null;
  estado_nuevo: string | null;
  exitoso: boolean;
  mensaje: string;
  distancia_m: number;
  latitud: number;
  longitud: number;
  creado_en: string;
};

/**
 * Escaneos de las líneas de despacho hasta el momento `t`: el armado de cada
 * maleta, su entrega al notario y la subida al vehículo. Algunas maletas se
 * escanean dos veces por error, y de vez en cuando llega un QR que no es del
 * sistema: el panel los muestra como «Duplicado» y «Error».
 */
function escaneosCdl(e: Escenario, t: number): EscaneoCdl[] {
  const ops = operadoresCdl(e);
  const ini = inicio();
  const lista: EscaneoCdl[] = [];
  e.maletas.forEach((m, i) => {
    const b = m.notario.bus;
    const linea = lineaDe(e, b);
    const op = ops[linea - 1];
    const cdl = cdlDe(e, b);
    const nombre = `${m.notario.nombres} ${m.notario.apellidos}`;
    const r = azar(i * 7919 + 17);
    const escaneo = (k: number, ts: number, tipo: string, ant: string | null, nue: string | null, exitoso: boolean, mensaje: string, codigo = m.codigo) => {
      if (ts > t) return;
      lista.push({
        id: `${m.id}-cdl-${k}`,
        operador_id: op.id,
        operador_nombre: op.nombre,
        linea,
        circunscripcion: b.circunscripcion ?? 25,
        cdl_id: null,
        cdl_codigo: 'CDL',
        codigo,
        modo: 'qr',
        tipo,
        estado_anterior: ant,
        estado_nuevo: nue,
        exitoso,
        mensaje,
        distancia_m: Math.round(5 + r() * 40),
        latitud: cdl.lat,
        longitud: cdl.lon,
        creado_en: new Date(ts).toISOString(),
      });
    };
    escaneo(1, ini - 2 * 3600_000 + i * 4_000, 'registro', null, 'registrada', true, `Maleta ${m.codigo} armada: mesa ${m.mesa}.`);
    const despacho = despachoMaleta(m);
    escaneo(2, despacho, 'salida_cdl', 'registrada', 'en_custodia', true, `Entregada a ${nombre} (CI ${m.notario.ci}).`);
    if (i % 23 === 7) escaneo(3, despacho + 800, 'duplicado', 'en_custodia', null, false, `La maleta ${m.codigo} ya fue entregada a ${nombre}.`);
    if (i % 41 === 13) escaneo(4, despacho + 1_100, 'error', null, null, false, 'El código no es un QR firmado del SMRE.', `QR-${String(1000 + i)}`);
    const salida = ini + b.retraso;
    escaneo(5, salida + Math.min(m.orden, 38) * 200, 'en_camino', 'en_custodia', 'en_camino', true, `Cargada en el vehículo ${b.placa}.`);
  });
  return lista.sort((a, b) => Date.parse(b.creado_en) - Date.parse(a.creado_en));
}

function responder(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Respuesta de demo para una consulta del panel. Nada llega al servidor salvo el perfil. */
export async function respuestaDemo(path: string, init: RequestInit, real: FetchReal): Promise<Response> {
  const metodo = (init.method || 'GET').toUpperCase();
  const [ruta, qs] = path.split('?');
  const q = new URLSearchParams(qs || '');

  // El perfil es el del usuario real (nombre y permisos en el menú), y los
  // catálogos públicos (CDL, recintos, modelos de vehículo) también son reales.
  if (metodo === 'GET' && ['/auth/perfil', '/maletas/cdl', '/maletas/recintos', '/ugle/modelos'].includes(ruta)) return real(path);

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
    const desde = Number(q.get('desde')) || 0;
    const lista = chofer ? e.notarios.filter((n) => n.id === chofer) : e.notarios;
    return responder(lista.flatMap((n) => puntosNotario(n, t, desde)));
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
    return responder({ zonas: Array.from(zonas.values()), rutas: rutas.map((b) => rutaMapa(b, e)) });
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

  // ---------------------------------------------------------- notarios
  if (ruta === '/notarios') {
    const texto = sinAcentos(q.get('q') || '');
    const prov = q.get('provincia');
    const est = q.get('estado');
    const conApp = q.get('conApp');
    const lista = e.notarios
      .map((n) => notarioJson(n, t))
      .filter(
        (n) =>
          (!texto || sinAcentos(`${n.nombres} ${n.apellidos} ${n.ci} ${n.recinto_nombre}`).includes(texto)) &&
          (!prov || n.provincia === prov) &&
          (!est || n.estado === est) &&
          (conApp !== 'false') &&
          q.get('sinDomicilio') !== 'true',
      );
    return responder(paginar(lista, q));
  }
  if (ruta === '/notarios/resumen') {
    return responder({ total: e.notarios.length, con_app: e.notarios.length, sin_domicilio: 0, con_recinto: e.notarios.length, baja: 0 });
  }
  if (ruta === '/notarios/mapa') {
    return responder(
      e.notarios.map((n) => ({
        id: n.id,
        nombre: `${n.nombres} ${n.apellidos}`,
        ci: n.ci,
        lat: n.domicilio[0],
        lon: n.domicilio[1],
        estado: notarioJson(n, t).estado,
        municipio: n.bus.municipio,
      })),
    );
  }
  const not = ruta.match(/^\/notarios\/([^/]+)$/);
  if (not) {
    const n = e.notarios.find((x) => x.id === not[1]);
    return n ? responder(notarioJson(n, t)) : responder({ message: 'Notario no encontrado en la demo.' }, 404);
  }

  // ----------------------------------------------------------- maletas
  if (ruta === '/maletas') {
    const est = q.get('estado');
    const texto = sinAcentos(q.get('q') || '');
    return responder(
      e.maletas
        .map((m) => maletaJson(e, m, t))
        .filter(
          (m) =>
            (!est || m.estado === est) &&
            (!texto || sinAcentos(`${m.codigo_qr} ${m.descripcion} ${m.recinto_nombre} ${m.transporte}`).includes(texto)),
        ),
    );
  }
  if (ruta === '/maletas/estadisticas') {
    const c = (x: string) => e.maletas.filter((m) => estadoMaleta(m, t) === x).length;
    return responder({
      total: e.maletas.length,
      registradas: c('registrada'),
      en_custodia: c('en_custodia'),
      en_camino: c('en_camino'),
      en_recinto: c('en_recinto'),
      en_retorno: 0,
      en_cdl: 0,
      con_destino: e.maletas.length,
      eventos_hoy: e.maletas.reduce((s, m) => s + eventosMaleta(e, m, t).length, 0),
    });
  }
  const mq = ruta.match(/^\/maletas\/([^/]+)(\/qr)?$/);
  if (mq) {
    const m = e.maletas.find((x) => x.codigo === decodeURIComponent(mq[1]));
    if (!m) return responder({ message: 'Maleta no encontrada en la demo.' }, 404);
    return mq[2] ? qrDemo(m.codigo) : responder(maletaJson(e, m, t, true));
  }

  // -------------------------------------------------------- vehículos
  if (ruta === '/ugle/vehiculos') {
    const texto = sinAcentos(q.get('q') || '');
    const tipo = q.get('tipo');
    const est = q.get('estado');
    const lista = e.buses
      .map((b) => vehiculoJson(e, b, t))
      .filter(
        (v) =>
          (!texto || sinAcentos(`${v.placa} ${v.marca} ${v.modelo} ${v.chofer_nombre}`).includes(texto)) &&
          (!tipo || v.tipo === tipo) &&
          (!est || v.estado === est),
      );
    return responder(paginar(lista, q));
  }
  if (ruta === '/ugle/resumen') {
    const base = await json(real, '/ugle/resumen');
    const vs = e.buses.map((b) => vehiculoJson(e, b, t));
    const porTipo: Record<string, number> = {};
    vs.forEach((v) => (porTipo[v.tipo] = (porTipo[v.tipo] ?? 0) + 1));
    return responder({
      ...(base ?? {}),
      total: vs.length,
      porTipo,
      asientos: vs.reduce((s, v) => s + v.asientos, 0),
      capacidadMaletas: vs.reduce((s, v) => s + v.capacidad_maletas, 0),
    });
  }

  if (ruta === '/despliegue/plazos') {
    return responder({
      limiteLlegada: null, limiteRetorno: null, toleranciaSalidaMin: 15, margenRiesgoMin: 30,
      actualizadoPor: null, actualizadoEn: null,
      alertasAbiertas: { salida_atrasada: 0, llegada_en_riesgo: 0, material_sin_llegar: 0, retorno_atrasado: 0 },
    });
  }

  if (ruta === '/demo/estado') return responder({ corrida: inicio(), ...(await puntosDemo(real)).estado });

  if (ruta === '/timeline/dispositivos') {
    return responder({
      dispositivos: e.notarios.map((n) => ({ chofer_id: n.id, nombre: `${n.nombres} ${n.apellidos}`, ci: n.ci, placa: n.bus.placa, puntos: puntosNotario(n, t).length })),
    });
  }
  const tl = ruta.match(/^\/timeline\/([^/]+)$/);
  if (tl) {
    const b = e.notarios.find((x) => x.id === tl[1]);
    if (!b) return responder({ message: 'Sin datos de ese celular en la demo.' }, 404);
    return responder(cronologia(e, b, t, q.get('fecha') || new Date(t).toISOString().slice(0, 10)));
  }

  // --------------------------------------------------- despacho del CDL
  if (ruta === '/cdl/operadores') return responder(operadoresCdl(e));
  if (ruta === '/cdl/escaneos') {
    const lin = q.get('linea');
    const circ = q.get('circunscripcion');
    const est = (q.get('estado') || '').toLowerCase();
    const texto = sinAcentos(q.get('q') || '');
    const lim = Math.min(Math.max(Number(q.get('limit')) || 100, 1), 1000);
    return responder(
      escaneosCdl(e, t)
        .filter(
          (s) =>
            (!lin || String(s.linea) === lin) &&
            (!circ || String(s.circunscripcion) === circ) &&
            (!est || s.tipo.includes(est) || (s.estado_nuevo ?? '').includes(est)) &&
            (!texto || sinAcentos(`${s.codigo} ${s.operador_nombre}`).includes(texto)),
        )
        .slice(0, lim),
    );
  }
  if (ruta === '/cdl/resumen') {
    const desde = t - 24 * 3600_000;
    const lista = escaneosCdl(e, t).filter((s) => Date.parse(s.creado_en) >= desde);
    const porLinea = new Map<number, typeof lista>();
    lista.forEach((s) => porLinea.set(s.linea, [...(porLinea.get(s.linea) ?? []), s]));
    const ok = (l: typeof lista, tipo?: string) => l.filter((s) => s.exitoso && (!tipo || s.tipo === tipo)).length;
    return responder({
      lineas: Array.from(porLinea.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([linea, l]) => ({
          linea,
          total: l.length,
          exitosos: ok(l),
          registros: ok(l, 'registro'),
          salidas: ok(l, 'salida_cdl'),
          en_camino: ok(l, 'en_camino'),
          errores: l.filter((s) => !s.exitoso).length,
          ultimo: l[0]?.creado_en ?? null,
        })),
      total: { total: lista.length, exitosos: ok(lista), errores: lista.filter((s) => !s.exitoso).length },
    });
  }

  return responder({ message: 'Esta sección todavía no tiene datos de demostración.' }, 503);
}
