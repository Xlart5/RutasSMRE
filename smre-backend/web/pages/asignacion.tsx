import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import { API_URL, apiFetch } from '../lib/api';
import { claims, token } from '../lib/auth';
import { leerCsv, normalizar } from '../lib/csv';
import { colorDistancia, type LineaMapa } from '../lib/mapa';
import { useRequireAuth } from '../lib/useRequireAuth';

const MapaLineas = dynamic(() => import('../components/MapaLineas'), { ssr: false });

type Preparacion = {
  notarios: number;
  notarios_con_domicilio: number;
  recintos: number;
  recintos_sin_num_mesas: number;
  mesas_declaradas: number;
  mesas_generadas: number;
  mesas_con_maleta: number;
  mesas_con_notario: number;
  lote_borrador: string | null;
  lote_confirmado: string | null;
};

type Metricas = {
  notariosAsignados: number;
  notariosReserva: number;
  mesasAsignadas: number;
  mesasSinNotario: number;
  distanciaPromedioKm: number;
  distanciaMaximaKm: number;
  fueraDeProvincia: number;
  cargaPorNotario: Record<string, number>;
};

type Fila = {
  notario_id: string;
  ci: string;
  nombre: string;
  telefono: string | null;
  notario_provincia: string | null;
  recinto_id: string;
  recinto_codigo: string;
  recinto_nombre: string;
  recinto_provincia: string | null;
  distancia_km: number;
  mesas: number[];
  mesa_ids: string[];
};

type Lote = {
  id: string;
  estado: 'borrador' | 'confirmado' | 'descartado' | 'revertido';
  advertencias: string[];
  metricas: Metricas & { segundos?: number };
  metricasActuales: Metricas;
  asignaciones: Fila[];
  reserva: Array<{ id: string; ci: string; nombre: string; provincia: string | null }>;
  mesasSinNotario: Array<{ id: string; codigo: string; nombre: string; mesas: number[] }>;
  creado_en: string;
  confirmado_en: string | null;
};

type LineaApi = {
  notarioId: string;
  nombre: string;
  recinto: string;
  desde: [number, number];
  hasta: [number, number];
  distanciaKm: number;
  mesas: number;
};

const ESTADO_LOTE: Record<string, { texto: string; clase: string }> = {
  borrador: { texto: 'Borrador', clase: 'badge-warn' },
  confirmado: { texto: 'Confirmada', clase: 'badge-ok' },
  descartado: { texto: 'Descartada', clase: 'badge-info' },
  revertido: { texto: 'Revertida', clase: 'badge-danger' },
};
const POR_PAGINA = 50;

const fecha = (v?: string | null) =>
  v ? new Date(v).toLocaleString('es-BO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';

const mensajeError = async (r: Response, porDefecto: string) => {
  try {
    const j = await r.json();
    return Array.isArray(j?.message) ? j.message.join(' · ') : j?.message ?? porDefecto;
  } catch {
    return porDefecto;
  }
};

function Kpi({ etiqueta, valor, color, sufijo }: { etiqueta: string; valor?: number | string; color: string; sufijo?: string }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{etiqueta}</div>
      <div className="kpi-value" style={{ color }}>
        {valor ?? 0}
        {sufijo && <span style={{ fontSize: 14, marginLeft: 4 }}>{sufijo}</span>}
      </div>
    </div>
  );
}

/**
 * Asignación de mesas (maletas) a notarios según su domicilio: cada notario
 * recibe de 3 a 6 mesas de un solo recinto, lo más cerca posible de su casa.
 */
