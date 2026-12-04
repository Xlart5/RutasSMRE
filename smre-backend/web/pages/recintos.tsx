import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import { apiFetch } from '../lib/api';
import { claims } from '../lib/auth';
import { COLOR_ESTADO_RECINTO, type PuntoMapa } from '../lib/mapa';
import { useRequireAuth } from '../lib/useRequireAuth';

const MapaPuntos = dynamic(() => import('../components/MapaPuntos'), { ssr: false });

type Estado = 'pendiente' | 'habilitado' | 'observado' | 'depurado';

type FilaRecinto = {
  id: string;
  codigo: string;
  nombre: string;
  municipio: string | null;
  circunscripcion: number | null;
  num_mesas: number | null;
  estado_verificacion: Estado;
  verificado_por: string | null;
  verificado_en: string | null;
  reemplazo_codigo: string | null;
  notarios: number;
  maletas: number;
  verificaciones: number;
};

type Verificacion = {
  id: string;
  cumple: boolean;
  checklist: Record<string, boolean>;
  observaciones: string | null;
  distancia_m: number | null;
  actor: string | null;
  notario: string | null;
  creado_en: string;
  fotos: number;
};

type Evento = {
  tipo: string;
  estado_anterior: string | null;
  estado_nuevo: string | null;
  actor: string | null;
  detalle: Record<string, any>;
  creado_en: string;
};

type Detalle = FilaRecinto & {
  direccion: string | null;
  provincia: string | null;
  motivo_depuracion: string | null;
  reemplazo_nombre: string | null;
  mesas: number;
  checklist: Array<{ clave: string; texto: string }>;
  verificaciones: Verificacion[];
  eventos: Evento[];
  notarios: Array<{ id: string; ci: string; nombres: string; apellidos: string; telefono: string | null; app: boolean }>;
};

type Sugerencia = {
  id: string;
  codigo: string;
  nombre: string;
  municipio: string | null;
  estado_verificacion: Estado;
  distancia_km: number;
  maletas: number;
};

const ESTADOS: Record<Estado, string> = {
  pendiente: 'Pendiente',
  habilitado: 'Habilitado',
  observado: 'Observado',
  depurado: 'Depurado',
};
const CLASE: Record<Estado, string> = {
  pendiente: 'badge-info',
  habilitado: 'badge-ok',
  observado: 'badge-warn',
  depurado: 'badge-danger',
};
const EVENTO: Record<string, string> = {
  verificacion: 'Verificación del notario',
  habilitado: 'Habilitado por el TED',
  rehabilitado: 'Rehabilitado por el TED',
  depurado: 'Depurado',
  reasignacion_salida: 'Mesas reasignadas a otro recinto',
  reasignacion_entrada: 'Recibió mesas de un recinto depurado',
  maletas: 'Cantidad de maletas cambiada',
};
const CIRCUNSCRIPCIONES = [20, 21, 22, 23, 24, 25, 26, 27, 28];
const POR_PAGINA = 50;

const fecha = (v?: string | null) =>
  v
    ? new Date(v).toLocaleString('es-BO', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
    : '—';

const mensajeError = async (r: Response, porDefecto: string) => {
  try {
    const j = await r.json();
    return Array.isArray(j?.message) ? j.message.join(' · ') : j?.message ?? porDefecto;
  } catch {
    return porDefecto;
  }
};

function Kpi({ etiqueta, valor, color }: { etiqueta: string; valor?: number; color: string }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{etiqueta}</div>
      <div className="kpi-value" style={{ color }}>
        {valor ?? 0}
      </div>
    </div>
  );
}

/** Foto de una verificación: se pide con el token y se muestra como blob. */
function FotoVerificacion({ verificacion, indice }: { verificacion: string; indice: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let vivo = true;
    let creada: string | null = null;
    void apiFetch(`/recintos/verificaciones/${verificacion}/fotos/${indice}`).then(async (r) => {
      if (!r.ok || !vivo) return;
      creada = URL.createObjectURL(await r.blob());
      setUrl(creada);
    });
    return () => {
      vivo = false;
      if (creada) URL.revokeObjectURL(creada);
    };
  }, [verificacion, indice]);
  if (!url) return <div className="skeleton" style={{ width: 96, height: 72, borderRadius: 8 }} />;
  return (
    <a href={url} target="_blank" rel="noreferrer">
      <img
        src={url}
        alt={`Foto ${indice + 1} de la verificación`}
        style={{ width: 96, height: 72, objectFit: 'cover', borderRadius: 8, border: '1px solid var(--border)' }}
      />
    </a>
  );
}

