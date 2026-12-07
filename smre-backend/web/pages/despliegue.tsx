import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import AppShell from '../components/AppShell';
import PlazosJornada from '../components/PlazosJornada';
import type { PuntoEnVivo } from '../components/MapaEnVivo';
import { API_URL, apiFetch } from '../lib/api';
import { demoActivo } from '../lib/demo';
import { claims, token } from '../lib/auth';
import { useRequireAuth } from '../lib/useRequireAuth';

const MapaEnVivo = dynamic(() => import('../components/MapaEnVivo'), { ssr: false });

type Notario = {
  choferId: string;
  notarioId: string | null;
  nombre: string | null;
  ci: string | null;
  estado: string | null;
  provincia: string | null;
  circunscripcion: number | null;
  recinto: string | null;
  rutaId: string | null;
  placa: string | null;
  vehiculo: string | null;
  lat: number;
  lon: number;
  velocidadKmh: number;
  bateria: number | null;
  ts: string;
  maletas: number;
  maletasEnCamino: number;
  enViaje: boolean;
  sinSenal: boolean;
  separado: boolean;
  fueraDeRuta: boolean;
  distanciaGrupoKm: number | null;
  distanciaRutaKm: number | null;
};

type Vehiculo = { rutaId: string; placa: string | null; vehiculo: string | null; lat: number; lon: number; notarios: number; maletas: number; velocidadKmh: number; alertas: number };

type Datos = {
  umbrales: { separacionKm: number; fueraDeRutaKm: number; sinSenalMin: number };
  resumen: {
    conPosicion: number;
    enViaje: number;
    sinSenal: number;
    separados: number;
    fueraDeRuta: number;
    vehiculosEnRuta: number;
    maletas: Record<string, number>;
  };
  notarios: Notario[];
  vehiculos: Vehiculo[];
};

type Filtro = 'todos' | 'viaje' | 'alerta' | 'sin_senal' | 'llegaron';
const CIRCUNSCRIPCIONES = [20, 21, 22, 23, 24, 25, 26, 27, 28];

const colorNotario = (n: Notario) =>
  n.separado || n.fueraDeRuta ? '#b91c1c' : n.sinSenal ? '#94a3b8' : n.enViaje ? '#15803d' : '#1d4ed8';
const hace = (iso: string) => {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return s < 60 ? `hace ${s} s` : s < 3600 ? `hace ${Math.round(s / 60)} min` : `hace ${Math.round(s / 3600)} h`;
};
const med = (v: number[]) => {
  const o = [...v].sort((a, b) => a - b);
  return o[Math.floor(o.length / 2)];
};

function Kpi({ etiqueta, valor, color }: { etiqueta: string; valor?: number; color: string }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{etiqueta}</div>
      <div className="kpi-value" style={{ color }}>{valor ?? 0}</div>
    </div>
  );
}

/**
 * Seguimiento en vivo del día del despliegue: dónde está cada notario y cada
 * vehículo, quién se separó de su vehículo o salió de la ruta y quién perdió
 * la señal. Las posiciones llegan por WebSocket (máx. una cada 2 s por
 * notario) y las alertas se recalculan cada 30 s.
 */