export default function AsignacionPage() {
  const autorizado = useRequireAuth();
  const esAdmin = (claims()?.realm_access?.roles || []).includes('admin');

  const [prep, setPrep] = useState<Preparacion | null>(null);
  const [historial, setHistorial] = useState<Array<{ id: string; estado: string; metricas: Metricas; creado_en: string; confirmado_en: string | null; creado_por: string }>>([]);
  const [lote, setLote] = useState<Lote | null>(null);
  const [lineas, setLineas] = useState<LineaApi[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);

  const [soloHabilitados, setSoloHabilitados] = useState(false);
  const [q, setQ] = useState('');
  const [soloFuera, setSoloFuera] = useState(false);
  const [orden, setOrden] = useState<'nombre' | 'distancia'>('distancia');
  const [pagina, setPagina] = useState(1);
  const [elegido, setElegido] = useState<string | null>(null);
  const archivoRef = useRef<HTMLInputElement>(null);

  const cargarLote = useCallback(async (id: string) => {
    const [rl, rm] = await Promise.all([apiFetch(`/asignacion/lotes/${id}`), apiFetch(`/asignacion/lotes/${id}/mapa`)]);
    if (!rl.ok) {
      setError(await mensajeError(rl, 'No se pudo abrir la propuesta'));
      return;
    }
    setLote(await rl.json());
    if (rm.ok) setLineas(await rm.json());
  }, []);

  const cargar = useCallback(async (loteId?: string) => {
    setError(null);
    const [rp, rh] = await Promise.all([apiFetch('/asignacion/preparacion'), apiFetch('/asignacion/lotes')]);
    if (!rp.ok) {
      setError(await mensajeError(rp, 'No se pudo cargar la asignación'));
      return;
    }
    const p: Preparacion = await rp.json();
    setPrep(p);
    if (rh.ok) setHistorial(await rh.json());
    const id = loteId ?? p.lote_borrador ?? p.lote_confirmado;
    if (id) await cargarLote(String(id));
    else {
      setLote(null);
      setLineas([]);
    }
  }, [cargarLote]);

  useEffect(() => {
    if (autorizado) void cargar();
  }, [autorizado, cargar]);

  const ejecutar = async (clave: string, ruta: string, cuerpo: object | null, ok: (j: any) => string, recargarLote = true) => {
    setTrabajando(clave);
    setError(null);
    setAviso(null);
    try {
      const r = await apiFetch(ruta, {
        method: 'POST',
        headers: cuerpo ? { 'Content-Type': 'application/json' } : undefined,
        body: cuerpo ? JSON.stringify(cuerpo) : undefined,
      });
      if (!r.ok) throw new Error(await mensajeError(r, 'No se pudo completar la acción'));
      const j = await r.json();
      setAviso(ok(j));
      await cargar(recargarLote && j?.loteId ? String(j.loteId) : recargarLote ? lote?.id : undefined);
      return j;
    } catch (e: any) {
      setError(e?.message ?? 'Error');
    } finally {
      setTrabajando(null);
    }
  };

  const importarMesas = async (archivo: File) => {
    const [encabezado, ...resto] = leerCsv(await archivo.text());
    const col = (nombres: string[]) => (encabezado ?? []).findIndex((h) => nombres.includes(normalizar(h)));
    const iCodigo = col(['codigo', 'codigorecinto', 'recinto']);
    const iMesas = col(['mesas', 'nummesas', 'cantidadmesas']);
    if (iCodigo < 0 || iMesas < 0) {
      setError('El archivo debe tener las columnas "codigo" y "mesas".');
      return;
    }
    const filas = resto.map((c) => ({ codigo: c[iCodigo]?.trim(), mesas: Number(c[iMesas]) }));
    await ejecutar('importar', '/asignacion/mesas/importar', { filas }, (j) =>
      `${j.actualizados} recintos actualizados` + (j.errores.length ? ` · ${j.errores.length} filas con error (p. ej. fila ${j.errores[0].fila}: ${j.errores[0].mensaje})` : ''),
    false);
    if (archivoRef.current) archivoRef.current.value = '';
  };

  const exportar = async () => {
    if (!lote) return;
    const r = await fetch(`${API_URL}/asignacion/lotes/${lote.id}/export.csv`, {
      headers: { Authorization: `Bearer ${token() ?? ''}` },
    });
    if (!r.ok) {
      setError('No se pudo exportar');
      return;
    }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `asignacion-${lote.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filasFiltradas = useMemo(() => {
    let f = lote?.asignaciones ?? [];
    const t = q.trim().toLowerCase();
    if (t) f = f.filter((x) => `${x.ci} ${x.nombre} ${x.recinto_codigo} ${x.recinto_nombre}`.toLowerCase().includes(t));
    if (soloFuera) f = f.filter((x) => x.notario_provincia && x.recinto_provincia && x.notario_provincia !== x.recinto_provincia);
    return [...f].sort((a, b) =>
      orden === 'distancia' ? Number(b.distancia_km) - Number(a.distancia_km) : a.nombre.localeCompare(b.nombre),
    );
  }, [lote, q, soloFuera, orden]);

  const lineasMapa = useMemo<LineaMapa[]>(
    () =>
      lineas.map((l) => ({
        id: l.notarioId,
        desde: l.desde,
        hasta: l.hasta,
        color: colorDistancia(l.distanciaKm),
        titulo: l.nombre,
        detalle: `${l.recinto} · ${l.mesas} mesas · ${l.distanciaKm} km`,
      })),
    [lineas],
  );

  const seleccion = lote?.asignaciones.find((x) => x.notario_id === elegido) ?? null;
  const esBorrador = lote?.estado === 'borrador' && esAdmin;

  const intercambiar = (otro: string, nombre: string) => {
    if (!lote || !elegido) return;
    void ejecutar('intercambiar', `/asignacion/lotes/${lote.id}/intercambiar`, { notarioA: elegido, notarioB: otro }, () => `Intercambiado con ${nombre}.`);
    setElegido(null);
  };

  const moverMesa = (mesaId: string, numero: number) => {
    if (!lote || !elegido) return;
    void ejecutar('mover', `/asignacion/lotes/${lote.id}/mover-mesa`, { mesaId: Number(mesaId), notarioId: elegido }, () => `Mesa ${numero} pasada a ${seleccion?.nombre}.`);
  };

  if (!autorizado) return null;
  const m = lote?.metricasActuales;
  const listaPagina = filasFiltradas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
  const paginas = Math.max(1, Math.ceil(filasFiltradas.length / POR_PAGINA));
  const ultimoConfirmado = historial.find((h) => h.estado === 'confirmado');

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <div className="eyebrow">Flujo electoral · Paso 3</div>
          <h1 className="page-title">Asignación de maletas</h1>
          <p className="page-sub">
            Cada mesa es una maleta. Cada notario recibe de 3 a 6 mesas de un solo
            recinto, lo más cerca posible de su domicilio, y las mesas de un
            recinto se reparten parejas entre sus notarios.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-outline" onClick={() => void cargar(lote?.id)}>Actualizar</button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {aviso && <div className="alert alert-ok">{aviso}</div>}

      <section className="card fade-up">
        <div className="card-head">
          <div>
            <h2 className="card-title">Preparación</h2>
            <div className="card-sub">
              {prep?.notarios_con_domicilio ?? 0} de {prep?.notarios ?? 0} notarios con domicilio ·{' '}
              {prep?.recintos ?? 0} recintos no depurados ({prep?.recintos_sin_num_mesas ?? 0} sin cantidad de mesas) ·{' '}
              {prep?.mesas_declaradas ?? 0} mesas declaradas · {prep?.mesas_generadas ?? 0} mesas creadas ·{' '}
              {prep?.mesas_con_maleta ?? 0} con maleta registrada
            </div>
          </div>
        </div>
        {esAdmin && (
          <div className="card-body stack">
            <div className="toolbar">
              <span className="label" style={{ minWidth: 220 }}>1 · Mesas por recinto (CSV: codigo;mesas)</span>
              <input
                ref={archivoRef}
                className="file-input"
                type="file"
                accept=".csv,text/csv"
                disabled={!!trabajando}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importarMesas(f);
                }}
                aria-label="Archivo CSV de mesas por recinto"
              />
            </div>
            <div className="toolbar">
              <span className="label" style={{ minWidth: 220 }}>2 · Crear las mesas</span>
              <button
                className="btn btn-outline"
                disabled={!!trabajando}
                onClick={() =>
                  void ejecutar('mesas', '/asignacion/mesas/generar', null, (j) =>
                    `${j.mesasCreadas} mesas creadas · ${j.maletasEnlazadas} maletas enlazadas a su mesa` +
                      (j.mesasSobrantes ? ` · ${j.mesasSobrantes} mesas exceden la cantidad declarada` : ''), false)
                }
              >
                {trabajando === 'mesas' ? 'Creando…' : 'Crear mesas faltantes'}
              </button>
            </div>
            <div className="toolbar">
              <span className="label" style={{ minWidth: 220 }}>3 · Calcular la asignación</span>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <input type="checkbox" checked={soloHabilitados} onChange={(e) => setSoloHabilitados(e.target.checked)} />
                Solo recintos ya habilitados
              </label>
              <button
                className="btn btn-primary"
                disabled={!!trabajando}
                onClick={() =>
                  void ejecutar('generar', '/asignacion/generar', { soloHabilitados }, (j) =>
                    `Propuesta calculada en ${j.metricas.segundos} s.`)
                }
              >
                {trabajando === 'generar' ? <><span className="spinner" /> Calculando…</> : 'Generar propuesta'}
              </button>
            </div>
          </div>
        )}
      </section>

      {lote && m && (
        <>
          <section className="kpi-grid" style={{ marginTop: 16 }} aria-label="Indicadores de la propuesta">
            <Kpi etiqueta="Notarios" valor={m.notariosAsignados} color="var(--navy-600)" />
            <Kpi etiqueta="Mesas asignadas" valor={m.mesasAsignadas} color="var(--ok-600)" />
            <Kpi etiqueta="Sin notario" valor={m.mesasSinNotario} color={m.mesasSinNotario ? 'var(--danger-600)' : 'var(--ok-600)'} />
            <Kpi etiqueta="Promedio" valor={m.distanciaPromedioKm} sufijo="km" color="var(--blue-600)" />
            <Kpi etiqueta="Más lejano" valor={m.distanciaMaximaKm} sufijo="km" color="var(--gold-600)" />
            <Kpi etiqueta="Otra provincia" valor={m.fueraDeProvincia} color="var(--cyan-600)" />
          </section>

          <section className="card fade-up" style={{ marginTop: 16 }}>
            <div className="card-head">
              <div>
                <h2 className="card-title">
                  Propuesta #{lote.id}{' '}
                  <span className={`badge ${ESTADO_LOTE[lote.estado].clase}`}>{ESTADO_LOTE[lote.estado].texto}</span>
                </h2>
                <div className="card-sub">
                  Mesas por notario:{' '}
                  {Object.entries(m.cargaPorNotario).map(([k, v]) => `${v} con ${k}`).join(' · ')}
                  {m.notariosReserva > 0 && ` · ${m.notariosReserva} notarios en reserva`}
                </div>
              </div>
              <div className="toolbar" style={{ margin: 0 }}>
                <button className="btn btn-outline" onClick={() => void exportar()}>Exportar CSV</button>
                {esBorrador && (
                  <>
                    <button
                      className="btn btn-outline"
                      disabled={!!trabajando}
                      onClick={() => {
                        if (window.confirm('¿Descartar esta propuesta?')) {
                          void ejecutar('descartar', `/asignacion/lotes/${lote.id}/descartar`, null, () => 'Propuesta descartada.', false);
                        }
                      }}
                    >
                      Descartar
                    </button>
                    <button
                      className="btn btn-primary"
                      disabled={!!trabajando}
                      onClick={() => {
                        const texto = `¿Confirmar? Se asignarán ${m.mesasAsignadas} mesas a ${m.notariosAsignados} notarios` +
                          (m.mesasSinNotario ? ` y quedarán ${m.mesasSinNotario} mesas sin notario.` : '.') +
                          ' La asignación anterior se reemplaza (se puede revertir).';
                        if (window.confirm(texto)) {
                          void ejecutar('confirmar', `/asignacion/lotes/${lote.id}/confirmar`, null, () => 'Asignación confirmada.');
                        }
                      }}
                    >
                      Confirmar asignación
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="card-body stack" style={{ paddingTop: 0 }}>
              {lote.advertencias?.map((a) => (
                <div key={a} className="alert alert-warn"><span>{a}</span></div>
              ))}
              <div className="card-sub">
                Líneas del domicilio al recinto:{' '}
                <span style={{ color: '#15803d' }}>■ menos de 10 km</span> ·{' '}
                <span style={{ color: '#d97706' }}>■ 10 a 30 km</span> ·{' '}
                <span style={{ color: '#b91c1c' }}>■ más de 30 km</span>
              </div>
              <MapaLineas
                etiqueta="Mapa de asignación domicilio a recinto"
                lineas={lineasMapa}
                seleccionado={elegido}
                onSeleccionar={(id) => setElegido((x) => (x === id ? null : id))}
              />
            </div>
          </section>

          {esBorrador && seleccion && (
            <div className="alert alert-info" style={{ marginTop: 16, position: 'sticky', top: 70, zIndex: 5 }}>
              <span>
                Seleccionado: <strong>{seleccion.nombre}</strong> ({seleccion.recinto_nombre}, mesas{' '}
                {seleccion.mesas.join(', ')}). Pulse «Intercambiar» en otro notario, o toque una mesa de otro
                notario del mismo recinto para pasársela.{' '}
                <button className="btn btn-outline btn-sm" onClick={() => setElegido(null)}>Cancelar</button>
              </span>
            </div>
          )}

          <section className="card fade-up" style={{ marginTop: 16 }}>
            <div className="card-head">
              <div>
                <h2 className="card-title">Notarios y sus mesas</h2>
                <div className="card-sub">{filasFiltradas.length} notarios con estos filtros.</div>
              </div>
            </div>
            <div className="card-body" style={{ paddingTop: 0 }}>
              <div className="toolbar">
                <input
                  className="input"
                  value={q}
                  onChange={(e) => { setQ(e.target.value); setPagina(1); }}
                  placeholder="CI, notario o recinto…"
                  aria-label="Buscar en la asignación"
                />
                <select className="select" value={orden} onChange={(e) => setOrden(e.target.value as any)} aria-label="Orden">
                  <option value="distancia">Más lejanos primero</option>
                  <option value="nombre">Por nombre</option>
                </select>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <input type="checkbox" checked={soloFuera} onChange={(e) => { setSoloFuera(e.target.checked); setPagina(1); }} />
                  Solo fuera de su provincia
                </label>
              </div>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Notario</th>
                      <th>Vive en</th>
                      <th>Recinto</th>
                      <th>Mesas</th>
                      <th>Distancia</th>
                      {esBorrador && <th>Ajuste</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {listaPagina.map((f) => {
                      const fuera = f.notario_provincia && f.recinto_provincia && f.notario_provincia !== f.recinto_provincia;
                      const mismoRecinto = seleccion && seleccion.recinto_id === f.recinto_id && seleccion.notario_id !== f.notario_id;
                      return (
                        <tr key={f.notario_id} style={f.notario_id === elegido ? { background: 'var(--surface-3)' } : undefined}>
                          <td>
                            <strong>{f.nombre}</strong>
                            <div className="tabular" style={{ fontSize: 12 }}>CI {f.ci}{f.telefono ? ` · ${f.telefono}` : ''}</div>
                          </td>
                          <td>{f.notario_provincia ?? '—'}</td>
                          <td>
                            {f.recinto_nombre}
                            <div className="tabular" style={{ fontSize: 12 }}>
                              {f.recinto_codigo} · {f.recinto_provincia}
                              {fuera && <span className="badge badge-warn" style={{ marginLeft: 6 }}>otra provincia</span>}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                              {f.mesas.map((n, k) =>
                                esBorrador && mismoRecinto ? (
                                  <button
                                    key={n}
                                    className="badge badge-blue"
                                    style={{ cursor: 'pointer', border: 0 }}
                                    title={`Pasar la mesa ${n} a ${seleccion?.nombre}`}
                                    onClick={() => moverMesa(f.mesa_ids[k], n)}
                                  >
                                    {n} →
                                  </button>
                                ) : (
                                  <span key={n} className="badge badge-info">{n}</span>
                                ),
                              )}
                            </div>
                          </td>
                          <td className="tabular" style={{ color: colorDistancia(Number(f.distancia_km)) }}>{f.distancia_km} km</td>
                          {esBorrador && (
                            <td style={{ whiteSpace: 'nowrap' }}>
                              {!elegido && (
                                <button className="btn btn-outline btn-sm" onClick={() => setElegido(f.notario_id)}>Seleccionar</button>
                              )}
                              {elegido && elegido !== f.notario_id && (
                                <button className="btn btn-outline btn-sm" disabled={!!trabajando} onClick={() => intercambiar(f.notario_id, f.nombre)}>
                                  Intercambiar
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {listaPagina.length === 0 && (
                      <tr><td colSpan={esBorrador ? 6 : 5} className="empty">Sin notarios con estos filtros.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
              <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: 12 }}>
                <span className="tabular">Página {pagina} de {paginas}</span>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-outline btn-sm" onClick={() => setPagina((p) => p - 1)} disabled={pagina <= 1}>Anterior</button>
                  <button className="btn btn-outline btn-sm" onClick={() => setPagina((p) => p + 1)} disabled={pagina >= paginas}>Siguiente</button>
                </div>
              </div>
            </div>
          </section>

          {(lote.mesasSinNotario.length > 0 || lote.reserva.length > 0) && (
            <section className="card fade-up" style={{ marginTop: 16 }}>
              <div className="card-head">
                <div>
                  <h2 className="card-title">Pendientes</h2>
                  <div className="card-sub">
                    Mesas que quedaron sin notario (faltan notarios cerca) y notarios que no hicieron falta.
                  </div>
                </div>
              </div>
              <div className="card-body stack" style={{ paddingTop: 0 }}>
                {lote.mesasSinNotario.length > 0 && (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Recinto sin cubrir</th><th>Mesas sin notario</th></tr></thead>
                      <tbody>
                        {lote.mesasSinNotario.map((r) => (
                          <tr key={r.id}>
                            <td><strong>{r.nombre}</strong> <span className="tabular" style={{ fontSize: 12 }}>{r.codigo}</span></td>
                            <td>{r.mesas.join(', ')}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {lote.reserva.length > 0 && (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Notario en reserva</th><th>Provincia</th>{esBorrador && <th />}</tr></thead>
                      <tbody>
                        {lote.reserva.map((n) => (
                          <tr key={n.id}>
                            <td><strong>{n.nombre}</strong> <span className="tabular" style={{ fontSize: 12 }}>CI {n.ci}</span></td>
                            <td>{n.provincia ?? '—'}</td>
                            {esBorrador && (
                              <td>
                                {elegido && (
                                  <button className="btn btn-outline btn-sm" onClick={() => intercambiar(n.id, n.nombre)}>
                                    Poner en lugar del seleccionado
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          )}
        </>
      )}

      {historial.length > 0 && (
        <section className="card fade-up" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div>
              <h2 className="card-title">Historial de propuestas</h2>
              <div className="card-sub">Solo se puede revertir la última asignación confirmada.</div>
            </div>
          </div>
          <div className="card-body" style={{ paddingTop: 0 }}>
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr><th>#</th><th>Estado</th><th>Creada</th><th>Confirmada</th><th>Notarios</th><th>Mesas</th><th>Sin notario</th><th /></tr>
                </thead>
                <tbody>
                  {historial.map((h) => (
                    <tr key={h.id}>
                      <td>{h.id}</td>
                      <td><span className={`badge ${ESTADO_LOTE[h.estado]?.clase}`}>{ESTADO_LOTE[h.estado]?.texto}</span></td>
                      <td>{fecha(h.creado_en)} · {h.creado_por}</td>
                      <td>{fecha(h.confirmado_en)}</td>
                      <td>{h.metricas?.notariosAsignados}</td>
                      <td>{h.metricas?.mesasAsignadas}</td>
                      <td>{h.metricas?.mesasSinNotario}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn btn-outline btn-sm" onClick={() => void cargar(h.id)}>Ver</button>{' '}
                        {esAdmin && ultimoConfirmado?.id === h.id && (
                          <button
                            className="btn btn-outline btn-sm"
                            disabled={!!trabajando}
                            onClick={() => {
                              if (window.confirm('¿Revertir? Notarios, mesas y maletas vuelven al estado anterior a esta asignación.')) {
                                void ejecutar('revertir', `/asignacion/lotes/${h.id}/revertir`, null, () => 'Asignación revertida.');
                              }
                            }}
                          >
                            Revertir
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </AppShell>
  );
}
