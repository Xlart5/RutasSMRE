import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import type { PuntoHist } from '../components/HistorialMap';
import { apiFetch } from '../lib/api';
import { useRequireAuth } from '../lib/useRequireAuth';

const HistorialMap = dynamic(() => import('../components/HistorialMap'), {
  ssr: false,
});

const GRAFANA_URL =
  process.env.NEXT_PUBLIC_GRAFANA_URL || 'http://localhost:3002';

type Ruta = {
  ruta_id: string;
  puntos: number;
  choferes: number;
  inicio: string;
  fin: string;
};

function haversine(
  a: { latitud: number; longitud: number },
  b: { latitud: number; longitud: number },
): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.latitud - a.latitud);
  const dLon = toRad(b.longitud - a.longitud);
  const lat1 = toRad(a.latitud);
  const lat2 = toRad(b.latitud);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function fmtCorto(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-BO', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function fmtDuracion(ms: number): string {
  if (ms <= 0) return '0 min';
  const min = Math.round(ms / 60000);
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export default function Historial() {
  const [rutas, setRutas] = useState<Ruta[]>([]);
  const [rutaId, setRutaId] = useState('');
  const [desde, setDesde] = useState('');
  const [hasta, setHasta] = useState('');
  const [puntos, setPuntos] = useState<PuntoHist[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [seleccion, setSeleccion] = useState('');
  const autoRef = useRef(false);
  const autorizado = useRequireAuth();

  const cargarRutas = useCallback(async () => {
    try {
      const r = await apiFetch('/gps/rutas');
      if (r.ok) {
        const data = await r.json();
        setRutas(Array.isArray(data) ? data : []);
      }
    } catch {
      /* sin conexión: se puede cargar manualmente */
    }
  }, []);

  useEffect(() => {
    if (autorizado) cargarRutas();
  }, [autorizado, cargarRutas]);

  const cargar = useCallback(
    async (rid?: string) => {
      const id = (rid ?? rutaId).trim();
      setCargando(true);
      setError('');
      try {
        const p = new URLSearchParams();
        if (id) p.set('rutaId', id);
        if (desde) p.set('desde', new Date(`${desde}T00:00:00`).toISOString());
        if (hasta) p.set('hasta', new Date(`${hasta}T23:59:59`).toISOString());
        const r = await apiFetch(`/gps/historial?${p.toString()}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const data = await r.json();
        setPuntos(Array.isArray(data) ? data : []);
        setSeleccion(id);
      } catch (e: any) {
        setError(e?.message || 'No se pudo cargar el historial');
        setPuntos([]);
      } finally {
        setCargando(false);
      }
    },
    [rutaId, desde, hasta],
  );

  useEffect(() => {
    if (!autorizado || autoRef.current || rutas.length === 0) return;
    autoRef.current = true;
    setRutaId(rutas[0].ruta_id);
    cargar(rutas[0].ruta_id);
  }, [autorizado, rutas, cargar]);

  const stats = useMemo(() => {
    if (puntos.length < 2) return null;
    let dist = 0;
    for (let i = 1; i < puntos.length; i++) {
      dist += haversine(puntos[i - 1], puntos[i]);
    }
    const inicio = new Date(puntos[0].timestamp_evento).getTime();
    const fin = new Date(puntos[puntos.length - 1].timestamp_evento).getTime();
    const velMax = puntos.reduce((m, p) => Math.max(m, p.velocidad_kmh ?? 0), 0);
    return { dist, durMs: fin - inicio, velMax };
  }, [puntos]);

  const exportar = async () => {
    const p = new URLSearchParams();
    if (rutaId.trim()) p.set('rutaId', rutaId.trim());
    if (desde) p.set('desde', new Date(`${desde}T00:00:00`).toISOString());
    if (hasta) p.set('hasta', new Date(`${hasta}T23:59:59`).toISOString());
    try {
      const r = await apiFetch(`/gps/export.csv?${p.toString()}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `historial_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      setError(e?.message || 'No se pudo exportar el CSV');
    }
  };

  if (!autorizado) {
    return (
      <div className="boot">
        <div className="boot__card">
          <span className="spinner spinner--dark" />
          <div>
            <div className="boot__title">Verificando sesión…</div>
            <div className="boot__sub">Cargando módulo de auditoría</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppShell scroll={false}>
      <div className="hist-layout">
        <aside className="hist-side">
          <div className="side-head">
            <div>
              <div className="eyebrow">Auditoría</div>
              <h1 className="page-title">Historial</h1>
              <p className="page-sub">Reproduce y exporta recorridos registrados.</p>
            </div>
            <span className="badge badge-blue">{puntos.length.toLocaleString('es-BO')} pts</span>
          </div>

          <div className="stack">
            <label className="field hist-uuid-field">
              <span className="label">Ruta (UUID)</span>
              <input
                className="input"
                value={rutaId}
                onChange={(e) => setRutaId(e.target.value)}
                placeholder="Todas las rutas"
              />
            </label>

            <div className="field-row">
              <label className="field">
                <span className="label">Desde</span>
                <input
                  className="input"
                  type="date"
                  value={desde}
                  onChange={(e) => setDesde(e.target.value)}
                />
              </label>
              <label className="field">
                <span className="label">Hasta</span>
                <input
                  className="input"
                  type="date"
                  value={hasta}
                  onChange={(e) => setHasta(e.target.value)}
                />
              </label>
            </div>

            <label className="field hist-route-select">
              <span className="label">Ruta registrada</span>
              <select
                className="select"
                value={seleccion}
                onChange={(e) => {
                  const id = e.target.value;
                  setRutaId(id);
                  if (id) cargar(id);
                  else setPuntos([]);
                }}
              >
                <option value="">Todas las rutas</option>
                {rutas.map((r) => (
                  <option key={r.ruta_id} value={r.ruta_id}>
                    {r.ruta_id.slice(0, 8)}…{r.ruta_id.slice(-4)} · {r.puntos} pts ·{' '}
                    {fmtCorto(r.inicio)}
                  </option>
                ))}
              </select>
            </label>

            <div className="row row-wrap">
              <button
                type="button"
                className="btn btn-primary grow"
                onClick={() => cargar()}
                disabled={cargando}
              >
                {cargando ? (
                  <>
                    <span className="spinner" /> Cargando…
                  </>
                ) : (
                  'Cargar recorrido'
                )}
              </button>
              <button type="button" className="btn btn-outline" onClick={exportar}>
                Exportar CSV
              </button>
            </div>

            {error && <div className="alert alert-danger">{error}</div>}
          </div>

          {stats && (
            <div className="stat-grid">
              <div className="stat">
                <div className="stat__label">Puntos</div>
                <div className="stat__value tabular">{puntos.length.toLocaleString('es-BO')}</div>
              </div>
              <div className="stat">
                <div className="stat__label">Distancia</div>
                <div className="stat__value tabular">
                  {stats.dist >= 1000
                    ? `${(stats.dist / 1000).toFixed(2)} km`
                    : `${Math.round(stats.dist)} m`}
                </div>
              </div>
              <div className="stat">
                <div className="stat__label">Duración</div>
                <div className="stat__value">{fmtDuracion(stats.durMs)}</div>
              </div>
              <div className="stat">
                <div className="stat__label">Vel. máx.</div>
                <div className="stat__value tabular">{stats.velMax.toFixed(1)} km/h</div>
              </div>
            </div>
          )}

          <div className="divider" />

          <div className="side-section side-routes">
            <div className="side-section__title">
              Rutas registradas
              <span className="badge">{rutas.length}</span>
            </div>
            <div className="route-list">
              {rutas.length === 0 && (
                <div className="empty" style={{ padding: '18px 8px' }}>
                  Todavía no hay rutas registradas.
                </div>
              )}
              {rutas.map((r) => {
                const activa = r.ruta_id === seleccion;
                return (
                  <button
                    key={r.ruta_id}
                    type="button"
                    onClick={() => {
                      setRutaId(r.ruta_id);
                      cargar(r.ruta_id);
                    }}
                    className={`route-item ${activa ? 'is-active' : ''}`}
                  >
                    <span className="route-item__id">
                      {r.ruta_id.slice(0, 8)}…{r.ruta_id.slice(-4)}
                    </span>
                    <span className="route-item__meta">
                      {r.puntos.toLocaleString('es-BO')} puntos · {r.choferes} chofer(es)
                    </span>
                    <span className="route-item__meta">
                      {fmtCorto(r.inicio)} → {fmtCorto(r.fin)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="stack stack-sm side-foot side-routes">
            <a
              className="btn btn-ghost btn-sm"
              href={`${GRAFANA_URL}/d/smre-predictivo`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Analítica y regresión en Grafana ↗
            </a>
            <Link className="btn btn-ghost btn-sm" href="/maletas">
              Maletas electorales →
            </Link>
          </div>
        </aside>

        <div className="hist-map">
          <HistorialMap puntos={puntos} />
        </div>
      </div>
    </AppShell>
  );
}