/**
 * Cantidad de maletas (una por mesa de sufragio) que recibe el recinto. Los
 * cambios se guardan solos, un momento después del último clic, para que
 * varios +1 seguidos lleguen como un solo cambio.
 */
function MaletasRecinto({
  recinto,
  editable,
  onGuardado,
}: {
  recinto: Detalle;
  editable: boolean;
  onGuardado: (n: number) => void;
}) {
  const guardado = recinto.num_mesas ?? 0;
  const [valor, setValor] = useState<number>(guardado);
  const [texto, setTexto] = useState(String(guardado));
  const [estado, setEstado] = useState<'listo' | 'pendiente' | 'guardando' | 'guardado'>('listo');
  const [error, setError] = useState<string | null>(null);
  const temporizador = useRef<number>();

  useEffect(() => {
    window.clearTimeout(temporizador.current);
    setEstado('listo');
    setError(null);
  }, [recinto.id]);

  useEffect(() => {
    setValor(guardado);
    setTexto(String(guardado));
  }, [recinto.id, guardado]);

  useEffect(() => () => window.clearTimeout(temporizador.current), []);

  const guardar = async (n: number) => {
    setEstado('guardando');
    try {
      const r = await apiFetch(`/recintos/${recinto.id}/mesas`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ numMesas: n }),
      });
      if (!r.ok) throw new Error(await mensajeError(r, 'No se pudo guardar la cantidad de maletas'));
      setEstado('guardado');
      onGuardado(n);
    } catch (e: any) {
      setValor(guardado);
      setTexto(String(guardado));
      setEstado('listo');
      setError(e?.message ?? 'No se pudo guardar la cantidad de maletas');
    }
  };

  const cambiar = (n: number) => {
    const v = Math.min(200, Math.max(0, Math.round(n)));
    setValor(v);
    setTexto(String(v));
    setError(null);
    window.clearTimeout(temporizador.current);
    if (v === guardado) {
      setEstado('listo');
      return;
    }
    setEstado('pendiente');
    temporizador.current = window.setTimeout(() => void guardar(v), 700);
  };

  const confirmarTexto = () => {
    const n = Number(texto);
    if (texto.trim() === '' || !Number.isFinite(n)) {
      setTexto(String(valor));
      return;
    }
    cambiar(n);
  };

  const depurado = recinto.estado_verificacion === 'depurado';
  const puede = editable && !depurado;
  const nota =
    estado === 'pendiente' || estado === 'guardando'
      ? 'Guardando…'
      : estado === 'guardado'
        ? 'Guardado'
        : recinto.num_mesas == null
          ? 'Sin dato del OEP'
          : `${recinto.maletas} registradas en el sistema`;

  return (
    <div className="maletas-recinto">
      <div>
        <strong id="maletas-titulo">Maletas que recibe</strong>
        <p className="page-sub" style={{ margin: '2px 0 0' }}>
          Una por mesa de sufragio.{' '}
          {depurado ? 'Un recinto depurado no recibe maletas.' : !editable ? 'Solo el administrador puede cambiarla.' : ''}
        </p>
      </div>
      <div className="contador" role="group" aria-labelledby="maletas-titulo">
        {puede && (
          <button
            type="button"
            className="contador-btn"
            onClick={() => cambiar(valor - 1)}
            disabled={valor <= 0}
            aria-label="Quitar una maleta"
          >
            −
          </button>
        )}
        {puede ? (
          <input
            className="contador-valor tabular"
            inputMode="numeric"
            value={texto}
            onChange={(e) => setTexto(e.target.value.replace(/\D/g, '').slice(0, 3))}
            onBlur={confirmarTexto}
            onKeyDown={(e) => e.key === 'Enter' && confirmarTexto()}
            aria-label="Cantidad de maletas"
          />
        ) : (
          <span className="contador-valor tabular">{recinto.num_mesas ?? '—'}</span>
        )}
        {puede && (
          <button
            type="button"
            className="contador-btn"
            onClick={() => cambiar(valor + 1)}
            disabled={valor >= 200}
            aria-label="Agregar una maleta"
          >
            +
          </button>
        )}
      </div>
      <span className="contador-nota" aria-live="polite">{nota}</span>
      {error && <div className="alert alert-danger" style={{ flexBasis: '100%' }}>{error}</div>}
    </div>
  );
}

