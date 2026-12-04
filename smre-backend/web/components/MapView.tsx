import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { apiFetch, API_URL } from '../lib/api';
import { token } from '../lib/auth';
import PlanRutaPanel from './PlanRutaPanel';
import type { Prediccion, RutaPlan, RutaResumen } from './PlanRutaPanel';
import PlanificarRutaModal from './PlanificarRutaModal';
import type { Recinto } from './PlanificarRutaModal';

type Punto = {
  id: string;
  event_id?: string;
  chofer_id: string;
  ruta_id?: string;
  latitud: number;
  longitud: number;
  velocidad_kmh?: number;
  timestamp_evento: string;
};

type Alerta = {
  id: string;
  tipo: string;
  severidad: string;
  estado: string;
  chofer_id?: string;
  mensaje?: string;
  creada_en: string;
};

type Capa = {
  halo: L.Polyline;
  linea: L.Polyline;
  marcador: L.Marker;
};

const SEVERIDAD: Record<string, string> = {
  alta: 'var(--danger-500)',
  media: 'var(--warn-500)',
  baja: 'var(--ok-500)',
};

const TIPO_ALERTA: Record<string, string> = {
  parada_prolongada: 'Parada prolongada',
  sin_conexion: 'Sin señal GPS',
  exceso_velocidad: 'Exceso de velocidad',
  bateria_baja: 'Batería baja',
  gps_impreciso: 'GPS impreciso',
  maleta_no_asignada: 'Maleta no asignada',
  ruta_desviada: 'Desvío de ruta',
  maleta_fuera_del_recinto: 'Maleta fuera del recinto',
  maleta_otro_vehiculo: 'Maleta de otro vehículo',
  separado_del_vehiculo: 'Separado del vehículo',
  fuera_de_ruta: 'Fuera de ruta',
};

const PALETA = ['#2563eb', '#0ea5c6', '#c9a227', '#16a34a', '#dc2626', '#7c3aed', '#db2777', '#0891b2'];

function IconBell({ off = false }: { off?: boolean }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M18 9a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M10 19a2.2 2.2 0 0 0 4 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      {off && <path d="m4 4 16 16" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />}
    </svg>
  );
}
function IconFilter() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3.5 5.5h17l-6.6 7.6v5.2l-3.8 2v-7.2L3.5 5.5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}
function IconTarget() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="7" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="2.4" stroke="currentColor" strokeWidth="1.8" />
      <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
function IconFollow() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.5 19 20l-7-3.4L5 20 12 3.5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}
function IconRoute() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="6" cy="18" r="2.4" stroke="currentColor" strokeWidth="1.8" />
      <circle cx="18" cy="6" r="2.4" stroke="currentColor" strokeWidth="1.8" />
      <path d="M8.4 18H13a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
function IconPlus() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
    </svg>
  );
}

// Marcador 3D diferenciado para recintos electorales (no confundir con los
// pines numerados azules de la ruta). Un losangro extruido con volumen, sombra
// propia y reflejo; ancla en el punto real (abajo al centro).
function iconoRecinto3d(nombre: string): L.DivIcon {
  const titulo = escaparHtml(nombre);
  return L.divIcon({
    className: 'smre-recinto-3d',
    html:
      `<div class="recinto3d" title="${titulo}">` +
      '<span class="recinto3d-sombra"></span>' +
      '<span class="recinto3d-cubo"><span class="recinto3d-glifo"></span></span>' +
      '</div>',
    iconSize: [30, 38],
    iconAnchor: [15, 33],
    popupAnchor: [0, -30],
  });
}

function escaparHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) =>
    c === '&'
      ? '&amp;'
      : c === '<'
        ? '&lt;'
        : c === '>'
          ? '&gt;'
          : c === '"'
            ? '&quot;'
            : '&#39;',
  );
}

function colorChofer(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PALETA[h % PALETA.length];
}

function corto(id?: string): string {
  if (!id) return '—';
  return id.length > 10 ? `${id.slice(0, 6)}…${id.slice(-3)}` : id;
}

function hora(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('es-BO', { hour12: false });
}

