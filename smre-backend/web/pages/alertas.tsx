import { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from '../components/AppShell';
import { SEVERIDAD, TIPO_ALERTA } from '../lib/alertas';
import { apiFetch } from '../lib/api';
import { useRequireAuth } from '../lib/useRequireAuth';

type Alerta = {
  id: string;
  tipo: string;
  severidad: string;
  estado: string;
  chofer_id: string | null;
  mensaje: string | null;
  creada_en: string;
  resuelta_en: string | null;
  notario: string | null;
  recinto: string | null;
  circunscripcion: number | null;
  provincia: string | null;
  municipio: string | null;
  dispositivo: string | null;
  imei_ultimos: string | null;
  placa: string | null;
};

type Zona = { circunscripcion: number | null; provincia: string | null; municipio: string | null };

function fechaHora(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-BO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

/** Nombre con que se reconoce el dispositivo de una alerta. */
function nombreDispositivo(a: Alerta): string {
  if (a.notario) return a.notario;
  if (a.dispositivo) return a.dispositivo;
  if (a.chofer_id) return `Dispositivo ${a.chofer_id.slice(0, 8)}`;
  // Alertas de plazos: son de un recinto o de un vehículo, no de un celular.
  if (a.recinto) return `Recinto ${a.recinto}`;
  if (a.placa) return `Vehículo ${a.placa}`;
  return 'Sin dispositivo';
}

/**
 * Alertas filtradas por zona (circunscripción → provincia → municipio, según
 * el recinto del notario) y por dispositivo.
 */
export default function AlertasPage() {
  const autorizado = useRequireAuth();
  const [alertas, setAlertas] = useState<Alerta[]>([]);
  const [zonas, setZonas] = useState<Zona[]>([]);
  const [fCirc, setFCirc] = useState('');
  const [fProv, setFProv] = useState('');
  const [fMun, setFMun] = useState('');
  const [fDisp, setFDisp] = useState('');
  const [nombreDisp, setNombreDisp] = useState('');
  const [fEstado, setFEstado] = useState('abierta');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    const q = new URLSearchParams({ limite: '1000' });
    if (fEstado) q.set('estado', fEstado);
    if (fCirc) q.set('circunscripcion', fCirc);
    if (fProv) q.set('provincia', fProv);
    if (fMun) q.set('municipio', fMun);
    setCargando(true);
    try {
      const r = await apiFetch(`/alertas?${q}`);
      if (!r.ok) throw new Error(`No se pudieron cargar las alertas (${r.status}).`);
      const d = await r.json();
      setAlertas(Array.isArray(d) ? d : []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las alertas.');
    } finally {
      setCargando(false);
    }
  }, [fEstado, fCirc, fProv, fMun]);

  useEffect(() => {
    if (!autorizado) return;
    void cargar();
    const t = window.setInterval(() => void cargar(), 30_000);
    return () => window.clearInterval(t);
  }, [autorizado, cargar]);

  useEffect(() => {
    if (!autorizado) return;
    apiFetch('/despliegue/rutas-mapa')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && Array.isArray(d.zonas)) setZonas(d.zonas);
      })
      .catch(() => {});
  }, [autorizado]);

  // Zonas: las de las rutas más las que aparecen en las alertas.
  const todasZonas = useMemo(() => {
    const mapa = new Map<string, Zona>();
    for (const z of [...zonas, ...alertas]) {
      if (z.circunscripcion == null && !z.provincia && !z.municipio) continue;
      mapa.set(`${z.circunscripcion}|${z.provincia}|${z.municipio}`, {
        circunscripcion: z.circunscripcion,
        provincia: z.provincia,
        municipio: z.municipio,
      });
    }
    return Array.from(mapa.values());
  }, [zonas, alertas]);

  const circunscripciones = Array.from(
    new Set(todasZonas.map((z) => z.circunscripcion).filter((c): c is number => c != null)),
  ).sort((a, b) => a - b);
  const provincias = Array.from(
    new Set(
      todasZonas
        .filter((z) => !fCirc || String(z.circunscripcion) === fCirc)
        .map((z) => z.provincia)
        .filter((p): p is string => !!p),
    ),
  ).sort();
  const municipios = Array.from(
    new Set(
      todasZonas
        .filter((z) => (!fCirc || String(z.circunscripcion) === fCirc) && (!fProv || z.provincia === fProv))
        .map((z) => z.municipio)
        .filter((m): m is string => !!m),
    ),
  ).sort();

  // Dispositivos con alertas en la zona elegida.
  const dispositivos = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of alertas) if (a.chofer_id) m.set(a.chofer_id, nombreDispositivo(a));
    // El elegido sigue en la lista aunque ya no tenga alertas con este filtro.
    if (fDisp && !m.has(fDisp)) m.set(fDisp, nombreDisp);
    return Array.from(m.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [alertas, fDisp, nombreDisp]);

  const visibles = fDisp ? alertas.filter((a) => a.chofer_id === fDisp) : alertas;
  const abiertas = visibles.filter((a) => a.estado === 'abierta').length;

  const cambiarZona = (circ: string, prov: string, mun: string) => {
    setFCirc(circ);
    setFProv(prov);
    setFMun(mun);
    setFDisp('');
  };

  const cerrar = async (id: string) => {
    const r = await apiFetch(`/alertas/${id}/cerrar`, { method: 'PATCH' });
    if (r.ok) void cargar();
    else setError('No se pudo cerrar la alerta.');
  };

  if (!autorizado) return null;
  const hayFiltro = !!(fCirc || fProv || fMun || fDisp);

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Alertas</h1>
          <p className="page-sub">
            Alertas de los dispositivos por zona del recinto de cada notario. Se actualiza cada 30 segundos.
          </p>
        </div>
        <div className="page-actions">
          <span className={`badge ${abiertas > 0 ? 'badge-danger' : 'badge-ok'}`}>
            {abiertas} abierta{abiertas === 1 ? '' : 's'}
          </span>
          <button className="btn btn-outline" onClick={() => void cargar()} disabled={cargando}>
            {cargando ? 'Actualizando…' : 'Actualizar'}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <section className="card fade-up">
        <div className="card-body stack">
          <div className="toolbar">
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
            <select className="select" value={fDisp} onChange={(e) => {
                setFDisp(e.target.value);
                setNombreDisp(e.target.selectedOptions[0]?.text ?? '');
              }}
              aria-label="Dispositivo"
            >
              <option value="">Todos los dispositivos</option>
              {dispositivos.map(([id, nombre]) => (
                <option key={id} value={id}>{nombre}</option>
              ))}
            </select>
            <select className="select" value={fEstado} onChange={(e) => setFEstado(e.target.value)} aria-label="Estado">
              <option value="abierta">Abiertas</option>
              <option value="cerrada">Cerradas</option>
              <option value="">Abiertas y cerradas</option>
            </select>
            {hayFiltro && (
              <button className="btn btn-outline" onClick={() => cambiarZona('', '', '')}>
                Limpiar
              </button>
            )}
          </div>

          {visibles.length === 0 ? (
            <div className="empty" style={{ padding: '32px 14px' }}>
              {cargando ? 'Cargando alertas…' : hayFiltro ? 'No hay alertas con estos filtros.' : 'No hay alertas.'}
            </div>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Hora</th>
                    <th>Alerta</th>
                    <th>Notario / dispositivo</th>
                    <th>Vehículo</th>
                    <th>Recinto y zona</th>
                    <th>Detalle</th>
                    <th aria-label="Acciones" />
                  </tr>
                </thead>
                <tbody>
                  {visibles.map((a) => (
                    <tr key={a.id} style={a.estado === 'abierta' ? undefined : { opacity: 0.6 }}>
                      <td className="tabular" style={{ whiteSpace: 'nowrap' }}>{fechaHora(a.creada_en)}</td>
                      <td>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 600 }}>
                          <span
                            aria-hidden="true"
                            style={{ width: 9, height: 9, borderRadius: 9, background: SEVERIDAD[a.severidad] || 'var(--text-3)' }}
                          />
                          {TIPO_ALERTA[a.tipo] || a.tipo}
                        </span>
                        {a.estado !== 'abierta' && <div style={{ fontSize: 12 }}>Cerrada {fechaHora(a.resuelta_en)}</div>}
                      </td>
                      <td>
                        {nombreDispositivo(a)}
                        {a.imei_ultimos && <div style={{ fontSize: 12 }}>IMEI …{a.imei_ultimos}</div>}
                      </td>
                      <td>{a.placa ?? '—'}</td>
                      <td>
                        {a.recinto ?? '—'}
                        <div style={{ fontSize: 12 }}>
                          {[a.circunscripcion != null && `C-${a.circunscripcion}`, a.provincia, a.municipio].filter(Boolean).join(' · ') || 'Sin zona'}
                        </div>
                      </td>
                      <td style={{ maxWidth: 320 }}>{a.mensaje || '—'}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {a.chofer_id && (
                          <a className="btn btn-ghost btn-sm" href={`/cronologia?chofer=${a.chofer_id}`}>
                            Cronología
                          </a>
                        )}
                        {a.estado === 'abierta' && (
                          <button className="btn btn-outline btn-sm" onClick={() => void cerrar(a.id)} aria-label="Cerrar alerta">
                            Cerrar
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </AppShell>
  );
}
