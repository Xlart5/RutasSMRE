import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from '../components/AppShell';
import { API_URL, apiFetch } from '../lib/api';
import { claims, token } from '../lib/auth';
import { colorRuta, type LineaMapa } from '../lib/mapa';
import { useRequireAuth } from '../lib/useRequireAuth';

const MapaLineas = dynamic(() => import('../components/MapaLineas'), { ssr: false });

type Preparacion = {
  cdls: Array<{ id: string; codigo: string; nombre: string }>;
  notarios_con_recinto: number;
  notarios_sin_recinto: number;
  maletas: number;
  vehiculos_disponibles: number;
  vehiculos_asignados: number;
  lote_borrador: string | null;
  lote_confirmado: string | null;
  flota: { asientos: number; unidades: number };
  demanda: { unidades: number };
  suficiente: boolean;
};

type Metricas = {
  rutas: number;
  vehiculosLibres: number;
  notariosConRuta: number;
  notariosSinRuta: number;
  maletas: number;
  kmTotales: number;
  rutaMasLargaKm: number;
  rutaMasLargaMin: number;
  ocupacionAsientos: number;
  ocupacionCarga: number;
};

type NotarioRuta = { id: string; ci?: string; nombre?: string; telefono?: string | null; maletas: number; mesas?: number[] };

type Ruta = {
  vehiculoId: number;
  vehiculo: { id: number; placa: string; descripcion: string; tipo?: string; chofer?: string | null; telefono?: string | null; asientos?: number; capacidadMaletas?: number };
  paradas: Array<{
    recintoId: number;
    maletas: number;
    recinto: { codigo: string; nombre: string; municipio: string | null; lat: number; lon: number } | null;
    notarios: NotarioRuta[];
  }>;
  notarios: number;
  maletas: number;
  distanciaKm: number;
  duracionMin: number;
  usoAsientos: number | null;
  usoCarga: number | null;
};

type Lote = {
  id: number;
  estado: 'borrador' | 'confirmado' | 'descartado' | 'revertido';
  cdl: { id: number; nombre: string; lat: number; lon: number };
  advertencias: string[];
  metricas: Metricas;
  rutas: Ruta[];
  sinRuta: Array<NotarioRuta & { motivo: string }>;
  vehiculosSinUso: Array<{ id: number; placa: string; descripcion: string; tipo: string; asientos: number; capacidadMaletas: number }>;
};

const ESTADO_LOTE: Record<string, { texto: string; clase: string }> = {
  borrador: { texto: 'Borrador', clase: 'badge-warn' },
  confirmado: { texto: 'Confirmada', clase: 'badge-ok' },
  descartado: { texto: 'Descartada', clase: 'badge-info' },
  revertido: { texto: 'Revertida', clase: 'badge-danger' },
};

const horas = (min: number) => (min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min` : `${min} min`);
const fecha = (v?: string | null) =>
  v ? new Date(v).toLocaleString('es-BO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—';
const escapar = (t: unknown) => String(t ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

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

function Barra({ valor }: { valor: number | null }) {
  const v = Math.min(100, Math.max(0, valor ?? 0));
  const color = v > 95 ? 'var(--danger-600)' : v > 75 ? 'var(--gold-600)' : 'var(--ok-600)';
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }} aria-label={`${v} %`}>
      <div style={{ width: 70, height: 6, borderRadius: 3, background: 'var(--surface-3)' }}>
        <div style={{ width: `${v}%`, height: 6, borderRadius: 3, background: color }} />
      </div>
      <span className="tabular" style={{ fontSize: 12 }}>{v}%</span>
    </div>
  );
}

/** Hoja de ruta imprimible para el chofer (se abre en otra ventana). */
function imprimirHoja(ruta: Ruta, lote: Lote) {
  const v = ruta.vehiculo;
  const paradas = ruta.paradas
    .map(
      (p, i) => `
      <h3>Parada ${i + 1}: ${escapar(p.recinto?.nombre)} <small>(${escapar(p.recinto?.codigo)} · ${escapar(p.recinto?.municipio)})</small></h3>
      <table><tr><th>Notario</th><th>CI</th><th>Teléfono</th><th>Maletas</th><th>Mesas</th></tr>
      ${p.notarios.map((n) => `<tr><td>${escapar(n.nombre)}</td><td>${escapar(n.ci)}</td><td>${escapar(n.telefono)}</td><td>${n.maletas}</td><td>${escapar((n.mesas ?? []).join(', '))}</td></tr>`).join('')}
      </table>`,
    )
    .join('');
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Hoja de ruta ${escapar(v.placa)}</title>
    <style>body{font-family:system-ui,sans-serif;margin:24px;color:#111}h1{margin:0 0 4px}table{border-collapse:collapse;width:100%;margin:6px 0 16px}
    th,td{border:1px solid #999;padding:4px 6px;font-size:13px;text-align:left}small{color:#555;font-weight:normal}.firma{margin-top:40px;display:flex;gap:60px}
    .firma div{border-top:1px solid #333;padding-top:4px;width:220px;font-size:12px}</style></head><body>
    <h1>Hoja de ruta · ${escapar(v.placa)}</h1>
    <p><strong>${escapar(v.descripcion)}</strong> · Chofer: ${escapar(v.chofer ?? '—')} ${v.telefono ? `(${escapar(v.telefono)})` : ''}<br/>
    Salida y regreso: ${escapar(lote.cdl.nombre)} · ${ruta.paradas.length} paradas · ${ruta.notarios} notarios · ${ruta.maletas} maletas ·
    ${ruta.distanciaKm} km aprox. · ${horas(ruta.duracionMin)} aprox.</p>
    ${paradas}
    <div class="firma"><div>Chofer</div><div>Responsable CDL</div></div>
    <script>window.onload=()=>window.print()</script></body></html>`;
  const w = window.open('', '_blank');
  if (!w) return;
  w.document.write(html);
  w.document.close();
}