export default function DesplieguePage() {
  const autorizado = useRequireAuth();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conexion, setConexion] = useState<'conectado' | 'desconectado'>('desconectado');
  const [vista, setVista] = useState<'notarios' | 'vehiculos'>('notarios');
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [provincia, setProvincia] = useState('');
  const [circ, setCirc] = useState('');
  const [q, setQ] = useState('');
  const [elegido, setElegido] = useState<string | null>(null);
  // Posiciones en vivo (WebSocket) por celular; se vuelcan al mapa cada 2 s.
  const vivos = useRef(new Map<string, { lat: number; lon: number; ts: string; velocidadKmh: number }>());
  const [tick, setTick] = useState(0);
  const sucio = useRef(false);
  const socketRef = useRef<Socket | null>(null);

  const cargar = useCallback(async () => {
    const r = await apiFetch('/despliegue/posiciones');
    if (!r.ok) {
      setError('No se pudo cargar el despliegue');
      return;
    }
    setError(null);
    setDatos(await r.json());
  }, []);

  useEffect(() => {
    if (!autorizado) return;
    void cargar();
    const t = window.setInterval(() => void cargar(), 30_000);
    const t2 = window.setInterval(() => {
      if (sucio.current) {
        sucio.current = false;
        setTick((x) => x + 1);
      }
    }, 2_000);
    return () => {
      window.clearInterval(t);
      window.clearInterval(t2);
    };
  }, [autorizado, cargar]);

  useEffect(() => {
    if (!autorizado) return;
    // Demo: sin WebSocket; las posiciones de prueba se piden cada 2 s.
    if (demoActivo()) {
      setConexion('conectado');
      const t = window.setInterval(() => void cargar(), 2_000);
      return () => window.clearInterval(t);
    }
    const socket = io(`${API_URL}/gps`, { transports: ['websocket'], auth: (cb) => cb({ token: token() || '' }) });
    socketRef.current = socket;
    socket.on('connect', () => {
      setConexion('conectado');
      socket.emit('suscribir_despliegue', { circunscripcion: circ ? Number(circ) : undefined });
    });
    socket.on('disconnect', () => setConexion('desconectado'));
    socket.on('posicion', (p: any) => {
      vivos.current.set(p.chofer_id, { lat: p.latitud, lon: p.longitud, ts: p.ts_evento, velocidadKmh: Math.round(p.velocidad_kmh ?? 0) });
      sucio.current = true;
    });
    return () => {
      socket.disconnect();
    };
    // La circunscripción se cambia con emit, sin reconectar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autorizado]);

  useEffect(() => {
    socketRef.current?.emit('suscribir_despliegue', { circunscripcion: circ ? Number(circ) : undefined });
  }, [circ]);

  // Notarios con la posición más reciente (WebSocket por encima de la consulta).
  const notarios = useMemo<Notario[]>(() => {
    void tick;
    return (datos?.notarios ?? []).map((n) => {
      const v = vivos.current.get(n.choferId);
      return v && new Date(v.ts) > new Date(n.ts) ? { ...n, ...v, sinSenal: false } : n;
    });
  }, [datos, tick]);

  const provincias = useMemo(() => Array.from(new Set(notarios.map((n) => n.provincia).filter(Boolean) as string[])).sort(), [notarios]);

  const filtrados = useMemo(() => {
    const t = q.trim().toLowerCase();
    return notarios.filter((n) => {
      if (provincia && n.provincia !== provincia) return false;
      if (circ && String(n.circunscripcion) !== circ) return false;
      if (filtro === 'viaje' && !n.enViaje) return false;
      if (filtro === 'alerta' && !(n.separado || n.fueraDeRuta)) return false;
      if (filtro === 'sin_senal' && !n.sinSenal) return false;
      if (filtro === 'llegaron' && n.enViaje) return false;
      if (t && !`${n.nombre} ${n.ci} ${n.placa} ${n.recinto}`.toLowerCase().includes(t)) return false;
      return true;
    });
  }, [notarios, q, provincia, circ, filtro]);

  // Vehículos: mediana de los notarios que siguen a bordo (sin los separados).
  const vehiculos = useMemo(() => {
    const grupos = new Map<string, Notario[]>();
    for (const n of filtrados) {
      if (!n.rutaId || !n.enViaje) continue;
      grupos.set(n.rutaId, [...(grupos.get(n.rutaId) ?? []), n]);
    }
    return Array.from(grupos.entries()).map(([rutaId, g]) => {
      const juntos = g.filter((n) => !n.separado);
      const base = juntos.length ? juntos : g;
      return {
        rutaId,
        placa: g[0].placa,
        vehiculo: g[0].vehiculo,
        lat: med(base.map((n) => n.lat)),
        lon: med(base.map((n) => n.lon)),
        notarios: g,
        maletas: g.reduce((t, n) => t + n.maletasEnCamino, 0),
        alertas: g.filter((n) => n.separado || n.fueraDeRuta).length,
        velocidadKmh: Math.max(...g.map((n) => n.velocidadKmh)),
      };
    });
  }, [filtrados]);

  const puntos = useMemo<PuntoEnVivo[]>(() => {
    if (vista === 'vehiculos') {
      return vehiculos.map((v) => ({
        id: `v:${v.rutaId}`,
        lat: v.lat,
        lon: v.lon,
        color: v.alertas ? '#b91c1c' : '#a8861c',
        alerta: v.alertas > 0,
        titulo: `${v.placa ?? 'Vehículo'} · ${v.vehiculo ?? ''}`,
        detalle: `${v.notarios.length} notarios · ${v.maletas} maletas · ${v.velocidadKmh} km/h${v.alertas ? ` · ${v.alertas} con alerta` : ''}`,
      }));
    }
    return filtrados.map((n) => ({
      id: n.choferId,
      lat: n.lat,
      lon: n.lon,
      color: colorNotario(n),
      alerta: n.separado || n.fueraDeRuta,
      titulo: n.nombre ?? 'Sin notario vinculado',
      detalle: `${n.placa ?? 'sin vehículo'} · ${n.recinto ?? ''} · ${hace(n.ts)}`,
    }));
  }, [vista, vehiculos, filtrados]);

  const alertas = useMemo(
    () =>
      notarios
        .filter((n) => n.separado || n.fueraDeRuta || (n.sinSenal && n.enViaje))
        .sort((a, b) => Number(b.separado) - Number(a.separado) || Number(b.fueraDeRuta) - Number(a.fueraDeRuta)),
    [notarios],
  );

  const seleccionNotario = notarios.find((n) => n.choferId === elegido);
  const seleccionVehiculo = vehiculos.find((v) => `v:${v.rutaId}` === elegido);

  if (!autorizado) return null;
  const r = datos?.resumen;

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Despliegue en vivo</h1>
          <p className="page-sub">
            Posición de cada notario y de cada vehículo. Rojo: separado de su vehículo
            (más de {datos?.umbrales.separacionKm ?? 3} km de sus compañeros) o fuera de la ruta
            (más de {datos?.umbrales.fueraDeRutaKm ?? 5} km). Gris: sin señal hace más de{' '}
            {datos?.umbrales.sinSenalMin ?? 5} min.
          </p>
        </div>
        <div className="page-actions">
          <span className={`badge ${conexion === 'conectado' ? 'badge-ok' : 'badge-danger'}`}>
            {conexion === 'conectado' ? 'En vivo' : 'Sin conexión en vivo'}
          </span>
          <button className="btn btn-outline" onClick={() => void cargar()}>Actualizar</button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <section className="kpi-grid" aria-label="Indicadores del despliegue">
        <Kpi etiqueta="Con posición" valor={r?.conPosicion} color="var(--navy-600)" />
        <Kpi etiqueta="En viaje" valor={r?.enViaje} color="var(--ok-600)" />
        <Kpi etiqueta="Vehículos en ruta" valor={r?.vehiculosEnRuta} color="var(--gold-600)" />
        <Kpi etiqueta="Separados" valor={r?.separados} color="var(--danger-600)" />
        <Kpi etiqueta="Fuera de ruta" valor={r?.fueraDeRuta} color="var(--danger-600)" />
        <Kpi etiqueta="Sin señal" valor={r?.sinSenal} color="var(--cyan-600)" />
        <Kpi etiqueta="Maletas en camino" valor={r?.maletas?.en_camino} color="var(--blue-600)" />
        <Kpi etiqueta="Maletas en recinto" valor={r?.maletas?.en_recinto} color="var(--ok-600)" />
      </section>

      <PlazosJornada esAdmin={(claims()?.realm_access?.roles || []).includes('admin')} />

      <section className="card fade-up" style={{ marginTop: 16 }}>
        <div className="card-body stack">
          <div className="toolbar">
            <div role="group" aria-label="Vista" style={{ display: 'flex', gap: 4 }}>
              <button className={`btn btn-sm ${vista === 'notarios' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setVista('notarios')}>Por notario</button>
              <button className={`btn btn-sm ${vista === 'vehiculos' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setVista('vehiculos')}>Por vehículo</button>
            </div>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Notario, CI, placa o recinto…" aria-label="Buscar" />
            <select className="select" value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} aria-label="Estado">
              <option value="todos">Todos</option>
              <option value="viaje">En viaje</option>
              <option value="alerta">Con alerta</option>
              <option value="sin_senal">Sin señal</option>
              <option value="llegaron">Ya llegaron</option>
            </select>
            <select className="select" value={provincia} onChange={(e) => setProvincia(e.target.value)} aria-label="Provincia">
              <option value="">Todas las provincias</option>
              {provincias.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
            <select className="select" value={circ} onChange={(e) => setCirc(e.target.value)} aria-label="Circunscripción">
              <option value="">Todas las circunscripciones</option>
              {CIRCUNSCRIPCIONES.map((c) => <option key={c} value={c}>Circunscripción {c}</option>)}
            </select>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 320px', gap: 12 }} className="despliegue-grid">
            <MapaEnVivo puntos={puntos} seleccionado={elegido} onSeleccionar={(id) => setElegido((x) => (x === id ? null : id))} />
            <div className="stack" style={{ maxHeight: 520, overflowY: 'auto' }}>
              {seleccionNotario && (
                <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 12 }}>
                  <strong>{seleccionNotario.nombre}</strong> <span style={{ fontSize: 12 }}>CI {seleccionNotario.ci}</span>
                  <div style={{ fontSize: 13, marginTop: 6, lineHeight: 1.6 }}>
                    Vehículo: <strong>{seleccionNotario.placa ?? '—'}</strong> {seleccionNotario.vehiculo}<br />
                    Recinto: {seleccionNotario.recinto ?? '—'}<br />
                    Maletas: {seleccionNotario.maletasEnCamino} en camino de {seleccionNotario.maletas}<br />
                    {seleccionNotario.velocidadKmh} km/h · batería {seleccionNotario.bateria ?? '—'}% · {hace(seleccionNotario.ts)}<br />
                    {seleccionNotario.separado && <span className="badge badge-danger">Separado: {seleccionNotario.distanciaGrupoKm} km</span>}{' '}
                    {seleccionNotario.fueraDeRuta && <span className="badge badge-danger">Fuera de ruta: {seleccionNotario.distanciaRutaKm} km</span>}
                    <div style={{ marginTop: 6 }}>
                      <a className="btn btn-outline btn-sm" href={`/cronologia?chofer=${seleccionNotario.choferId}`}>Ver su cronología de hoy</a>
                    </div>
                  </div>
                </div>
              )}
              {seleccionVehiculo && (
                <div style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 12 }}>
                  <strong>{seleccionVehiculo.placa}</strong> · {seleccionVehiculo.vehiculo}
                  <div style={{ fontSize: 13, marginTop: 4 }}>{seleccionVehiculo.maletas} maletas · {seleccionVehiculo.velocidadKmh} km/h</div>
                  <ul style={{ margin: '6px 0 0 18px', fontSize: 13 }}>
                    {seleccionVehiculo.notarios.map((n) => (
                      <li key={n.choferId} style={{ color: n.separado || n.fueraDeRuta ? 'var(--danger-600)' : undefined }}>
                        {n.nombre} → {n.recinto}{n.separado ? ` (separado ${n.distanciaGrupoKm} km)` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              <strong>Alertas ({alertas.length})</strong>
              {alertas.length === 0 && <p className="page-sub">Sin alertas: todos van con su vehículo y por su ruta.</p>}
              {alertas.slice(0, 100).map((n) => (
                <button
                  key={n.choferId}
                  className="btn btn-outline"
                  style={{ textAlign: 'left', justifyContent: 'flex-start', whiteSpace: 'normal', height: 'auto', padding: '8px 10px' }}
                  onClick={() => { setVista('notarios'); setElegido(n.choferId); }}
                >
                  <span>
                    <span className={`badge ${n.separado || n.fueraDeRuta ? 'badge-danger' : 'badge-info'}`}>
                      {n.separado ? 'Separado' : n.fueraDeRuta ? 'Fuera de ruta' : 'Sin señal'}
                    </span>{' '}
                    <strong>{n.nombre}</strong>
                    <br />
                    <span style={{ fontSize: 12 }}>
                      {n.placa ?? 'sin vehículo'} ·{' '}
                      {n.separado ? `a ${n.distanciaGrupoKm} km de su vehículo` : n.fueraDeRuta ? `a ${n.distanciaRutaKm} km de la ruta` : hace(n.ts)}
                    </span>
                  </span>
                </button>
              ))}
              {alertas.length > 100 && (
                <p className="page-sub">Y {alertas.length - 100} más: use los filtros para acotar.</p>
              )}
            </div>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
