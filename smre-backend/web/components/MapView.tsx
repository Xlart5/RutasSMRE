import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { apiFetch, API_URL } from '../lib/api';
import { token } from '../lib/auth';

type Punto = {
  id: string;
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
  const socketRef = useRef<Socket | null>(null);
  const seguirRef = useRef(true);
  const sonidoRef = useRef(false);
  const audioRef = useRef<AudioContext | null>(null);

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
    };
  }, []);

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

    socket.on('punto', (p: Punto) => {
      const actual = mapaRef.current;
      if (!actual) return;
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

      if (seguirRef.current) {
        actual.panTo(punto, { animate: true, duration: 0.35, easeLinearity: 0.35 });
      }

      setUltimo(p);
      setTotal((t) => t + 1);
    });

    socket.on('alerta', (a: Alerta) => {
      setAlertas((prev) => [a, ...prev].slice(0, 40));
      if (a.estado === 'abierta') beep();
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [rutaAplicada, beep]);

  // Carga de alertas históricas
  useEffect(() => {
    apiFetch('/alertas')
      .then((r) => (r.ok ? r.json() : []))
      .then((data: Alerta[]) => setAlertas(Array.isArray(data) ? data : []))
      .catch(() => {});
  }, []);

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
    limpiarCapas();
    setFiltroAbierto(false);
    const socket = socketRef.current;
    if (socket?.connected) socket.emit('suscribir', {});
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
    </div>
  );
}