/**
 * Generación automática de rutas: cada notario viaja con todas sus maletas
 * en un vehículo de la UGLE; las maletas tienen prioridad en el espacio.
 */
export default function RuteoPage() {
  const autorizado = useRequireAuth();
  const esAdmin = (claims()?.realm_access?.roles || []).includes('admin');

  const [prep, setPrep] = useState<Preparacion | null>(null);
  const [historial, setHistorial] = useState<Array<{ id: string; estado: string; metricas: Metricas; creado_en: string; confirmado_en: string | null; cdl: string }>>([]);
  const [lote, setLote] = useState<Lote | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [trabajando, setTrabajando] = useState<string | null>(null);
  const [cdlId, setCdlId] = useState('');
  const [porAsiento, setPorAsiento] = useState('1');
  const [desvio, setDesvio] = useState('40');
  const [salida, setSalida] = useState('');
  const [elegida, setElegida] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<number | null>(null);
  const [q, setQ] = useState('');
  const [trazos, setTrazos] = useState<Record<string, [number, number][]>>({});

  const cargarLote = useCallback(async (id: string | number) => {
    const r = await apiFetch(`/ruteo/lotes/${id}`);
    if (!r.ok) {
      setError(await mensajeError(r, 'No se pudo abrir la planificación'));
      return;
    }
    setLote(await r.json());
  }, []);

  const cargar = useCallback(async (loteId?: string | number) => {
    setError(null);
    const [rp, rh] = await Promise.all([apiFetch('/ruteo/preparacion'), apiFetch('/ruteo/lotes')]);
    if (!rp.ok) {
      setError(await mensajeError(rp, 'No se pudo cargar el ruteo'));
      return;
    }
    const p: Preparacion = await rp.json();
    setPrep(p);
    setCdlId((c) => c || String(p.cdls[0]?.id ?? ''));
    if (rh.ok) setHistorial(await rh.json());
    const id = loteId ?? p.lote_borrador ?? p.lote_confirmado;
    if (id) await cargarLote(id);
    else setLote(null);
  }, [cargarLote]);

  useEffect(() => {
    if (autorizado) void cargar();
  }, [autorizado, cargar]);

  const ejecutar = async (clave: string, ruta: string, cuerpo: object | null, ok: (j: any) => string, recargar: 'lote' | 'nuevo' | 'ninguno' = 'lote') => {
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
      await cargar(recargar === 'nuevo' ? j.loteId : recargar === 'lote' ? lote?.id : undefined);
    } catch (e: any) {
      setError(e?.message ?? 'Error');
    } finally {
      setTrabajando(null);
    }
  };

  const exportar = async () => {
    if (!lote) return;
    const r = await fetch(`${API_URL}/ruteo/lotes/${lote.id}/export.csv`, { headers: { Authorization: `Bearer ${token() ?? ''}` } });
    if (!r.ok) {
      setError('No se pudo exportar');
      return;
    }
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = `rutas-${lote.id}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Trazado por calles (OSRM): llega después del lote; mientras, línea recta.
  const firmaRutas = lote ? `${lote.id}:${lote.rutas.map((r) => `${r.vehiculoId}-${r.paradas.map((p) => p.recinto?.codigo).join(',')}`).join('|')}` : '';
  useEffect(() => {
    if (!lote) {
      setTrazos({});
      return;
    }
    let vivo = true;
    void apiFetch(`/ruteo/lotes/${lote.id}/geometrias`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((g) => {
        if (vivo) setTrazos(g ?? {});
      })
      .catch(() => undefined);
    return () => {
      vivo = false;
    };
    // Solo cuando cambian las rutas o sus paradas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firmaRutas]);

  const lineas = useMemo<LineaMapa[]>(
    () =>
      (lote?.rutas ?? [])
        .filter((r) => r.paradas.every((p) => p.recinto))
        .map((r, i) => ({
          id: String(r.vehiculoId),
          desde: [lote!.cdl.lat, lote!.cdl.lon],
          via: r.paradas.map((p) => [p.recinto!.lat, p.recinto!.lon] as [number, number]),
          hasta: [lote!.cdl.lat, lote!.cdl.lon],
          trazo: trazos[String(r.vehiculoId)],
          color: colorRuta(i),
          titulo: `${r.vehiculo.placa} · ${r.vehiculo.descripcion}`,
          detalle: `${r.paradas.length} paradas · ${r.notarios} notarios · ${r.maletas} maletas · ${r.distanciaKm} km`,
        })),
    [lote, trazos],
  );

  const rutasFiltradas = useMemo(() => {
    const t = q.trim().toLowerCase();
    const lista = lote?.rutas ?? [];
    if (!t) return lista;
    return lista.filter((r) =>
      `${r.vehiculo.placa} ${r.vehiculo.descripcion} ${r.vehiculo.chofer ?? ''} ${r.paradas.map((p) => `${p.recinto?.nombre} ${p.recinto?.municipio} ${p.notarios.map((n) => `${n.nombre} ${n.ci}`).join(' ')}`).join(' ')}`
        .toLowerCase()
        .includes(t),
    );
  }, [lote, q]);

  if (!autorizado) return null;
  const m = lote?.metricas;
  const esBorrador = lote?.estado === 'borrador' && esAdmin;
  const destinos = [
    ...(lote?.rutas ?? []).map((r) => ({ id: r.vehiculoId, texto: `${r.vehiculo.placa} · ${r.vehiculo.descripcion} (${r.notarios}/${r.vehiculo.asientos ?? '?'} asientos, ${r.maletas} maletas)` })),
    ...(lote?.vehiculosSinUso ?? []).map((v) => ({ id: v.id, texto: `${v.placa} · ${v.descripcion} (libre)` })),
  ];
  const mover = (notarioId: string, valor: string) => {
    if (!lote || valor === '') return;
    const vehiculoId = valor === 'ninguno' ? null : Number(valor);
    void ejecutar('mover', `/ruteo/lotes/${lote.id}/mover`, { notarioId, vehiculoId }, () =>
      vehiculoId == null ? 'Notario quitado de su ruta.' : 'Notario movido con todas sus maletas.');
  };

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Generación de rutas</h1>
          <p className="page-sub">
            Cada notario viaja con todas sus maletas en el mismo vehículo. Primero se
            asegura el espacio de las maletas (carga y asientos libres) y los notarios
            ocupan los asientos. Las rutas salen del CDL y vuelven a él.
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
              {prep?.notarios_con_recinto ?? 0} notarios con recinto ({prep?.notarios_sin_recinto ?? 0} sin recinto) ·{' '}
              {prep?.maletas ?? 0} maletas · {prep?.vehiculos_disponibles ?? 0} vehículos disponibles
              {prep?.vehiculos_asignados ? ` (${prep.vehiculos_asignados} ya asignados)` : ''} · capacidad de la flota{' '}
              {prep?.flota.unidades ?? 0} para una demanda de {prep?.demanda.unidades ?? 0}{' '}
              {prep && (prep.lote_confirmado ? (
                <span className="badge badge-ok">rutas confirmadas</span>
              ) : (
                <span className={`badge ${prep.suficiente ? 'badge-ok' : 'badge-danger'}`}>
                  {prep.suficiente ? 'alcanza' : 'no alcanza'}
                </span>
              ))}
            </div>
          </div>
        </div>
        {esAdmin && (
          <div className="card-body">
            <div className="form-grid" style={{ alignItems: 'end' }}>
              <label className="field">
                <span className="label">CDL de salida</span>
                <select className="select" value={cdlId} onChange={(e) => setCdlId(e.target.value)}>
                  {prep?.cdls.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="label">Maletas por asiento libre</span>
                <input className="input" type="number" min={0} max={4} step={0.5} value={porAsiento} onChange={(e) => setPorAsiento(e.target.value)} />
              </label>
              <label className="field">
                <span className="label">Desvío máximo (km)</span>
                <input className="input" type="number" min={1} max={300} value={desvio} onChange={(e) => setDesvio(e.target.value)} />
              </label>
              <button
                className="btn btn-primary"
                disabled={!!trabajando || !cdlId}
                onClick={() =>
                  void ejecutar('generar', '/ruteo/generar', {
                    cdlId: Number(cdlId),
                    maletasPorAsientoLibre: Number(porAsiento),
                    desvioMaxKm: Number(desvio),
                  }, (j) => `Rutas generadas: ${j.metricas.rutas}.`, 'nuevo')
                }
              >
                {trabajando === 'generar' ? 'Calculando…' : 'Generar rutas'}
              </button>
            </div>
          </div>
        )}
      </section>

      {lote && m && (
        <>
          <section className="kpi-grid" style={{ marginTop: 16 }} aria-label="Indicadores de la planificación">
            <Kpi etiqueta="Rutas" valor={m.rutas} color="var(--navy-600)" />
            <Kpi etiqueta="Con ruta" valor={m.notariosConRuta} color="var(--ok-600)" />
            <Kpi etiqueta="Sin ruta" valor={m.notariosSinRuta} color={m.notariosSinRuta ? 'var(--danger-600)' : 'var(--ok-600)'} />
            <Kpi etiqueta="Maletas" valor={m.maletas} color="var(--blue-600)" />
            <Kpi etiqueta="Km totales" valor={m.kmTotales} color="var(--cyan-600)" />
            <Kpi etiqueta="Ruta más larga" valor={m.rutaMasLargaKm} sufijo="km" color="var(--gold-600)" />
            <Kpi etiqueta="Su duración" valor={horas(m.rutaMasLargaMin)} color="var(--gold-600)" />
            <Kpi etiqueta="Asientos usados" valor={m.ocupacionAsientos} sufijo="%" color="var(--navy-600)" />
            <Kpi etiqueta="Carga usada" valor={m.ocupacionCarga} sufijo="%" color="var(--navy-600)" />
          </section>

          <section className="card fade-up" style={{ marginTop: 16 }}>
            <div className="card-head">
              <div>
                <h2 className="card-title">
                  Planificación #{lote.id} <span className={`badge ${ESTADO_LOTE[lote.estado].clase}`}>{ESTADO_LOTE[lote.estado].texto}</span>
                </h2>
                <div className="card-sub">
                  Desde {lote.cdl.nombre} · {m.vehiculosLibres} vehículos libres · el mapa sigue las calles; las distancias
                  de la lista son estimadas y se recalculan por calle al confirmar.
                </div>
              </div>
              <div className="toolbar" style={{ margin: 0 }}>
                <button className="btn btn-outline" onClick={() => void exportar()}>Exportar CSV</button>
                {esBorrador && (
                  <>
                    <button className="btn btn-outline" disabled={!!trabajando} onClick={() => {
                      if (window.confirm('¿Descartar esta planificación?')) void ejecutar('descartar', `/ruteo/lotes/${lote.id}/descartar`, null, () => 'Planificación descartada.', 'ninguno');
                    }}>Descartar</button>
                    <input className="input" type="datetime-local" value={salida} onChange={(e) => setSalida(e.target.value)} aria-label="Salida programada" style={{ maxWidth: 210 }} />
                    <button className="btn btn-primary" disabled={!!trabajando} onClick={() => {
                      const texto = `¿Confirmar ${m.rutas} rutas? Los vehículos quedarán asignados` +
                        (m.notariosSinRuta ? ` y ${m.notariosSinRuta} notarios quedarán sin ruta.` : '.');
                      if (window.confirm(texto)) {
                        void ejecutar('confirmar', `/ruteo/lotes/${lote.id}/confirmar`, salida ? { salida: new Date(salida).toISOString() } : {}, (j) =>
                          `Rutas confirmadas: ${j.rutasCreadas}${j.conGeometriaPorCalles ? ` (${j.conGeometriaPorCalles} con trazo por calles)` : ''}.`);
                      }
                    }}>
                      {trabajando === 'confirmar' ? 'Confirmando…' : 'Confirmar rutas'}
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="card-body stack" style={{ paddingTop: 0 }}>
              {lote.advertencias?.map((a) => <div key={a} className="alert alert-warn"><span>{a}</span></div>)}
              <MapaLineas
                etiqueta="Mapa de rutas"
                lineas={lineas}
                grosor={4}
                flechas
                seleccionado={elegida}
                onSeleccionar={(id) => {
                  setElegida((x) => (x === id ? null : id));
                  setAbierta(Number(id));
                }}
              />
            </div>
          </section>

          <section className="card fade-up" style={{ marginTop: 16 }}>
            <div className="card-head">
              <div>
                <h2 className="card-title">Rutas</h2>
                <div className="card-sub">{rutasFiltradas.length} rutas. Abra una para ver sus paradas y notarios.</div>
              </div>
              <input className="input" style={{ maxWidth: 280 }} value={q} onChange={(e) => setQ(e.target.value)}
                placeholder="Placa, chofer, recinto o notario…" aria-label="Buscar ruta" />
            </div>
            <div className="card-body" style={{ paddingTop: 0 }}>
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr><th>Vehículo</th><th>Paradas</th><th>Notarios / asientos</th><th>Maletas / espacio</th><th>Recorrido</th><th /></tr>
                  </thead>
                  <tbody>
                    {rutasFiltradas.map((r) => {
                      const abiertaEsta = abierta === r.vehiculoId;
                      return [
                        <tr key={r.vehiculoId} style={elegida === String(r.vehiculoId) ? { background: 'var(--surface-3)' } : undefined}>
                          <td>
                            <strong>{r.vehiculo.placa}</strong> <span className="badge badge-info">{r.vehiculo.tipo}</span>
                            <div style={{ fontSize: 12 }}>{r.vehiculo.descripcion}{r.vehiculo.chofer ? ` · ${r.vehiculo.chofer}` : ''}</div>
                          </td>
                          <td style={{ maxWidth: 280 }}>
                            {r.paradas.length}: {r.paradas.map((p) => p.recinto?.nombre).join(' → ')}
                          </td>
                          <td>{r.notarios}/{r.vehiculo.asientos} <Barra valor={r.usoAsientos} /></td>
                          <td>{r.maletas} <Barra valor={r.usoCarga} /></td>
                          <td className="tabular">{r.distanciaKm} km<div style={{ fontSize: 12 }}>{horas(r.duracionMin)}</div></td>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            <button className="btn btn-outline btn-sm" onClick={() => { setAbierta(abiertaEsta ? null : r.vehiculoId); setElegida(String(r.vehiculoId)); }}>
                              {abiertaEsta ? 'Cerrar' : 'Ver'}
                            </button>{' '}
                            <button className="btn btn-outline btn-sm" onClick={() => imprimirHoja(r, lote)}>Hoja de ruta</button>
                          </td>
                        </tr>,
                        abiertaEsta && (
                          <tr key={`${r.vehiculoId}-detalle`}>
                            <td colSpan={6} style={{ background: 'var(--surface-2)' }}>
                              {esBorrador && lote.vehiculosSinUso.length > 0 && (
                                <div className="toolbar" style={{ marginBottom: 8 }}>
                                  <span className="label">Cambiar el vehículo por uno libre:</span>
                                  <select className="select" defaultValue="" onChange={(e) => {
                                    if (e.target.value) void ejecutar('cambiar', `/ruteo/lotes/${lote.id}/cambiar-vehiculo`,
                                      { vehiculoActual: r.vehiculoId, vehiculoNuevo: Number(e.target.value) }, () => 'Vehículo cambiado.');
                                  }}>
                                    <option value="">Elegir…</option>
                                    {lote.vehiculosSinUso.map((v) => (
                                      <option key={v.id} value={v.id}>{v.placa} · {v.descripcion} ({v.asientos} asientos, {v.capacidadMaletas} maletas)</option>
                                    ))}
                                  </select>
                                </div>
                              )}
                              {r.paradas.map((p, i) => (
                                <div key={p.recintoId} style={{ marginBottom: 10 }}>
                                  <strong>{i + 1}. {p.recinto?.nombre}</strong>{' '}
                                  <span style={{ fontSize: 12 }}>{p.recinto?.codigo} · {p.recinto?.municipio} · {p.notarios.length} notarios · {p.maletas} maletas</span>
                                  <ul style={{ margin: '4px 0 0 18px' }}>
                                    {p.notarios.map((n) => (
                                      <li key={n.id} style={{ marginBottom: 4 }}>
                                        {n.nombre} (CI {n.ci}) · {n.maletas} maletas{n.mesas?.length ? ` · mesas ${n.mesas.join(', ')}` : ''}
                                        {esBorrador && (
                                          <select className="select" style={{ marginLeft: 8, maxWidth: 320, padding: '2px 6px' }} defaultValue=""
                                            onChange={(e) => mover(n.id, e.target.value)} aria-label={`Mover a ${n.nombre}`}>
                                            <option value="">Mover a…</option>
                                            <option value="ninguno">Quitar de la ruta</option>
                                            {destinos.filter((d) => d.id !== r.vehiculoId).map((d) => <option key={d.id} value={d.id}>{d.texto}</option>)}
                                          </select>
                                        )}
                                      </li>
                                    ))}
                                  </ul>
                                </div>
                              ))}
                            </td>
                          </tr>
                        ),
                      ];
                    })}
                    {rutasFiltradas.length === 0 && <tr><td colSpan={6} className="empty">Sin rutas.</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          </section>

          {(lote.sinRuta.length > 0 || lote.vehiculosSinUso.length > 0) && (
            <section className="card fade-up" style={{ marginTop: 16 }}>
              <div className="card-head">
                <div>
                  <h2 className="card-title">Pendientes</h2>
                  <div className="card-sub">Notarios sin vehículo y vehículos libres (reserva).</div>
                </div>
              </div>
              <div className="card-body stack" style={{ paddingTop: 0 }}>
                {lote.sinRuta.length > 0 && (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead><tr><th>Notario sin ruta</th><th>Maletas</th><th>Motivo</th>{esBorrador && <th>Asignar</th>}</tr></thead>
                      <tbody>
                        {lote.sinRuta.map((s) => (
                          <tr key={s.id}>
                            <td><strong>{s.nombre}</strong> <span className="tabular" style={{ fontSize: 12 }}>CI {s.ci}</span></td>
                            <td>{s.maletas}</td>
                            <td>{s.motivo}</td>
                            {esBorrador && (
                              <td>
                                <select className="select" defaultValue="" onChange={(e) => mover(s.id, e.target.value)} aria-label={`Asignar vehículo a ${s.nombre}`}>
                                  <option value="">Elegir vehículo…</option>
                                  {destinos.map((d) => <option key={d.id} value={d.id}>{d.texto}</option>)}
                                </select>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {lote.vehiculosSinUso.length > 0 && (
                  <p className="page-sub">
                    Vehículos libres: {lote.vehiculosSinUso.map((v) => `${v.placa} (${v.descripcion})`).join(' · ')}
                  </p>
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
              <h2 className="card-title">Historial</h2>
              <div className="card-sub">Una planificación confirmada se puede revertir mientras ninguna ruta haya empezado.</div>
            </div>
          </div>
          <div className="card-body" style={{ paddingTop: 0 }}>
            <div className="table-wrap">
              <table className="data-table">
                <thead><tr><th>#</th><th>Estado</th><th>CDL</th><th>Creada</th><th>Confirmada</th><th>Rutas</th><th>Sin ruta</th><th /></tr></thead>
                <tbody>
                  {historial.map((h) => (
                    <tr key={h.id}>
                      <td>{h.id}</td>
                      <td><span className={`badge ${ESTADO_LOTE[h.estado]?.clase}`}>{ESTADO_LOTE[h.estado]?.texto}</span></td>
                      <td>{h.cdl}</td>
                      <td>{fecha(h.creado_en)}</td>
                      <td>{fecha(h.confirmado_en)}</td>
                      <td>{h.metricas?.rutas}</td>
                      <td>{h.metricas?.notariosSinRuta}</td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn btn-outline btn-sm" onClick={() => void cargar(h.id)}>Ver</button>{' '}
                        {esAdmin && h.estado === 'confirmado' && (
                          <button className="btn btn-outline btn-sm" disabled={!!trabajando} onClick={() => {
                            if (window.confirm('¿Revertir? Se borran sus rutas y los vehículos vuelven a estar disponibles.')) {
                              void ejecutar('revertir', `/ruteo/lotes/${h.id}/revertir`, null, (j) => `Planificación revertida (${j.rutasEliminadas} rutas).`, 'ninguno');
                            }
                          }}>Revertir</button>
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
