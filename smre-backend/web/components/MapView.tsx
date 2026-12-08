import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { apiFetch, API_URL } from '../lib/api';
import { SEVERIDAD, TIPO_ALERTA } from '../lib/alertas';
import { token } from '../lib/auth';
import { demoActivo, iniciarSimulacro } from '../lib/demo';

/**
 * Mapa en vivo: el recorrido GPS de cada dispositivo tal cual llega, su
 * posición actual y las alertas. La ruta asignada se superpone sólo cuando se
 * pide con el botón «Ruta». Los filtros de zona muestran sólo los vehículos
 * con paradas en esa circunscripción, provincia o municipio.
 */

type LatLon = [number, number];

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
  puntos: LatLon[];
  /** Animación en curso del marcador (demo). */
  anim?: number;
};

/** Desliza el marcador hasta `destino` en `ms`, en lugar de saltar. */
function deslizar(capa: Capa, destino: LatLon, ms: number) {
  if (capa.anim) cancelAnimationFrame(capa.anim);
  const desde = capa.marcador.getLatLng();
  const t0 = performance.now();
  const paso = (ahora: number) => {
    const f = Math.min(1, (ahora - t0) / ms);
    capa.marcador.setLatLng([desde.lat + (destino[0] - desde.lat) * f, desde.lng + (destino[1] - desde.lng) * f]);
    capa.anim = f < 1 ? requestAnimationFrame(paso) : undefined;
  };
  capa.anim = requestAnimationFrame(paso);
}

type Zona = { circunscripcion: number | null; provincia: string | null; municipio: string | null };

type RutaMapa = {
  id: string;
  codigo: string;
  placa: string | null;
  geometria: LatLon[];
  paradas: { orden: number; nombre: string; latitud: number; longitud: number }[];
  notarios: { choferId: string; nombre: string; recinto: string | null }[];
};

/** Colores del recorrido de cada dispositivo. */
// Mismo orden de siempre: cada dispositivo conserva su color (el hash elige el índice).
const PALETA = ['#2563eb', '#0ea5c6', '#c9a227', '#16a34a', '#dc2626', '#7c3aed', '#db2777', '#0891b2'];
/** Colores de las rutas superpuestas. */
const PALETA_RUTA = ['#3b82f6', '#06b6d4', '#a855f7', '#14b8a6', '#6366f1', '#0ea5e9'];

/** Ícono del recinto electoral: una casita blanca sobre un cuadro del color de la ruta. */
const iconosRecinto = new Map<string, L.DivIcon>();
function iconoRecinto(color: string): L.DivIcon {
  let icono = iconosRecinto.get(color);
  if (!icono) {
    icono = L.divIcon({
      className: 'recinto-marker-wrap',
      html:
        `<div class="recinto-marker" style="--recinto:${color}">` +
        '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">' +
        '<path d="M12 3 2.5 11.2h2.8V21h5v-5.6h3.4V21h5v-9.8h2.8z" fill="#fff"/></svg></div>',
      iconSize: [24, 24],
      iconAnchor: [12, 12],
    });
    iconosRecinto.set(color, icono);
  }
  return icono;
}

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

function IconPlay() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M7 4.5v15l12-7.5-12-7.5Z" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  );
}

function escaparHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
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

