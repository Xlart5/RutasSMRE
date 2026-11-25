import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from '../components/AppShell';
import type { PersonaRuta, PuntoRuta } from '../components/RutasMap';
import { apiFetch } from '../lib/api';
import { useRequireAuth } from '../lib/useRequireAuth';

const RutasMap = dynamic(() => import('../components/RutasMap'), { ssr: false });

type Dispositivo = {
  chofer_id: string;
  nombre: string;
  cargo?: string | null;
  carnet?: string | null;
  circunscripcion?: number | null;
  municipio?: string | null;
  provincia?: string | null;
  imei_ultimos?: string | null;
};

type Punto = {
  chofer_id: string;
  latitud: number;
  longitud: number;
  velocidad_kmh?: number | null;
  timestamp_evento: string;
};

const CIRCUNSCRIPCIONES = Array.from({ length: 9 }, (_, i) => 20 + i);
const COLORES = [
  '#f2b632', '#3b82f6', '#22c55e', '#ef4444', '#8b5cf6',
  '#06b6d4', '#f97316', '#ec4899', '#14b8a6', '#eab308',
];

function fmtCorto(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-BO', {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
  });
}

function distancia(puntos: PuntoRuta[]): number {
  let total = 0;
  for (let i = 1; i < puntos.length; i++) {
    const a = puntos[i - 1];
    const b = puntos[i];
    const rad = (d: number) => (d * Math.PI) / 180;
    const dLat = rad(b.latitud - a.latitud);
    const dLon = rad(b.longitud - a.longitud);
    const h =
      Math.sin(dLat / 2) ** 2 +
      Math.cos(rad(a.latitud)) * Math.cos(rad(b.latitud)) *
        Math.sin(dLon / 2) ** 2;
    total += 2 * 6371000 * Math.asin(Math.sqrt(h));
  }
  return total;
}