/**
 * Recintos electorales: avance de la verificación que hacen los notarios y
 * depuración de los que no cumplen (con reasignación de sus mesas).
 */
export default function RecintosPage() {
  const autorizado = useRequireAuth();
  const esAdmin = (claims()?.realm_access?.roles || []).includes('admin');

  const [resumen, setResumen] = useState<Record<string, number> | null>(null);
  const [mapa, setMapa] = useState<Array<{ id: string; codigo: string; nombre: string; lat: number; lon: number; estado: Estado }>>([]);
  const [items, setItems] = useState<FilaRecinto[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [q, setQ] = useState('');
  const [estado, setEstado] = useState('');
  const [circ, setCirc] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [detalle, setDetalle] = useState<Detalle | null>(null);
  const [motivo, setMotivo] = useState('');
  const [sugerencias, setSugerencias] = useState<Sugerencia[] | null>(null);
  const [trabajando, setTrabajando] = useState(false);
  const detalleRef = useRef<HTMLElement>(null);

  const cargarLista = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(pagina), limit: String(POR_PAGINA) });
      if (q.trim()) params.set('q', q.trim());
      if (estado) params.set('estado', estado);
      if (circ) params.set('circunscripcion', circ);
      const r = await apiFetch(`/recintos?${params}`);
      if (!r.ok) throw new Error(await mensajeError(r, 'No se pudo cargar la lista de recintos'));
      const j = await r.json();
      setItems(j.items);
      setTotal(j.total);
    } catch (e: any) {
      setError(e?.message ?? 'Error de conexión');
    } finally {
      setCargando(false);
    }
  }, [pagina, q, estado, circ]);

  const cargarGeneral = useCallback(async () => {
    const [rRes, rMapa] = await Promise.all([apiFetch('/recintos/resumen'), apiFetch('/recintos/mapa')]);
    if (rRes.ok) setResumen(await rRes.json());
    if (rMapa.ok) setMapa(await rMapa.json());
  }, []);

  const abrir = useCallback(async (id: string, desplazar = true) => {
    setSugerencias(null);
    setMotivo('');
    const r = await apiFetch(`/recintos/${id}`);
    if (!r.ok) {
      setError(await mensajeError(r, 'No se pudo abrir el recinto'));
      return;
    }
    setDetalle(await r.json());
    if (desplazar) window.setTimeout(() => detalleRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  }, []);

  const recargar = useCallback(
    (id?: string) => {
      void cargarLista();
      void cargarGeneral();
      if (id) void abrir(id, false);
    },
    [cargarLista, cargarGeneral, abrir],
  );

  useEffect(() => {
    if (autorizado) void cargarLista();
  }, [autorizado, cargarLista]);
  useEffect(() => {
    if (autorizado) void cargarGeneral();
  }, [autorizado, cargarGeneral]);

  const filtrar = () => (pagina !== 1 ? setPagina(1) : void cargarLista());

  const accion = async (ruta: string, cuerpo: object, ok: string) => {
    if (!detalle) return;
    setTrabajando(true);
    setError(null);
    setAviso(null);
    try {
      const r = await apiFetch(`/recintos/${detalle.id}/${ruta}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      });
      if (!r.ok) throw new Error(await mensajeError(r, 'No se pudo completar la acción'));
      setAviso(ok);
      recargar(detalle.id);
    } catch (e: any) {
      setError(e?.message ?? 'Error');
    } finally {
      setTrabajando(false);
    }
  };

  const buscarSugerencias = async () => {
    if (!detalle) return;
    const r = await apiFetch(`/recintos/${detalle.id}/sugerencias`);
    if (!r.ok) {
      setError(await mensajeError(r, 'No se pudieron buscar recintos cercanos'));
      return;
    }
    setSugerencias(await r.json());
  };

  const reasignar = async (s: Sugerencia) => {
    if (!detalle) return;
    const texto =
      `¿Mover a "${s.nombre}" (${s.distancia_km} km) las ${detalle.maletas} maletas, ` +
      `${detalle.mesas} mesas y ${detalle.notarios.length} notarios de "${detalle.nombre}"?`;
    if (!window.confirm(texto)) return;
    await accion('reasignar', { destinoId: Number(s.id) }, `Mesas, maletas y notarios reasignados a ${s.nombre}.`);
    setSugerencias(null);
  };

  const puntos = useMemo<PuntoMapa[]>(
    () =>
      mapa.map((p) => ({
        id: String(p.id),
        lat: p.lat,
        lon: p.lon,
        color: COLOR_ESTADO_RECINTO[p.estado] ?? '#64748b',
        titulo: p.nombre,
        detalle: `${p.codigo} · ${ESTADOS[p.estado] ?? p.estado}`,
      })),
    [mapa],
  );

  if (!autorizado) return null;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Verificación de recintos</h1>
          <p className="page-sub">
            Los notarios verifican su recinto en el lugar. Si no cumple, queda
            observado hasta que el TED lo habilite o lo depure; un recinto depurado
            no recibe maletas y sus mesas pasan al recinto cercano que se elija.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-outline" onClick={() => recargar(detalle?.id)} disabled={cargando}>
            {cargando ? <span className="spinner spinner--dark" /> : 'Actualizar'}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {aviso && <div className="alert alert-ok">{aviso}</div>}

      <section className="kpi-grid" aria-label="Indicadores de recintos">
        <Kpi etiqueta="Recintos" valor={resumen?.total} color="var(--navy-600)" />
        <Kpi etiqueta="Pendientes" valor={resumen?.pendiente} color="var(--cyan-600)" />
        <Kpi etiqueta="Habilitados" valor={resumen?.habilitado} color="var(--ok-600)" />
        <Kpi etiqueta="Observados" valor={resumen?.observado} color="var(--gold-600)" />
        <Kpi etiqueta="Depurados" valor={resumen?.depurado} color="var(--danger-600)" />
      </section>

      <section className="card fade-up" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2 className="card-title">Mapa de verificación</h2>
            <div className="card-sub">
              {(Object.keys(ESTADOS) as Estado[]).map((k) => (
                <span key={k} style={{ marginRight: 12, whiteSpace: 'nowrap' }}>
                  <span
                    style={{
                      display: 'inline-block',
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      background: COLOR_ESTADO_RECINTO[k],
                      marginRight: 4,
                    }}
                  />
                  {ESTADOS[k]}
                </span>
              ))}
            </div>
          </div>
        </div>
        <div className="card-body" style={{ paddingTop: 0 }}>
          <MapaPuntos
            etiqueta="Mapa de recintos por estado de verificación"
            puntos={puntos}
            seleccionado={detalle ? String(detalle.id) : null}
            onSeleccionar={(id) => void abrir(id)}
          />
        </div>
      </section>

      {detalle && (
        <section ref={detalleRef} className="card fade-up" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div>
              <h2 className="card-title">
                {detalle.nombre}{' '}
                <span className={`badge ${CLASE[detalle.estado_verificacion]}`}>
                  {ESTADOS[detalle.estado_verificacion]}
                </span>
              </h2>
              <div className="card-sub">
                {detalle.codigo} · {[detalle.municipio, detalle.provincia].filter(Boolean).join(', ')}
                {detalle.circunscripcion ? ` · Circ. ${detalle.circunscripcion}` : ''} ·{' '}
                {detalle.num_mesas ?? '—'} maletas · {detalle.notarios.length} notarios
              </div>
            </div>
            <button className="btn btn-outline btn-sm" onClick={() => setDetalle(null)}>
              Cerrar
            </button>
          </div>
          <div className="card-body stack">
            {detalle.estado_verificacion === 'depurado' && (
              <div className="alert alert-danger">
                <span>
                  Depurado: {detalle.motivo_depuracion}
                  {detalle.reemplazo_codigo && (
                    <> · Sus mesas pasaron a <strong>{detalle.reemplazo_nombre}</strong> ({detalle.reemplazo_codigo})</>
                  )}
                </span>
              </div>
            )}

            <MaletasRecinto
              recinto={detalle}
              editable={esAdmin}
              onGuardado={(n) => {
                setItems((xs) => xs.map((x) => (x.id === detalle.id ? { ...x, num_mesas: n } : x)));
                void abrir(detalle.id, false);
              }}
            />

            {esAdmin && (
              <div className="stack" style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 12 }}>
                <strong>Decisión del TED</strong>
                <div className="toolbar">
                  {detalle.estado_verificacion !== 'habilitado' && (
                    <button
                      className="btn btn-primary"
                      disabled={trabajando}
                      onClick={() => {
                        if (window.confirm(`¿Habilitar "${detalle.nombre}" para la elección?`)) {
                          void accion('habilitar', {}, 'Recinto habilitado.');
                        }
                      }}
                    >
                      {detalle.estado_verificacion === 'depurado' ? 'Rehabilitar' : 'Habilitar'}
                    </button>
                  )}
                  {detalle.estado_verificacion !== 'depurado' && (
                    <>
                      <input
                        className="input"
                        style={{ flex: 1, minWidth: 240 }}
                        value={motivo}
                        onChange={(e) => setMotivo(e.target.value)}
                        placeholder="Motivo de la depuración (obligatorio)"
                        aria-label="Motivo de la depuración"
                      />
                      <button
                        className="btn btn-outline"
                        style={{ color: 'var(--danger-600)' }}
                        disabled={trabajando || motivo.trim().length < 5}
                        onClick={() => {
                          if (window.confirm(`¿Depurar "${detalle.nombre}"? No se votará ahí ni recibirá maletas.`)) {
                            void accion('depurar', { motivo: motivo.trim() }, 'Recinto depurado. Reasigne sus mesas.');
                          }
                        }}
                      >
                        Depurar recinto
                      </button>
                    </>
                  )}
                  {detalle.estado_verificacion === 'depurado' &&
                    (detalle.maletas > 0 || detalle.mesas > 0 || detalle.notarios.length > 0) && (
                      <button className="btn btn-primary" disabled={trabajando} onClick={() => void buscarSugerencias()}>
                        Reasignar mesas a un recinto cercano
                      </button>
                    )}
                </div>
                {sugerencias && (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Recinto cercano</th>
                          <th>Distancia</th>
                          <th>Estado</th>
                          <th>Maletas</th>
                          <th />
                        </tr>
                      </thead>
                      <tbody>
                        {sugerencias.map((s) => (
                          <tr key={s.id}>
                            <td>
                              <strong>{s.nombre}</strong>
                              <div className="tabular" style={{ fontSize: 12 }}>{s.codigo} · {s.municipio}</div>
                            </td>
                            <td className="tabular">{s.distancia_km} km</td>
                            <td><span className={`badge ${CLASE[s.estado_verificacion]}`}>{ESTADOS[s.estado_verificacion]}</span></td>
                            <td>{s.maletas}</td>
                            <td>
                              <button className="btn btn-outline btn-sm" disabled={trabajando} onClick={() => void reasignar(s)}>
                                Reasignar aquí
                              </button>
                            </td>
                          </tr>
                        ))}
                        {sugerencias.length === 0 && (
                          <tr><td colSpan={5} className="empty">No hay recintos habilitados o pendientes cerca.</td></tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            <div>
              <strong>Verificaciones de los notarios</strong>
              {detalle.verificaciones.length === 0 && <p className="page-sub">Aún nadie verificó este recinto.</p>}
              <div className="stack" style={{ marginTop: 8 }}>
                {detalle.verificaciones.map((v) => {
                  const fallas = detalle.checklist.filter((c) => v.checklist?.[c.clave] === false);
                  return (
                    <div key={v.id} style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 12 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        <span className={`badge ${v.cumple ? 'badge-ok' : 'badge-danger'}`}>
                          {v.cumple ? 'Cumple' : 'No cumple'}
                        </span>
                        <strong>{v.notario ?? v.actor}</strong>
                        <span className="tabular">{fecha(v.creado_en)}</span>
                        {v.distancia_m != null && <span className="tabular">a {Math.round(v.distancia_m)} m</span>}
                      </div>
                      {fallas.length > 0 && (
                        <ul style={{ margin: '8px 0 0 18px' }}>
                          {fallas.map((f) => (
                            <li key={f.clave}>{f.texto}: <strong>no</strong></li>
                          ))}
                        </ul>
                      )}
                      {v.observaciones && <p style={{ margin: '8px 0 0' }}>“{v.observaciones}”</p>}
                      {v.fotos > 0 && (
                        <div style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
                          {Array.from({ length: v.fotos }, (_, i) => (
                            <FotoVerificacion key={i} verificacion={v.id} indice={i} />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {detalle.notarios.length > 0 && (
              <div>
                <strong>Notarios asignados</strong>
                <p className="page-sub" style={{ marginTop: 4 }}>
                  {detalle.notarios
                    .map((n) => `${n.apellidos} ${n.nombres}${n.telefono ? ` (${n.telefono})` : ''}${n.app ? '' : ' · sin app'}`)
                    .join(' · ')}
                </p>
              </div>
            )}

            <div>
              <strong>Bitácora</strong>
              <div className="table-wrap" style={{ marginTop: 8 }}>
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Evento</th>
                      <th>Estado</th>
                      <th>Por</th>
                      <th>Detalle</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detalle.eventos.map((e, i) => (
                      <tr key={i}>
                        <td className="tabular">{fecha(e.creado_en)}</td>
                        <td>{EVENTO[e.tipo] ?? e.tipo}</td>
                        <td>
                          {e.estado_anterior === e.estado_nuevo
                            ? ESTADOS[e.estado_nuevo as Estado] ?? '—'
                            : `${ESTADOS[e.estado_anterior as Estado] ?? '—'} → ${ESTADOS[e.estado_nuevo as Estado] ?? '—'}`}
                        </td>
                        <td>{e.actor}</td>
                        <td>
                          {e.detalle?.motivo ??
                            (e.detalle?.destino
                              ? `${e.detalle.maletas} maletas, ${e.detalle.mesas} mesas, ${e.detalle.notarios} notarios → ${e.detalle.destino.nombre}`
                              : e.detalle?.origen
                                ? `${e.detalle.maletas} maletas, ${e.detalle.mesas} mesas, ${e.detalle.notarios} notarios ← ${e.detalle.origen.nombre}`
                                : e.tipo === 'maletas'
                                  ? `${e.detalle?.anterior ?? '—'} → ${e.detalle?.nuevo} maletas`
                                  : e.tipo === 'verificacion'
                                  ? `${e.detalle?.cumple ? 'Cumple' : 'No cumple'} · ${e.detalle?.fotos ?? 0} fotos`
                                  : e.detalle?.observaciones ?? '')}
                        </td>
                      </tr>
                    ))}
                    {detalle.eventos.length === 0 && (
                      <tr><td colSpan={5} className="empty">Sin movimientos.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>
      )}

      <section className="card fade-up" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2 className="card-title">Listado</h2>
            <div className="card-sub">{total} recintos · primero los observados y depurados.</div>
          </div>
        </div>
        <div className="card-body" style={{ paddingTop: 0 }}>
          <div className="toolbar">
            <input
              className="input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && filtrar()}
              placeholder="Código o nombre del recinto…"
              aria-label="Buscar recinto"
            />
            <select className="select" value={estado} onChange={(e) => { setEstado(e.target.value); setPagina(1); }} aria-label="Estado">
              <option value="">Todos los estados</option>
              {(Object.keys(ESTADOS) as Estado[]).map((k) => (
                <option key={k} value={k}>{ESTADOS[k]}</option>
              ))}
            </select>
            <select className="select" value={circ} onChange={(e) => { setCirc(e.target.value); setPagina(1); }} aria-label="Circunscripción">
              <option value="">Todas las circunscripciones</option>
              {CIRCUNSCRIPCIONES.map((c) => (
                <option key={c} value={c}>Circunscripción {c}</option>
              ))}
            </select>
            <button className="btn btn-primary" onClick={filtrar} disabled={cargando}>
              Buscar
            </button>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Recinto</th>
                  <th>Municipio</th>
                  <th>Notarios</th>
                  <th>Maletas</th>
                  <th>Verificaciones</th>
                  <th>Estado</th>
                  <th>Última verificación</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id} onClick={() => void abrir(r.id)} style={{ cursor: 'pointer' }}>
                    <td className="tabular">{r.codigo}</td>
                    <td><strong>{r.nombre}</strong></td>
                    <td>{r.municipio ?? '—'}</td>
                    <td>{r.notarios}</td>
                    <td>
                      <span className="tabular">{r.num_mesas ?? '—'}</span>
                      {r.maletas > 0 && <div className="tabular" style={{ fontSize: 12, color: 'var(--text-3)' }}>{r.maletas} registradas</div>}
                    </td>
                    <td>{r.verificaciones}</td>
                    <td><span className={`badge ${CLASE[r.estado_verificacion]}`}>{ESTADOS[r.estado_verificacion]}</span></td>
                    <td>{r.verificado_por ? `${r.verificado_por} · ${fecha(r.verificado_en)}` : '—'}</td>
                  </tr>
                ))}
                {items.length === 0 && (
                  <tr>
                    <td colSpan={8} className="empty">{cargando ? 'Cargando…' : 'No hay recintos con estos filtros.'}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: 12 }}>
            <span className="tabular">Página {pagina} de {paginas}</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button className="btn btn-outline btn-sm" onClick={() => setPagina((p) => p - 1)} disabled={pagina <= 1 || cargando}>
                Anterior
              </button>
              <button className="btn btn-outline btn-sm" onClick={() => setPagina((p) => p + 1)} disabled={pagina >= paginas || cargando}>
                Siguiente
              </button>
            </div>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