export default function MapView() {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capasRef = useRef<Map<string, Capa>>(new Map());
  const vistosRef = useRef<Set<string>>(new Set());
  const seguirRef = useRef(true);
  const sonidoRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);
  const rutaLayerRef = useRef<L.LayerGroup | null>(null);
  /** Dispositivos visibles (null = todos). */
  const visiblesRef = useRef<Set<string> | null>(null);
  const nombresRef = useRef<Map<string, string>>(new Map());

  const [alertas, setAlertas] = useState<Alerta[]>([]);
  const [seguir, setSeguir] = useState(true);
  const [sonido, setSonido] = useState(false);
  const [mostrarRuta, setMostrarRuta] = useState(false);
  const [feedAbierto, setFeedAbierto] = useState(true);
  const [filtroAbierto, setFiltroAbierto] = useState(false);
  const [zonas, setZonas] = useState<Zona[]>([]);
  const [fCirc, setFCirc] = useState('');
  const [fProv, setFProv] = useState('');
  const [fMun, setFMun] = useState('');
  const [rutas, setRutas] = useState<RutaMapa[]>([]);
  const [rutaAislada, setRutaAislada] = useState('');
  const [demo] = useState(() => demoActivo());
  const [simulacro, setSimulacro] = useState<{ total: number; enCdl: number; enCamino: number; llegaron: number; origen: string } | null>(null);
  const corridaRef = useRef<number | null>(null);
  const hayFiltroZona = !!(fCirc || fProv || fMun);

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

    // La ruta va debajo del recorrido GPS; las paradas, encima de ambos.
    mapa.createPane('rutaPane').style.zIndex = '395';
    mapa.createPane('paradaPane').style.zIndex = '425';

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

  /** Muestra u oculta el recorrido de un dispositivo según el filtro de zona. */
  const aplicarVisibilidad = useCallback((clave: string, capa: Capa) => {
    const mapa = mapaRef.current;
    if (!mapa) return;
    const visible = !visiblesRef.current || visiblesRef.current.has(clave);
    for (const l of [capa.halo, capa.linea, capa.marcador]) {
      if (visible && !mapa.hasLayer(l)) l.addTo(mapa);
      if (!visible && mapa.hasLayer(l)) l.remove();
    }
  }, []);

  /**
   * Agrega un punto recibido por WebSocket o cargado del historial.
   * `event_id` evita duplicar el mismo punto si llega por las dos vías.
   */
  const procesarPunto = useCallback((p: Punto, moverMapa = true, suave = false) => {
    const mapa = mapaRef.current;
    if (!mapa || !p || !Number.isFinite(p.latitud) || !Number.isFinite(p.longitud)) return;

    const claveEvento = String(p.event_id ?? p.id ?? '');
    if (claveEvento && vistosRef.current.has(claveEvento)) return;
    if (claveEvento) vistosRef.current.add(claveEvento);

    const clave = p.chofer_id || 'sin-chofer';
    let capa = capasRef.current.get(clave);
    if (!capa) {
      const color = colorChofer(clave);
      const halo = L.polyline([], { color, weight: 16, opacity: 0.18, lineJoin: 'round', lineCap: 'round', interactive: false });
      const linea = L.polyline([], { color, weight: 7, opacity: 0.95, lineJoin: 'round', lineCap: 'round' });
      const marcador = L.marker([p.latitud, p.longitud], {
        icon: L.divIcon({
          className: 'live-marker-wrap',
          html: `<div class="live-marker" style="--marker:${color}"><span class="live-marker__pulse"></span><span class="live-marker__core"></span></div>`,
          iconSize: [20, 20],
          iconAnchor: [10, 10],
        }),
        zIndexOffset: 900,
      });
      marcador.bindTooltip('', { direction: 'top', offset: [0, -12] });
      capa = { halo, linea, marcador, puntos: [] };
      capasRef.current.set(clave, capa);
      aplicarVisibilidad(clave, capa);
    }

    const punto: LatLon = [p.latitud, p.longitud];
    capa.puntos.push(punto);
    capa.halo.addLatLng(punto);
    capa.linea.addLatLng(punto);
    if (suave && capa.puntos.length > 1) deslizar(capa, punto, 950);
    else capa.marcador.setLatLng(punto);
    const nombre = nombresRef.current.get(clave) ?? `Dispositivo ${corto(p.chofer_id)}`;
    capa.marcador.setTooltipContent(
      `<b>${escaparHtml(nombre)}</b><br/>${(p.velocidad_kmh ?? 0).toFixed(0)} km/h · ${hora(p.timestamp_evento)}`,
    );

    const visible = !visiblesRef.current || visiblesRef.current.has(clave);
    if (moverMapa && seguirRef.current && visible) {
      mapa.panTo(punto, { animate: true, duration: 0.35, easeLinearity: 0.35 });
    }
  }, [aplicarVisibilidad]);

  // Historial reciente: la última posición conocida aunque el teléfono no esté
  // enviando puntos en este momento.
  useEffect(() => {
    if (demo) return;
    let cancelado = false;
    const cargar = async () => {
      try {
        const r = await apiFetch('/gps/historial?limit=5000');
        if (!r.ok) return;
        const datos = (await r.json()) as Punto[];
        if (cancelado || !Array.isArray(datos)) return;
        datos.forEach((p) => procesarPunto(p, false));
      } catch {
        /* el historial complementa al tiempo real */
      }
    };
    void cargar();
    const t = window.setInterval(() => void cargar(), 30_000);
    return () => {
      cancelado = true;
      window.clearInterval(t);
    };
  }, [demo, procesarPunto]);

  // Tiempo real
  useEffect(() => {
    if (demo) return;
    const socket = io(`${API_URL}/gps`, {
      transports: ['websocket'],
      auth: (cb) => cb({ token: token() || '' }),
    });
    socket.on('no_autorizado', () => {
      if (typeof window !== 'undefined') window.location.href = '/login';
    });
    socket.on('punto', (p: Punto) => procesarPunto(p));
    socket.on('alerta', (a: Alerta) => {
      setAlertas((prev) => [a, ...prev].slice(0, 40));
      if (a.estado === 'abierta') beep();
    });
    return () => {
      socket.disconnect();
    };
  }, [demo, beep, procesarPunto]);

  /** Borra los recorridos dibujados (al empezar otra corrida del simulacro). */
  const limpiarRecorridos = useCallback(() => {
    capasRef.current.forEach((c) => {
      if (c.anim) cancelAnimationFrame(c.anim);
      c.halo.remove();
      c.linea.remove();
      c.marcador.remove();
    });
    capasRef.current.clear();
    vistosRef.current.clear();
  }, []);

  // Demo: los vehículos de prueba avanzan cada segundo y las alertas aparecen
  // a medida que pasan por su ruta.
  useEffect(() => {
    if (!demo) return;
    let vivo = true;
    let vuelta = 0;
    let desde = 0;
    const paso = async () => {
      try {
        const est = await apiFetch('/demo/estado').then((r) => r.json());
        if (!vivo) return;
        if (corridaRef.current !== null && corridaRef.current !== est.corrida) {
          limpiarRecorridos();
          desde = 0;
        }
        corridaRef.current = est.corrida;
        setSimulacro(est);
        // Sólo los puntos nuevos desde la última consulta.
        const pedido = Date.now();
        const pts = (await apiFetch(`/gps/historial?desde=${desde}`).then((r) => r.json())) as Punto[];
        desde = pedido - 1_500;
        if (!vivo) return;
        pts.forEach((p) => procesarPunto(p, false, vuelta > 0));
        // La primera vez se encuadra todo el despliegue de prueba.
        if (vuelta === 0 && pts.length > 1 && mapaRef.current) {
          mapaRef.current.fitBounds(L.latLngBounds(pts.map((p) => [p.latitud, p.longitud] as LatLon)), { padding: [60, 60], maxZoom: 15 });
          seguirRef.current = false;
          setSeguir(false);
        }
        if (vuelta++ % 4 === 0) {
          const al = (await apiFetch('/alertas?limite=40').then((r) => r.json())) as Alerta[];
          if (!vivo) return;
          setAlertas((prev) => {
            if (al.some((a) => a.estado === 'abierta' && !prev.some((x) => x.id === a.id))) beep();
            return al;
          });
        }
      } catch {
        /* la demo sigue en el próximo paso */
      }
    };
    void paso();
    const t = window.setInterval(() => void paso(), 1_000);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [demo, beep, procesarPunto, limpiarRecorridos]);

  // Alertas recientes
  useEffect(() => {
    apiFetch('/alertas?limite=40')
      .then((r) => (r.ok ? r.json() : []))
      .then((data: Alerta[]) => setAlertas(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

  // Rutas activas (todas o las de la zona elegida): sus notarios dicen qué
  // dispositivos se ven, y su trazado se dibuja si se pide con «Ruta».
  useEffect(() => {
    let vivo = true;
    const q = new URLSearchParams();
    if (fCirc) q.set('circunscripcion', fCirc);
    if (fProv) q.set('provincia', fProv);
    if (fMun) q.set('municipio', fMun);
    if (!hayFiltroZona) q.set('todas', '1');
    const cargar = () =>
      apiFetch(`/despliegue/rutas-mapa?${q}`)
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!vivo || !d) return;
          if (Array.isArray(d.zonas)) setZonas(d.zonas);
          if (Array.isArray(d.rutas)) setRutas(d.rutas);
        })
        .catch(() => {});
    void cargar();
    const t = window.setInterval(() => void cargar(), 60_000);
    return () => {
      vivo = false;
      window.clearInterval(t);
    };
  }, [fCirc, fProv, fMun, hayFiltroZona]);

  // Qué dispositivos se ven
  useEffect(() => {
    const nombres = new Map<string, string>();
    for (const r of rutas) {
      for (const n of r.notarios) nombres.set(n.choferId, `${n.nombre}${r.placa ? ` · ${r.placa}` : ''}`);
    }
    nombresRef.current = nombres;
    const lista = rutaAislada ? rutas.filter((r) => r.id === rutaAislada) : hayFiltroZona ? rutas : null;
    visiblesRef.current = lista ? new Set(lista.flatMap((r) => r.notarios.map((n) => n.choferId))) : null;
    capasRef.current.forEach((capa, clave) => aplicarVisibilidad(clave, capa));
  }, [rutas, rutaAislada, hayFiltroZona, aplicarVisibilidad]);

  // Ruta superpuesta (sólo con «Ruta» activo). Clic en una: queda sólo esa.
  useEffect(() => {
    const mapa = mapaRef.current;
    rutaLayerRef.current?.remove();
    rutaLayerRef.current = null;
    if (!mapa || !mostrarRuta) return;
    const grupo = L.layerGroup().addTo(mapa);
    const lista = rutaAislada ? rutas.filter((r) => r.id === rutaAislada) : rutas;
    lista.forEach((r, i) => {
      if (r.geometria.length < 2) return;
      const color = PALETA_RUTA[i % PALETA_RUTA.length];
      const nombre = escaparHtml(r.placa ?? r.codigo);
      const detalle =
        `<b>Ruta ${nombre}</b><br/>` +
        r.paradas.map((p) => `${p.orden}. ${escaparHtml(p.nombre)}`).join('<br/>') +
        (rutaAislada ? '' : '<br/><i>Clic para ver sólo esta ruta</i>');
      L.polyline(r.geometria, { pane: 'rutaPane', color, weight: 5, opacity: 0.55, lineCap: 'round', lineJoin: 'round', dashArray: '10 8' })
        .bindTooltip(detalle, { sticky: true })
        .on('click', () => setRutaAislada(r.id))
        .addTo(grupo);
      // Línea invisible más ancha: facilita el clic.
      L.polyline(r.geometria, { pane: 'rutaPane', color, weight: 18, opacity: 0 })
        .on('click', () => setRutaAislada(r.id))
        .addTo(grupo);
      for (const p of r.paradas) {
        // Recinto: casita del color de la ruta, para no confundirlo con el GPS de un notario.
        L.marker([p.latitud, p.longitud], { pane: 'paradaPane', icon: iconoRecinto(color), keyboard: false })
          .bindTooltip(`<b>${p.orden}. ${escaparHtml(p.nombre)}</b><br/>Ruta ${nombre}`, { direction: 'top', offset: [0, -14] })
          .addTo(grupo);
      }
    });
    rutaLayerRef.current = grupo;
  }, [mostrarRuta, rutas, rutaAislada]);

  // Al cambiar la zona o aislar una ruta, se encuadran sus recorridos.
  const centrar = useCallback(() => {
    const mapa = mapaRef.current;
    if (!mapa) return;
    const pts: LatLon[] = [];
    capasRef.current.forEach((c, clave) => {
      if (!visiblesRef.current || visiblesRef.current.has(clave)) pts.push(...c.puntos);
    });
    if (mostrarRuta) {
      for (const r of rutaAislada ? rutas.filter((x) => x.id === rutaAislada) : rutas) pts.push(...r.geometria);
    }
    if (pts.length === 0) return;
    seguirRef.current = false;
    setSeguir(false);
    mapa.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 16 });
  }, [mostrarRuta, rutas, rutaAislada]);

  useEffect(() => {
    if (hayFiltroZona || rutaAislada) centrar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rutas, rutaAislada]);

  const cambiarZona = (circ: string, prov: string, mun: string) => {
    setFCirc(circ);
    setFProv(prov);
    setFMun(mun);
    setRutaAislada('');
  };
  const limpiarZona = () => cambiarZona('', '', '');

  const circunscripciones = Array.from(
    new Set(zonas.map((z) => z.circunscripcion).filter((c): c is number => c != null)),
  ).sort((a, b) => a - b);
  const provincias = Array.from(
    new Set(
      zonas
        .filter((z) => !fCirc || String(z.circunscripcion) === fCirc)
        .map((z) => z.provincia)
        .filter((p): p is string => !!p),
    ),
  ).sort();
  const municipios = Array.from(
    new Set(
      zonas
        .filter((z) => (!fCirc || String(z.circunscripcion) === fCirc) && (!fProv || z.provincia === fProv))
        .map((z) => z.municipio)
        .filter((m): m is string => !!m),
    ),
  ).sort();
  const aislada = rutas.find((r) => r.id === rutaAislada) ?? null;

  const filtrosZona = (
    <>
      <select className="select" value={fCirc} onChange={(e) => cambiarZona(e.target.value, '', '')} aria-label="Circunscripción">
        <option value="">Todas las circunscripciones</option>
        {circunscripciones.map((c) => (
          <option key={c} value={String(c)}>Circunscripción {c}</option>
        ))}
      </select>
      <select className="select" value={fProv} onChange={(e) => cambiarZona(fCirc, e.target.value, '')} aria-label="Provincia">
        <option value="">Todas las provincias</option>
        {provincias.map((p) => (
          <option key={p} value={p}>{p}</option>
        ))}
      </select>
      <select className="select" value={fMun} onChange={(e) => cambiarZona(fCirc, fProv, e.target.value)} aria-label="Municipio">
        <option value="">Todos los municipios</option>
        {municipios.map((m) => (
          <option key={m} value={m}>{m}</option>
        ))}
      </select>
    </>
  );

  const alternarSeguir = () => {
    const next = !seguir;
    setSeguir(next);
    seguirRef.current = next;
  };

  const alternarSonido = () => {
    const next = !sonido;
    setSonido(next);
    sonidoRef.current = next;
    if (next) beep();
  };

  /** Simulacro: todos vuelven al CDL y salen hacia sus recintos con la ruta a la vista. */
  const probarRutas = () => {
    iniciarSimulacro();
    limpiarRecorridos();
    setAlertas([]);
    setRutaAislada('');
    setMostrarRuta(true);
    seguirRef.current = false;
    setSeguir(false);
    const mapa = mapaRef.current;
    const pts = rutas.flatMap((r) => r.geometria);
    if (mapa && pts.length > 1) mapa.fitBounds(L.latLngBounds(pts), { padding: [60, 60], maxZoom: 15 });
  };

  const abiertas = alertas.filter((a) => a.estado === 'abierta').length;
  const textoRuta = mostrarRuta ? 'Ocultar la ruta asignada' : 'Mostrar la ruta asignada';

  return (
    <div className="map-view">
      <div ref={contenedor} className="map-canvas" />

      {/* Herramientas · escritorio */}
      <div className="map-toolbar map-toolbar--desktop">
        {filtrosZona}
        {hayFiltroZona && (
          <button type="button" className="btn btn-outline" onClick={limpiarZona}>
            Limpiar
          </button>
        )}
        <button
          type="button"
          className={`btn ${mostrarRuta ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setMostrarRuta((v) => !v)}
          aria-pressed={mostrarRuta}
          title={textoRuta}
        >
          <IconRoute />
          Ruta
        </button>
        <button type="button" className="btn btn-outline" onClick={centrar} title="Encuadrar los recorridos">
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
          className={`btn ${sonido ? 'btn-gold' : 'btn-outline'}`}
          onClick={alternarSonido}
          aria-pressed={sonido}
          aria-label={sonido ? 'Desactivar sonido de alertas' : 'Activar sonido de alertas'}
          title={sonido ? 'Desactivar sonido de alertas' : 'Activar sonido de alertas'}
        >
          <IconBell off={!sonido} />
          Sonido
        </button>
        {demo && (
          <button type="button" className="btn btn-gold" onClick={probarRutas} title="Todos los vehículos salen del CDL hacia sus recintos">
            <IconPlay />
            Probar las rutas
          </button>
        )}
      </div>

      {/* Herramientas · móvil */}
      <div className="map-toolbar map-toolbar--mobile">
        <button
          type="button"
          className={`btn btn-icon ${filtroAbierto || hayFiltroZona ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setFiltroAbierto((v) => !v)}
          aria-label="Filtrar por zona"
          aria-expanded={filtroAbierto}
          title="Filtrar por zona"
        >
          <IconFilter />
        </button>
        <button
          type="button"
          className={`btn btn-icon ${mostrarRuta ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setMostrarRuta((v) => !v)}
          aria-pressed={mostrarRuta}
          aria-label={textoRuta}
          title={textoRuta}
        >
          <IconRoute />
        </button>
        <button type="button" className="btn btn-icon btn-outline" onClick={centrar} aria-label="Encuadrar los recorridos" title="Encuadrar los recorridos">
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
        {demo && (
          <button type="button" className="btn btn-icon btn-gold" onClick={probarRutas} aria-label="Probar las rutas" title="Probar las rutas">
            <IconPlay />
          </button>
        )}
      </div>

      {filtroAbierto && (
        <div className="map-filter-pop glass">
          <span className="label">Filtrar por zona</span>
          {filtrosZona}
          <div className="row">
            <button type="button" className="btn btn-primary grow" onClick={() => setFiltroAbierto(false)}>
              Listo
            </button>
            <button type="button" className="btn btn-outline" onClick={limpiarZona}>
              Limpiar
            </button>
          </div>
        </div>
      )}

      {demo && simulacro && !hayFiltroZona && !aislada && (
        <div className="map-zona glass" role="status" aria-live="polite">
          <span>
            <b>Demo</b> · {simulacro.enCdl} en el CDL · {simulacro.enCamino} en camino · {simulacro.llegaron} de {simulacro.total} llegaron
          </span>
        </div>
      )}

      {(hayFiltroZona || aislada) && (
        <div className="map-zona glass" role="status">
          {aislada ? (
            <>
              <span>
                Sólo la ruta <b>{aislada.placa ?? aislada.codigo}</b>
              </span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRutaAislada('')}>
                Ver todas
              </button>
            </>
          ) : (
            <span>
              {rutas.length} vehículo{rutas.length === 1 ? '' : 's'} en{' '}
              {[fMun, fProv, fCirc && `circunscripción ${fCirc}`].filter(Boolean)[0]}
            </span>
          )}
        </div>
      )}

      {/* Alertas */}
      <div className={`alert-feed glass ${feedAbierto ? '' : 'is-collapsed'}`}>
        <div className="alert-feed__head">
          <span className={`live-dot ${abiertas > 0 ? 'is-danger' : 'is-ok'}`} />
          Alertas
          <span className="badge badge-danger">{abiertas} abiertas</span>
          <Link href="/alertas" className="btn btn-ghost btn-sm" style={{ marginLeft: 'auto' }}>
            Ver todas
          </Link>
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
    </div>
  );
}