export default function MapView({ rutaInicial }: { rutaInicial?: string }) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capasRef = useRef<Map<string, Capa>>(new Map());
  const vistosRef = useRef<Set<string>>(new Set());
  const socketRef = useRef<Socket | null>(null);
  const seguirRef = useRef(true);
  const sonidoRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);
  const rutaLayerRef = useRef<L.LayerGroup | null>(null);
  const predLayerRef = useRef<L.LayerGroup | null>(null);
  const recintosLayerRef = useRef<L.LayerGroup | null>(null);
  // El mapa usa canvas para el trazo GPS (más fluido), pero la ruta
  // planificada necesita SVG para animar el tramo y aplicar filtros CSS.
  const rendererRutaRef = useRef<L.SVG | null>(null);
  const rendererPredRef = useRef<L.SVG | null>(null);
  const ajusteRutaRef = useRef<string | null>(null);

  const [estado, setEstado] = useState<'conectando' | 'conectado' | 'desconectado'>('conectando');
  const [total, setTotal] = useState(0);
  const [ultimo, setUltimo] = useState<Punto | null>(null);
  const [choferes, setChoferes] = useState(0);
  const [alertas, setAlertas] = useState<Alerta[]>([]);
  const [rutaId, setRutaId] = useState(rutaInicial || '');
  const [rutaAplicada, setRutaAplicada] = useState(rutaInicial || '');
  const [seguir, setSeguir] = useState(true);
  const [sonido, setSonido] = useState(false);
  const [feedAbierto, setFeedAbierto] = useState(true);
  const [filtroAbierto, setFiltroAbierto] = useState(false);
  const [plan, setPlan] = useState<RutaPlan | null>(null);
  const [pred, setPred] = useState<Prediccion | null>(null);
  const [rutas, setRutas] = useState<RutaResumen[]>([]);
  const [planRutaId, setPlanRutaId] = useState('');
  const [cargandoPlan, setCargandoPlan] = useState(false);
  const [planAbierto, setPlanAbierto] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 900,
  );
  const [plannerAbierto, setPlannerAbierto] = useState(false);
  const [recintos, setRecintos] = useState<Recinto[]>([]);

  const beep = useCallback(() => {
    if (!sonidoRef.current) return;
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      const ctx = audioRef.current || new Ctx();
      audioRef.current = ctx;
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, t);
      osc.frequency.setValueAtTime(660, t + 0.13);
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      osc.connect(gain).connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.34);
    } catch {
      /* audio no disponible */
    }
  }, []);

  // Inicializa el mapa una sola vez
  useEffect(() => {
    if (!contenedor.current) return;
    const mapa = L.map(contenedor.current, {
      center: [-17.3895, -66.1568],
      zoom: 13,
      zoomControl: false,
      preferCanvas: true,
    });
    mapaRef.current = mapa;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
      className: 'map-tiles',
    }).addTo(mapa);

    // Paneles propios: la ruta planificada queda sobre el recorrido en vivo
    // y por debajo de los marcadores interactivos.
    mapa.createPane('rutaPane').style.zIndex = '405';
    mapa.createPane('predPane').style.zIndex = '415';
    mapa.createPane('paradaPane').style.zIndex = '425';

    rendererRutaRef.current = L.svg({ pane: 'rutaPane' });
    rendererPredRef.current = L.svg({ pane: 'predPane' });

    L.control.zoom({ position: 'bottomright' }).addTo(mapa);
    L.control.scale({ position: 'bottomright', imperial: false }).addTo(mapa);

    mapa.on('dragstart', () => {
      seguirRef.current = false;
      setSeguir(false);
    });

    const invalidar = () => mapa.invalidateSize();
    const t1 = window.setTimeout(invalidar, 250);
    const t2 = window.setTimeout(invalidar, 1000);
    const ro = new ResizeObserver(invalidar);
    ro.observe(contenedor.current);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      ro.disconnect();
      mapa.remove();
      mapaRef.current = null;
      capasRef.current.clear();
      vistosRef.current.clear();
    };
  }, []);

  /**
   * Dibuja un punto recibido por WebSocket o cargado del historial.
   * `event_id` evita duplicar el mismo punto si llega por las dos vías.
   */
  const procesarPunto = useCallback((p: Punto, moverMapa = true) => {
    const actual = mapaRef.current;
    if (!actual || !p || !Number.isFinite(p.latitud) || !Number.isFinite(p.longitud)) return;

    const claveEvento = String(p.event_id ?? p.id ?? '');
    if (claveEvento && vistosRef.current.has(claveEvento)) return;
    if (claveEvento) vistosRef.current.add(claveEvento);

    const clave = p.chofer_id || 'sin-chofer';
    const color = colorChofer(clave);
    let capa = capasRef.current.get(clave);

    if (!capa) {
      const halo = L.polyline([], {
        color,
        weight: 12,
        opacity: 0.16,
        lineJoin: 'round',
        lineCap: 'round',
        interactive: false,
      }).addTo(actual);
      const linea = L.polyline([], {
        color,
        weight: 4,
        opacity: 0.92,
        lineJoin: 'round',
        lineCap: 'round',
      }).addTo(actual);
      const marcador = L.marker([p.latitud, p.longitud], {
        icon: L.divIcon({
          className: 'live-marker-wrap',
          html: `<div class="live-marker" style="--marker:${color}"><span class="live-marker__pulse"></span><span class="live-marker__core"></span></div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
        zIndexOffset: 900,
      }).addTo(actual);
      marcador.bindTooltip(`Chofer ${corto(p.chofer_id)}`, {
        direction: 'top',
        offset: [0, -12],
      });
      capa = { halo, linea, marcador };
      capasRef.current.set(clave, capa);
      setChoferes(capasRef.current.size);
    }

    const punto: [number, number] = [p.latitud, p.longitud];
    capa.halo.addLatLng(punto);
    capa.linea.addLatLng(punto);
    capa.marcador.setLatLng(punto);
    capa.marcador.setTooltipContent(
      `Chofer ${corto(p.chofer_id)} · ${(p.velocidad_kmh ?? 0).toFixed(0)} km/h`,
    );

    if (moverMapa && seguirRef.current) {
      actual.panTo(punto, { animate: true, duration: 0.35, easeLinearity: 0.35 });
    }
    setUltimo(p);
    setTotal((t) => t + 1);
  }, []);

  // Backfill: el panel debe mostrar la última posición conocida aunque el
  // teléfono no esté enviando puntos en este momento (rastreo detenido).
  useEffect(() => {
    let cancelado = false;
    const cargar = async () => {
      try {
        const r = await apiFetch('/gps/historial?limit=5000');
        if (!r.ok) return;
        const datos = (await r.json()) as Punto[];
        if (cancelado || !Array.isArray(datos)) return;
        datos.forEach((p) => procesarPunto(p, false));
      } catch {
        /* el backfill es complementario al tiempo real */
      }
    };
    void cargar();
    const t = window.setInterval(() => void cargar(), 30_000);
    return () => {
      cancelado = true;
      window.clearInterval(t);
    };
  }, [procesarPunto]);

  // Conexión en tiempo real
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!mapa) return;

    const socket = io(`${API_URL}/gps`, {
      transports: ['websocket'],
      auth: (cb) => cb({ token: token() || '' }),
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setEstado('conectado');
      if (rutaAplicada) socket.emit('suscribir', { rutaId: rutaAplicada });
    });
    socket.on('disconnect', () => setEstado('desconectado'));
    socket.on('connect_error', () => setEstado('desconectado'));
    socket.on('no_autorizado', () => {
      setEstado('desconectado');
      if (typeof window !== 'undefined') window.location.href = '/login';
    });

    socket.on('punto', (p: Punto) => procesarPunto(p));

    socket.on('alerta', (a: Alerta) => {
      setAlertas((prev) => [a, ...prev].slice(0, 40));
      if (a.estado === 'abierta') beep();
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [rutaAplicada, beep, procesarPunto]);

  // Carga de alertas históricas
  useEffect(() => {
    apiFetch('/alertas')
      .then((r) => (r.ok ? r.json() : []))
      .then((data: Alerta[]) => setAlertas(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  // Catálogo de recintos y rutas planificadas
  useEffect(() => {
    let vivo = true;
    const cargar = async () => {
      try {
        const [ra, rr] = await Promise.all([
          apiFetch('/rutas/activas'),
          apiFetch('/rutas/recintos'),
        ]);
        if (!vivo) return;
        if (ra.ok) {
          const data = (await ra.json()) as RutaResumen[];
          if (Array.isArray(data)) {
            setRutas(data);
            setPlanRutaId((prev) => prev || data[0]?.id || '');
          }
        }
        if (rr.ok) {
          const data = (await rr.json()) as Recinto[];
          if (Array.isArray(data)) setRecintos(data);
        }
      } catch {
        /* sin conexión */
      }
    };
    cargar();
    const timer = window.setInterval(cargar, 30000);
    return () => {
      vivo = false;
      window.clearInterval(timer);
    };
  }, []);

  // Detalle de la ruta planificada seleccionada
  useEffect(() => {
    if (!planRutaId) {
      setPlan(null);
      setPred(null);
      return;
    }
    let vivo = true;
    setCargandoPlan(true);
    apiFetch(`/rutas/${planRutaId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (vivo) setPlan(d);
      })
      .catch(() => {})
      .finally(() => {
        if (vivo) setCargandoPlan(false);
      });
    return () => {
      vivo = false;
    };
  }, [planRutaId]);

  // Proyección a corto plazo (se refresca cada 3 s)
  useEffect(() => {
    if (!planRutaId) {
      setPred(null);
      return;
    }
    let vivo = true;
    let timer = 0;
    const cargar = async () => {
      try {
        const r = await apiFetch(
          `/rutas/${planRutaId}/prediccion?horizonte=90&regresion=300`,
        );
        if (!vivo) return;
        if (r.ok) setPred(await r.json());
      } catch {
        /* se reintenta */
      }
      if (vivo) timer = window.setTimeout(cargar, 3000);
    };
    cargar();
    return () => {
      vivo = false;
      window.clearTimeout(timer);
    };
  }, [planRutaId]);

  const siguienteOrden = pred?.siguienteParada?.orden ?? null;
  const superadasKey = (pred?.paradas ?? [])
    .filter((p) => p.superada)
    .map((p) => p.orden)
    .join(',');

  // Capa de fondo: TODOS los recintos electorales con marcador 3D diferenciado
  // (no interfiere con los pines numerados de la ruta, que van encima).
  useEffect(() => {
    const mapa = mapaRef.current;
    recintosLayerRef.current?.remove();
    recintosLayerRef.current = null;
    if (!mapa || recintos.length === 0) return;

    const grupo = L.layerGroup();
    for (const r of recintos) {
      if (!Number.isFinite(r.latitud) || !Number.isFinite(r.longitud)) continue;
      const m = L.marker([r.latitud, r.longitud], {
        icon: iconoRecinto3d(r.nombre),
        title: `${r.codigo} · ${r.nombre}`,
        zIndexOffset: -2000,
        keyboard: false,
        riseOnHover: true,
      });
      m.bindPopup(
        `<div class="smre-popup-recinto"><strong>${escaparHtml(r.nombre)}</strong>` +
          `<div>${escaparHtml(r.codigo)}</div>` +
          (r.direccion ? `<div>${escaparHtml(r.direccion)}</div>` : '') +
          '</div>',
      );
      grupo.addLayer(m);
    }
    grupo.addTo(mapa);
    recintosLayerRef.current = grupo;
  }, [recintos]);

  // Dibuja la ruta planificada y los recintos numerados
  useEffect(() => {
    const mapa = mapaRef.current;
    rutaLayerRef.current?.remove();
    rutaLayerRef.current = null;
    if (!mapa || !plan || plan.geometria.length < 2) return;

    const superadas = new Set(
      superadasKey ? superadasKey.split(',').map(Number) : [],
    );
    const grupo = L.layerGroup().addTo(mapa);
    const geo = plan.geometria;

    // Sombra + calzada: la ruta se lee igual sobre calles claras u oscuras.
    L.polyline(geo, {
      pane: 'rutaPane',
      renderer: rendererRutaRef.current ?? undefined,
      color: '#0f172a',
      weight: 13,
      opacity: 0.2,
      lineCap: 'round',
      lineJoin: 'round',
      smoothFactor: 0,
      interactive: false,
    }).addTo(grupo);

    L.polyline(geo, {
      pane: 'rutaPane',
      renderer: rendererRutaRef.current ?? undefined,
      color: '#ffffff',
      weight: 10,
      opacity: 0.95,
      lineCap: 'round',
      lineJoin: 'round',
      smoothFactor: 0,
      interactive: false,
    }).addTo(grupo);

    // La geometría pasa por cada recinto: se corta en tramos para pintar
    // el trayecto recorrido, el próximo y los que faltan.
    const cortes: number[] = [];
    let desde = 0;
    for (const p of plan.paradas) {
      let mejor = desde;
      let mejorD = Infinity;
      for (let i = desde; i < geo.length; i++) {
        const dLat = geo[i][0] - p.latitud;
        const dLon = geo[i][1] - p.longitud;
        const d = dLat * dLat + dLon * dLon;
        if (d < mejorD) {
          mejorD = d;
          mejor = i;
        }
      }
      cortes.push(mejor);
      desde = mejor;
    }

    const pintarTramo = (trozo: [number, number][], p?: any) => {
      if (trozo.length < 2) return false;
      const hecho =
        !!p && (p.estado === 'llegado' || superadas.has(p.orden));
      const esSiguiente = !!p && p.orden === siguienteOrden;
      L.polyline(trozo, {
        pane: 'rutaPane',
        renderer: rendererRutaRef.current ?? undefined,
        color: hecho ? '#94a3b8' : esSiguiente ? '#2563eb' : '#1d4ed8',
        weight: esSiguiente ? 6.5 : 5.5,
        opacity: hecho ? 0.75 : 0.95,
        lineCap: 'round',
        lineJoin: 'round',
        smoothFactor: 0,
        className: `smre-ruta-plan${
          esSiguiente ? ' is-next' : hecho ? ' is-done' : ''
        }`,
      }).addTo(grupo);
      return true;
    };

    let inicio = 0;
    let pintados = 0;
    plan.paradas.forEach((p, i) => {
      const fin = cortes[i];
      if (pintarTramo(geo.slice(inicio, fin + 1), p)) pintados++;
      inicio = fin;
    });
    // Sin paradas (o sin cortes válidos) se pinta la ruta completa.
    if (pintados === 0) pintarTramo(geo);

    plan.paradas.forEach((p) => {
      const esSiguiente = p.orden === siguienteOrden;
      const hecho = p.estado === 'llegado';
      const clase = hecho
        ? 'is-done'
        : esSiguiente
          ? 'is-next'
          : superadas.has(p.orden)
            ? 'is-passed'
            : '';
      const icono = L.divIcon({
        className: 'plan-stop-icon',
        html: `<div class="plan-stop ${clase}"><span>${hecho ? '✓' : p.orden}</span></div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      L.marker([p.latitud, p.longitud], {
        icon: icono,
        pane: 'paradaPane',
        zIndexOffset: 600,
      })
        .addTo(grupo)
        .bindTooltip(
          `<b>${p.orden}. ${escaparHtml(p.nombre)}</b><br/>${escaparHtml(p.codigo)}`,
          { direction: 'top', offset: [0, -14] },
        );
    });

    rutaLayerRef.current = grupo;
  }, [plan, siguienteOrden, superadasKey]);

  // Encuadra la ruta al cargarla o al abrir el panel, para que la línea
  // predictiva quede visible y no detrás de los paneles flotantes.
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!mapa || !plan || plan.geometria.length < 2) return;
    const clave = `${plan.id}:${planAbierto}`;
    if (ajusteRutaRef.current === clave) return;

    // Con el panel de ruta abierto, ver la ruta y su línea predictiva tiene
    // prioridad sobre seguir el último GPS: si el seguimiento estaba activo,
    // el mapa se iría tras el vehículo y dejaría la predicción fuera de cuadro.
    if (planAbierto && seguirRef.current) {
      seguirRef.current = false;
      setSeguir(false);
    }
    if (seguirRef.current && capasRef.current.size > 0) return;

    const rutaNueva = (ajusteRutaRef.current || '').split(':')[0] !== plan.id;
    let cancelado = false;

    const encuadrar = () => {
      if (cancelado) return;
      // Si el mapa no sabe su tamaño (el contenedor llegó sin datos), lo
      // vuelve a medir; con el 0x0 el encuadre deja todo fuera de cuadro.
      const tam = mapa.getSize();
      if (tam.x === 0 || tam.y === 0) {
        mapa.invalidateSize(false);
      }
      const cont = mapa.getContainer().getBoundingClientRect();
      const derechaDe = (sel: string) => {
        const el = document.querySelector(sel);
        if (!el) return 0;
        const r = el.getBoundingClientRect();
        return r.width > 0 ? Math.max(0, r.right - cont.left) : 0;
      };
      const panel = planAbierto ? document.querySelector('.map-plan') : null;
      const panelRect = panel?.getBoundingClientRect() ?? null;
      const esMovil = window.innerWidth < 900;

      let izq = derechaDe('.map-status');
      let der = panelRect ? Math.max(0, cont.right - panelRect.left) : 0;
      let arriba = 60;
      let abajo = 60;

      if (esMovil && panelRect) {
        // En móvil el panel va arriba: se reserva su alto y se ignora el ancho.
        izq = 0;
        der = 0;
        arriba = Math.max(60, panelRect.bottom - cont.top + 12);
        abajo = 120;
      } else {
        // Las alertas ocupan la franja inferior izquierda: se reserva su alto
        // para que la ruta quede por encima.
        const alertas = document.querySelector('.alert-feed');
        const altoAlertas = alertas?.getBoundingClientRect().height ?? 0;
        if (altoAlertas > 80) abajo = Math.min(altoAlertas + 20, 210);
      }

      // Leaflet necesita que los márgenes dejen espacio útil.
      const maxX = Math.max(80, cont.width - 80);
      const maxY = Math.max(80, cont.height - 80);
      if (izq + der > maxX) {
        const factor = maxX / (izq + der || 1);
        izq *= factor;
        der *= factor;
      }
      if (arriba + abajo > maxY) {
        const factor = maxY / (arriba + abajo || 1);
        arriba *= factor;
        abajo *= factor;
      }

      mapa.fitBounds(L.latLngBounds(plan.geometria), {
        paddingTopLeft: [izq + 16, arriba + 16],
        paddingBottomRight: [der + 16, abajo + 16],
        maxZoom: 15,
        animate: false,
      });
      ajusteRutaRef.current = clave;

      // Al abrir una ruta nueva dejamos de seguir el último GPS para que la
      // vista no salte y la línea predictiva permanezca encuadrada.
      if (rutaNueva) {
        seguirRef.current = false;
        setSeguir(false);
      }
    };

    // Si el contenedor aún no tiene tamaño (ventana oculta), se espera a
    // que lo tenga para encuadrar: ajustar con 0x0 dejaría el mapa
    // desencuadrado hasta después del primer resize.
    const conTamano = () => {
      const cont = mapa.getContainer().getBoundingClientRect();
      return cont.width > 0 && cont.height > 0;
    };

    if (!conTamano()) {
      const ro = new ResizeObserver(() => {
        if (cancelado || !conTamano()) return;
        ro.disconnect();
        mapa.invalidateSize(false);
        encuadrar();
      });
      ro.observe(mapa.getContainer());
      return () => {
        cancelado = true;
        ro.disconnect();
      };
    }

    // Doble rAF: espera a que el panel y las alertas terminen su layout.
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(encuadrar),
    );
    return () => {
      cancelado = true;
      cancelAnimationFrame(raf);
    };
  }, [plan, planAbierto]);

  // Dibuja la proyección: tramo futuro, posición esperada y desvío
  useEffect(() => {
    const mapa = mapaRef.current;
    predLayerRef.current?.remove();
    predLayerRef.current = null;
    if (!mapa || !pred?.disponible || !pred.proyeccion) return;

    const grupo = L.layerGroup().addTo(mapa);
    const tramo = pred.proyeccion.tramo || [];

    // Predicción estadística a 5 min (regresión): va debajo del tramo
    // cinemático de 90 s para que ambos se distingan.
    const reg = pred.regresion;
    if (reg?.disponible && reg.tramo && reg.tramo.length >= 2) {
      L.polyline(reg.tramo, {
        pane: 'predPane',
        renderer: rendererPredRef.current ?? undefined,
        color: '#f2d27a',
        weight: 4,
        opacity: 0.95,
        lineCap: 'round',
        interactive: false,
        className: 'smre-regresion',
      }).addTo(grupo);
    }

    if (tramo.length >= 2) {
      // Halo tenue para que el tramo proyectado se lea sobre el mapa oscuro.
      L.polyline(tramo, {
        pane: 'predPane',
        renderer: rendererPredRef.current ?? undefined,
        color: '#c9a227',
        weight: 10,
        opacity: 0.22,
        lineCap: 'round',
        interactive: false,
      }).addTo(grupo);

      L.polyline(tramo, {
        pane: 'predPane',
        renderer: rendererPredRef.current ?? undefined,
        color: '#c9a227',
        weight: 5,
        opacity: 0.95,
        dashArray: '1 9',
        lineCap: 'round',
        className: 'smre-proyeccion',
        interactive: false,
      }).addTo(grupo);
    }

    const fin = pred.proyeccion.punto;
    if (fin) {
      L.marker([fin.lat, fin.lon], {
        pane: 'predPane',
        interactive: false,
        zIndexOffset: 800,
        icon: L.divIcon({
          className: 'plan-ghost-wrap',
          html: '<div class="plan-ghost"><span></span></div>',
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
      })
        .addTo(grupo)
        .bindTooltip(
          `Proyección ${pred.proyeccion.horizonteSegundos} s · ${pred.proyeccion.distanciaMetros} m`,
          { direction: 'top', offset: [0, -12], permanent: false },
        );
    }

    // Punto final de la regresión a 5 min, con etiqueta.
    if (reg?.disponible && reg.punto) {
      const minutosReg = Math.round((reg.horizonteSegundos ?? 300) / 60);
      L.marker([reg.punto.lat, reg.punto.lon], {
        pane: 'predPane',
        interactive: false,
        zIndexOffset: 900,
        icon: L.divIcon({
          className: 'plan-reg-wrap',
          html: `<div class="plan-reg-marker"><span>${minutosReg} min</span></div>`,
          iconSize: [64, 26],
          iconAnchor: [32, 13],
        }),
      })
        .addTo(grupo)
        .bindTooltip(
          `Regresión ${minutosReg} min · ${reg.avanceM} m · R² ${reg.r2?.toFixed(2) ?? '—'}`,
          { direction: 'top', offset: [0, -14], permanent: false },
        );
    }

    if (
      pred.actual &&
      pred.puntoRuta &&
      (pred.desvioMetros ?? 0) > 120
    ) {
      L.polyline(
        [
          [pred.actual.lat, pred.actual.lon],
          [pred.puntoRuta.lat, pred.puntoRuta.lon],
        ],
        {
          pane: 'predPane',
          renderer: rendererPredRef.current ?? undefined,
          color: '#dc2626',
          weight: 2.5,
          opacity: 0.9,
          dashArray: '5 6',
          interactive: false,
        },
      ).addTo(grupo);
    }

    predLayerRef.current = grupo;
  }, [pred]);

  const centrar = () => {
    const mapa = mapaRef.current;
    if (!mapa) return;
    const puntos: [number, number][] = [];
    capasRef.current.forEach((c) => {
      c.linea.getLatLngs().forEach((ll) => {
        const v = ll as L.LatLng;
        puntos.push([v.lat, v.lng]);
      });
    });
    if (puntos.length === 0) {
      mapa.setView([-17.3895, -66.1568], 13);
      return;
    }
    mapa.fitBounds(L.latLngBounds(puntos), { padding: [50, 50], maxZoom: 16 });
    seguirRef.current = true;
    setSeguir(true);
  };

  const limpiarCapas = () => {
    capasRef.current.forEach((c) => {
      c.halo.remove();
      c.linea.remove();
      c.marcador.remove();
    });
    capasRef.current.clear();
    setChoferes(0);
    setTotal(0);
    setUltimo(null);
  };

  const aplicarRuta = () => {
    const id = rutaId.trim();
    setRutaAplicada(id);
    setPlanRutaId(id);
    limpiarCapas();
    setFiltroAbierto(false);
    const socket = socketRef.current;
    if (socket?.connected) {
      if (id) socket.emit('suscribir', { rutaId: id });
      else socket.emit('suscribir', {});
    }
  };

  const limpiarRuta = () => {
    setRutaId('');
    setRutaAplicada('');
    setPlanRutaId('');
    limpiarCapas();
    setFiltroAbierto(false);
    const socket = socketRef.current;
    if (socket?.connected) socket.emit('suscribir', {});
  };

  const seleccionarRutaPlan = (id: string) => {
    setPlanRutaId(id);
    setRutaId(id);
    setRutaAplicada(id);
    limpiarCapas();
    const socket = socketRef.current;
    if (socket?.connected) {
      if (id) socket.emit('suscribir', { rutaId: id });
      else socket.emit('suscribir', {});
    }
  };

  const rutaCreada = (ruta: RutaPlan) => {
    setPlannerAbierto(false);
    setPlan(ruta);
    setPlanRutaId(ruta.id);
    setRutaId(ruta.id);
    setRutaAplicada(ruta.id);
    setPlanAbierto(true);
    limpiarCapas();

    const socket = socketRef.current;
    if (socket?.connected) socket.emit('suscribir', { rutaId: ruta.id });

    const mapa = mapaRef.current;
    if (mapa && ruta.geometria.length > 1) {
      // El efecto de encuadre ajusta la vista con los paneles ya montados.
      seguirRef.current = false;
      setSeguir(false);
    }

    apiFetch('/rutas/activas')
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setRutas(data);
      })
      .catch(() => {});
  };

  const alternarSeguir = () => {
    const next = !seguir;
    setSeguir(next);
    seguirRef.current = next;
    if (next && ultimo) {
      mapaRef.current?.panTo([ultimo.latitud, ultimo.longitud], { animate: true });
    }
  };

  const alternarSonido = () => {
    const next = !sonido;
    setSonido(next);
    sonidoRef.current = next;
    if (next) beep();
  };

  const abiertas = alertas.filter((a) => a.estado === 'abierta').length;

  return (
    <div className="map-view">
      <div ref={contenedor} className="map-canvas" />

      {/* Estado del monitoreo */}
      <div className="map-status glass" role="status" aria-live="polite">
        <div className="map-status__title">
          <span className={`live-dot ${estado === 'conectado' ? 'is-ok' : estado === 'conectando' ? 'is-warn' : 'is-off'}`} />
          Monitoreo en vivo
          <span className={`badge ${estado === 'conectado' ? 'badge-ok' : estado === 'conectando' ? 'badge-warn' : 'badge-danger'}`} style={{ marginLeft: 'auto' }}>
            {estado}
          </span>
        </div>
        <div className="map-status__grid">
          <div className="map-stat">
            <div className="map-stat__label">Puntos</div>
            <div className="map-stat__value tabular">{total.toLocaleString('es-BO')}</div>
          </div>
          <div className="map-stat">
            <div className="map-stat__label">Choferes</div>
            <div className="map-stat__value tabular">{choferes}</div>
          </div>
          <div className="map-stat">
            <div className="map-stat__label">Velocidad</div>
            <div className="map-stat__value tabular">
              {ultimo?.velocidad_kmh != null ? `${ultimo.velocidad_kmh.toFixed(0)} km/h` : '—'}
            </div>
          </div>
          <div className="map-stat">
            <div className="map-stat__label">Último punto</div>
            <div className="map-stat__value" style={{ fontSize: 13 }}>
              {hora(ultimo?.timestamp_evento)}
            </div>
          </div>
        </div>
        {ultimo && (
          <div className="map-status__coords mono">
            {ultimo.latitud.toFixed(5)}, {ultimo.longitud.toFixed(5)}
          </div>
        )}
      </div>

      {/* Herramientas · escritorio */}
      <div className="map-toolbar map-toolbar--desktop">
        <input
          className="input"
          value={rutaId}
          onChange={(e) => setRutaId(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') aplicarRuta();
          }}
          placeholder="Filtrar por ruta (UUID)"
          aria-label="Filtrar por ruta"
        />
        <button type="button" className="btn btn-primary" onClick={aplicarRuta}>
          Filtrar
        </button>
        <button type="button" className="btn btn-outline" onClick={centrar} title="Ver todas las rutas">
          Centrar
        </button>
        <button
          type="button"
          className={`btn ${seguir ? 'btn-primary' : 'btn-outline'}`}
          onClick={alternarSeguir}
          aria-pressed={seguir}
          title="Seguir al último punto"
        >
          Seguir
        </button>
        <button
          type="button"
          className={`btn ${planAbierto ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setPlanAbierto((v) => !v)}
          aria-pressed={planAbierto}
          title="Ruta planificada y proyección"
        >
          <IconRoute />
          Ruta
        </button>
        <button
          type="button"
          className="btn btn-gold"
          onClick={() => setPlannerAbierto(true)}
          title="Planificar ruta por recintos"
        >
          <IconPlus />
          Planificar
        </button>
        <button
          type="button"
          className={`btn ${sonido ? 'btn-gold' : 'btn-outline'}`}
          onClick={alternarSonido}
          aria-pressed={sonido}
          aria-label={sonido ? 'Desactivar sonido de alertas' : 'Activar sonido de alertas'}
          title={sonido ? 'Desactivar sonido de alertas' : 'Activar sonido de alertas'}
        >
          <IconBell off={!sonido} />
          Sonido
        </button>
      </div>

      {/* Herramientas · móvil */}
      <div className="map-toolbar map-toolbar--mobile">
        <button
          type="button"
          className={`btn btn-icon ${filtroAbierto ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setFiltroAbierto((v) => !v)}
          aria-label="Filtrar por ruta"
          aria-expanded={filtroAbierto}
          title="Filtrar por ruta"
        >
          <IconFilter />
        </button>
        <button
          type="button"
          className="btn btn-icon btn-outline"
          onClick={centrar}
          aria-label="Centrar todas las rutas"
          title="Centrar todas las rutas"
        >
          <IconTarget />
        </button>
        <button
          type="button"
          className={`btn btn-icon ${seguir ? 'btn-primary' : 'btn-outline'}`}
          onClick={alternarSeguir}
          aria-pressed={seguir}
          aria-label="Seguir al último punto"
          title="Seguir al último punto"
        >
          <IconFollow />
        </button>
        <button
          type="button"
          className={`btn btn-icon ${sonido ? 'btn-gold' : 'btn-outline'}`}
          onClick={alternarSonido}
          aria-pressed={sonido}
          aria-label={sonido ? 'Desactivar sonido de alertas' : 'Activar sonido de alertas'}
          title={sonido ? 'Desactivar sonido de alertas' : 'Activar sonido de alertas'}
        >
          <IconBell off={!sonido} />
        </button>
        <button
          type="button"
          className={`btn btn-icon ${planAbierto ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setPlanAbierto((v) => !v)}
          aria-pressed={planAbierto}
          aria-label="Ruta planificada y proyección"
          title="Ruta planificada y proyección"
        >
          <IconRoute />
        </button>
        <button
          type="button"
          className="btn btn-icon btn-gold"
          onClick={() => setPlannerAbierto(true)}
          aria-label="Planificar ruta por recintos"
          title="Planificar ruta por recintos"
        >
          <IconPlus />
        </button>
      </div>

      {filtroAbierto && (
        <div className="map-filter-pop glass">
          <label className="field">
            <span className="label">Filtrar por ruta</span>
            <input
              className="input"
              value={rutaId}
              onChange={(e) => setRutaId(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') aplicarRuta();
              }}
              placeholder="UUID de la ruta"
            />
          </label>
          <div className="row">
            <button type="button" className="btn btn-primary grow" onClick={aplicarRuta}>
              Aplicar
            </button>
            <button type="button" className="btn btn-outline" onClick={limpiarRuta}>
              Limpiar
            </button>
          </div>
        </div>
      )}

      {/* Alertas */}
      <div className={`alert-feed glass ${feedAbierto ? '' : 'is-collapsed'}`}>
        <div className="alert-feed__head">
          <span className={`live-dot ${abiertas > 0 ? 'is-danger' : 'is-ok'}`} />
          Alertas
          <span className="badge badge-danger">{abiertas} abiertas</span>
          <button
            type="button"
            className="btn btn-ghost btn-sm alert-feed__toggle"
            onClick={() => setFeedAbierto((v) => !v)}
            aria-expanded={feedAbierto}
          >
            {feedAbierto ? 'Ocultar' : 'Mostrar'}
          </button>
        </div>
        <div className="alert-feed__list">
          {alertas.length === 0 && (
            <div className="empty" style={{ padding: '22px 14px' }}>
              Sin alertas registradas
            </div>
          )}
          {alertas.map((a) => (
            <div key={a.id} className={`alert-item ${a.estado === 'abierta' ? '' : 'is-closed'}`}>
              <div className="alert-item__top">
                <span className="alert-dot" style={{ color: SEVERIDAD[a.severidad] || 'var(--text-3)' }} />
                <span className="alert-item__type">{TIPO_ALERTA[a.tipo] || a.tipo}</span>
                <span className="badge" style={{ marginLeft: 'auto' }}>
                  {hora(a.creada_en)}
                </span>
              </div>
              <div className="alert-item__msg">{a.mensaje || 'Sin detalle'}</div>
            </div>
          ))}
        </div>
      </div>

      <PlanRutaPanel
        plan={plan}
        pred={pred}
        rutas={rutas}
        abierto={planAbierto}
        cargando={cargandoPlan}
        onToggle={() => setPlanAbierto(false)}
        onSeleccionar={seleccionarRutaPlan}
        onPlanificar={() => setPlannerAbierto(true)}
      />

      {plannerAbierto && (
        <PlanificarRutaModal
          recintos={recintos}
          choferId={ultimo?.chofer_id || plan?.choferId || null}
          origen={
            ultimo
              ? { lat: ultimo.latitud, lon: ultimo.longitud }
              : null
          }
          onClose={() => setPlannerAbierto(false)}
          onCreada={rutaCreada}
        />
      )}
    </div>
  );
}