export default function Rutas() {
  const autorizado = useRequireAuth();
  const [dispositivos, setDispositivos] = useState<Dispositivo[]>([]);
  const [puntos, setPuntos] = useState<Punto[]>([]);
  const [circ, setCirc] = useState(0);
  const [busqueda, setBusqueda] = useState('');
  const [seleccionado, setSeleccionado] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      const [d, p] = await Promise.all([
        apiFetch('/dispositivos'),
        apiFetch('/gps/historial?limit=20000'),
      ]);
      if (!d.ok) throw new Error(`No se pudo cargar responsables (HTTP ${d.status})`);
      if (!p.ok) throw new Error(`No se pudo cargar el GPS (HTTP ${p.status})`);
      const dataD = await d.json();
      const dataP = await p.json();
      setDispositivos(Array.isArray(dataD) ? dataD : []);
      setPuntos(Array.isArray(dataP) ? dataP : []);
    } catch (e: any) {
      setError(e?.message || 'No se pudo cargar la información');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (autorizado) cargar();
  }, [autorizado, cargar]);

  const porChofer = useMemo(() => {
    const mapa = new Map<string, PuntoRuta[]>();
    puntos.forEach((p) => {
      if (!mapa.has(p.chofer_id)) mapa.set(p.chofer_id, []);
      mapa.get(p.chofer_id)!.push({
        latitud: p.latitud,
        longitud: p.longitud,
        velocidad_kmh: p.velocidad_kmh,
        timestamp_evento: p.timestamp_evento,
      });
    });
    mapa.forEach((arr) =>
      arr.sort((a, b) =>
        new Date(a.timestamp_evento).getTime() - new Date(b.timestamp_evento).getTime(),
      ),
    );
    return mapa;
  }, [puntos]);

  const personas = useMemo<PersonaRuta[]>(() => {
    const texto = busqueda.trim().toLowerCase();
    const filtrados = dispositivos.filter((d) => {
      if (circ && Number(d.circunscripcion) !== circ) return false;
      if (!texto) return true;
      return (
        (d.nombre || '').toLowerCase().includes(texto) ||
        (d.carnet || '').toLowerCase().includes(texto) ||
        (d.municipio || '').toLowerCase().includes(texto)
      );
    });

    // Incluye también dispositivos con puntos que aún no figuran en /dispositivos.
    const ids = new Set(filtrados.map((d) => d.chofer_id));
    porChofer.forEach((_, id) => {
      if (!ids.has(id) && !circ && !texto) {
        filtrados.push({
          chofer_id: id,
          nombre: `Sin identificar · ${id.slice(0, 8)}`,
          cargo: 'Dispositivo sin registro',
        });
      }
    });

    return filtrados.map((d, i) => ({
      chofer_id: d.chofer_id,
      nombre: d.nombre || `Sin nombre · ${d.chofer_id.slice(0, 8)}`,
      cargo: d.cargo,
      carnet: d.carnet,
      circunscripcion: d.circunscripcion,
      municipio: d.municipio,
      color: COLORES[i % COLORES.length],
      puntos: porChofer.get(d.chofer_id) || [],
    }));
  }, [dispositivos, porChofer, circ, busqueda]);

  const totalPuntos = personas.reduce((n, p) => n + p.puntos.length, 0);
  const conRuta = personas.filter((p) => p.puntos.length > 0).length;

  return (
    <AppShell scroll={false}>
      <div className="hist-layout">
        <aside className="hist-side">
          <div className="side-head">
            <div>
              <div className="eyebrow">Trazabilidad por celular</div>
              <h1 className="page-title">Rutas por responsable</h1>
              <p className="page-sub">
                Cada traza corresponde al GPS de un dispositivo. Filtre por
                circunscripción y haga clic en una persona para aislar su ruta.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={cargar}
              disabled={cargando}
            >
              {cargando ? 'Cargando…' : 'Actualizar'}
            </button>
          </div>

          <div className="stack">
            <div className="field">
              <span className="label">Circunscripción</span>
              <div className="row row-wrap" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`btn btn-sm ${circ === 0 ? 'btn-primary' : 'btn-outline'}`}
                  onClick={() => { setCirc(0); setSeleccionado(''); }}
                >
                  Todas
                </button>
                {CIRCUNSCRIPCIONES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    className={`btn btn-sm ${circ === n ? 'btn-primary' : 'btn-outline'}`}
                    onClick={() => { setCirc(n); setSeleccionado(''); }}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <label className="field">
              <span className="label">Buscar responsable o carnet</span>
              <input
                className="input"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre, carnet o municipio"
              />
            </label>

            <div className="row row-wrap">
              <span className="badge badge-blue">{personas.length} responsables</span>
              <span className="badge badge-ok">{conRuta} con ruta</span>
              <span className="badge">{totalPuntos.toLocaleString('es-BO')} puntos</span>
            </div>

            {seleccionado && (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setSeleccionado('')}
              >
                ← Ver todas las rutas de la circunscripción
              </button>
            )}
            {error && <div className="alert alert-danger">{error}</div>}
          </div>

          <div className="side-section side-routes">
            <div className="side-section__title">
              Responsables {circ > 0 ? `· Circ. ${circ}` : '· Vista general'}
              <span className="badge">{personas.length}</span>
            </div>
            <div className="route-list">
              {personas.length === 0 && (
                <div className="empty" style={{ padding: '18px 8px' }}>
                  No hay responsables asignados a esta circunscripción.
                </div>
              )}
              {personas.map((p) => {
                const activo = p.chofer_id === seleccionado;
                const dist = distancia(p.puntos);
                return (
                  <button
                    key={p.chofer_id}
                    type="button"
                    onClick={() => setSeleccionado(activo ? '' : p.chofer_id)}
                    className={`route-item ${activo ? 'is-active' : ''}`}
                    style={{ borderLeft: `3px solid ${p.color}` }}
                  >
                    <span className="route-item__id">{p.nombre}</span>
                    <span className="route-item__meta">
                      {p.cargo || 'Responsable'} · Circ. {p.circunscripcion ?? '—'}
                      {p.municipio ? ` · ${p.municipio}` : ''}
                    </span>
                    <span className="route-item__meta">
                      {p.puntos.length.toLocaleString('es-BO')} puntos ·{' '}
                      {dist >= 1000 ? `${(dist / 1000).toFixed(2)} km` : `${Math.round(dist)} m`}
                      {p.puntos.length > 0
                        ? ` · ${fmtCorto(p.puntos[p.puntos.length - 1].timestamp_evento)}`
                        : ' · sin GPS'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>

        <div className="hist-map">
          <RutasMap
            personas={personas}
            seleccionado={seleccionado}
            onSeleccionar={(id) => setSeleccionado((actual) => (actual === id ? '' : id))}
          />
        </div>
      </div>
    </AppShell>
  );
}
