import dynamic from 'next/dynamic';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import { apiFetch } from '../lib/api';
import { duracion, horaBo, type PuntoRecorrido } from '../lib/cronologia';
import { useRequireAuth } from '../lib/useRequireAuth';

const MapaCronologia = dynamic(() => import('../components/MapaCronologia'), { ssr: false });

type Segmento =
  | { tipo: 'parada'; inicio: number; fin: number; lat: number; lon: number; puntos: number; lugar: string | null; lugarTipo: string | null; cerca: string | null }
  | { tipo: 'trayecto'; inicio: number; fin: number; distanciaKm: number; velocidadMaxKmh: number; velocidadPromKmh: number; modo: 'vehiculo' | 'a_pie' };

type Evento = { clase: string; tipo: string; detalle: string | null; referencia: string | null; ts: number; segmento: number | null };

/** Tramo en que el celular perdió la conexión y guardó sus puntos en cola. */
type Corte = { inicio: number; fin: number; duracionMs: number; puntos: number; enviadoEn: number | null; enCurso: boolean; segmento: number | null };

type Cronologia = {
  fecha: string;
  persona: { nombre: string | null; ci: string | null; recinto: string | null } | null;
  resumen: {
    distanciaKm: number; enMovimientoMin: number; detenidoMin: number; paradas: number; trayectos: number; puntos: number;
    inicio: number | null; fin: number | null; cortes?: number; sinConexionMin?: number;
  };
  segmentos: Segmento[];
  eventos: Evento[];
  sinConexion?: Corte[];
  recorrido: PuntoRecorrido[];
};

type Dispositivo = { chofer_id: string; nombre: string | null; ci: string | null; placa: string | null; puntos: number };

const VELOCIDADES = [1, 5, 10, 50, 100, 500];

const EVENTO: Record<string, string> = {
  salida_cdl: 'Recibió la maleta en el CDL',
  en_camino: 'Maleta en camino',
  llegada_recinto: 'Entregó la maleta en el recinto',
  salida_recinto: 'Recogió la maleta del recinto',
  llegada_cdl: 'Devolvió la maleta al CDL',
  observacion: 'Observación sobre la maleta',
  registro: 'Maleta registrada',
  recinto_cumple: 'Verificó su recinto: cumple',
  recinto_no_cumple: 'Verificó su recinto: no cumple',
  inicio_recorrido: 'Inició el recorrido',
};

/** Duración de un corte: en segundos si fue de menos de un minuto. */
const duracionCorte = (ms: number) => (ms < 60_000 ? `${Math.max(1, Math.round(ms / 1000))} s` : duracion(ms));

const hoy = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/La_Paz' }).format(new Date());
const moverDia = (f: string, d: number) => {
  const x = new Date(`${f}T12:00:00`);
  x.setDate(x.getDate() + d);
  return x.toISOString().slice(0, 10);
};

/**
 * Cronología del día de un notario (o de cualquier celular): paradas y
 * trayectos en orden, eventos de sus maletas y reproducción animada del
 * recorrido sobre el mapa.
 */
export default function CronologiaPage() {
  const autorizado = useRequireAuth();
  const router = useRouter();
  const [fecha, setFecha] = useState(hoy());
  const [chofer, setChofer] = useState('');
  const [dispositivos, setDispositivos] = useState<Dispositivo[]>([]);
  const [datos, setDatos] = useState<Cronologia | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elegido, setElegido] = useState<number | null>(null);
  const [tiempo, setTiempo] = useState<number | null>(null);
  const [reproduciendo, setReproduciendo] = useState(false);
  const [velocidad, setVelocidad] = useState(100);
  const listaRef = useRef<HTMLDivElement>(null);

  // Parámetros de la URL (?chofer=…&fecha=…), p. ej. desde el historial.
  useEffect(() => {
    if (!router.isReady) return;
    if (typeof router.query.fecha === 'string') setFecha(router.query.fecha);
    if (typeof router.query.chofer === 'string') setChofer(router.query.chofer);
  }, [router.isReady, router.query.fecha, router.query.chofer]);

  useEffect(() => {
    if (!autorizado) return;
    void apiFetch(`/timeline/dispositivos?fecha=${fecha}`).then(async (r) => {
      if (r.ok) setDispositivos((await r.json()).dispositivos);
    });
  }, [autorizado, fecha]);

  const cargar = useCallback(async () => {
    if (!chofer) return;
    setCargando(true);
    setError(null);
    setReproduciendo(false);
    setTiempo(null);
    setElegido(null);
    try {
      const r = await apiFetch(`/timeline/${chofer}?fecha=${fecha}`);
      if (!r.ok) throw new Error('No se pudo cargar la cronología');
      setDatos(await r.json());
    } catch (e: any) {
      setError(e?.message ?? 'Error');
      setDatos(null);
    } finally {
      setCargando(false);
    }
  }, [chofer, fecha]);

  useEffect(() => {
    if (autorizado) void cargar();
  }, [autorizado, cargar]);

  // Reproducción: avanza el reloj a la velocidad elegida.
  useEffect(() => {
    if (!reproduciendo || !datos?.resumen.inicio) return;
    const fin = datos.resumen.fin!;
    let previo = performance.now();
    let id = 0;
    const paso = (ahora: number) => {
      const dt = ahora - previo;
      previo = ahora;
      setTiempo((t) => {
        const nuevo = (t ?? datos.resumen.inicio!) + dt * velocidad;
        if (nuevo >= fin) {
          setReproduciendo(false);
          return fin;
        }
        return nuevo;
      });
      id = requestAnimationFrame(paso);
    };
    id = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(id);
  }, [reproduciendo, velocidad, datos]);

  // Durante la reproducción se marca el segmento en curso.
  const segmentoActual = useMemo(() => {
    if (tiempo == null || !datos) return null;
    const i = datos.segmentos.findIndex((s) => tiempo >= s.inicio && tiempo <= s.fin);
    return i >= 0 ? i : null;
  }, [tiempo, datos]);

  useEffect(() => {
    if (segmentoActual == null || !reproduciendo) return;
    listaRef.current?.querySelector(`[data-seg="${segmentoActual}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [segmentoActual, reproduciendo]);

  const paradas = useMemo(() => {
    let n = 0;
    return (datos?.segmentos ?? []).flatMap((s, i) =>
      s.tipo === 'parada'
        ? [{ indice: ++n, segmento: i, lat: s.lat, lon: s.lon, titulo: `${n}. ${s.lugar ?? (s.cerca ? `Cerca de ${s.cerca}` : 'Parada')} · ${horaBo(s.inicio)}–${horaBo(s.fin)}` }]
        : [],
    );
  }, [datos]);

  const seleccionar = (i: number) => {
    setElegido((x) => (x === i ? null : i));
    setReproduciendo(false);
    setTiempo(datos ? datos.segmentos[i].inicio : null);
  };

  if (!autorizado) return null;
  const r = datos?.resumen;
  const resaltado = elegido != null && datos ? { inicio: datos.segmentos[elegido].inicio, fin: datos.segmentos[elegido].fin } : null;
  let numeroParada = 0;

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Cronología del recorrido</h1>
          <p className="page-sub">
            El día de un notario en orden: dónde se detuvo, cuánto tiempo, por dónde
            viajó y qué hizo con sus maletas. Use la reproducción para ver el recorrido
            en movimiento.
          </p>
        </div>
      </div>

      <section className="card fade-up">
        <div className="card-body">
          <div className="toolbar">
            <button className="btn btn-outline btn-sm" onClick={() => setFecha((f) => moverDia(f, -1))} aria-label="Día anterior">◀</button>
            <input className="input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} aria-label="Fecha" style={{ maxWidth: 170 }} />
            <button className="btn btn-outline btn-sm" onClick={() => setFecha((f) => moverDia(f, 1))} aria-label="Día siguiente">▶</button>
            <select className="select" value={chofer} onChange={(e) => setChofer(e.target.value)} aria-label="Notario o celular" style={{ minWidth: 300 }}>
              <option value="">{dispositivos.length ? 'Elija un notario o celular…' : 'Nadie registró recorrido ese día'}</option>
              {chofer && !dispositivos.some((d) => d.chofer_id === chofer) && <option value={chofer}>Celular elegido (sin puntos ese día)</option>}
              {dispositivos.map((d) => (
                <option key={d.chofer_id} value={d.chofer_id}>
                  {d.nombre ?? 'Celular sin nombre'}{d.ci ? ` · CI ${d.ci}` : ''}{d.placa ? ` · ${d.placa}` : ''} · {d.puntos} puntos
                </option>
              ))}
            </select>
            {cargando && <span className="spinner spinner--dark" />}
          </div>
        </div>
      </section>

      {error && <div className="alert alert-danger" style={{ marginTop: 16 }}>{error}</div>}

      {datos && r && (
        <>
          <section className="kpi-grid" style={{ marginTop: 16 }} aria-label="Resumen del día">
            <div className="kpi"><div className="kpi-label">Distancia</div><div className="kpi-value" style={{ color: 'var(--navy-600)' }}>{r.distanciaKm}<span style={{ fontSize: 14 }}> km</span></div></div>
            <div className="kpi"><div className="kpi-label">En movimiento</div><div className="kpi-value" style={{ color: 'var(--ok-600)', fontSize: 22 }}>{duracion(r.enMovimientoMin * 60_000)}</div></div>
            <div className="kpi"><div className="kpi-label">Detenido</div><div className="kpi-value" style={{ color: 'var(--gold-600)', fontSize: 22 }}>{duracion(r.detenidoMin * 60_000)}</div></div>
            <div className="kpi"><div className="kpi-label">Paradas</div><div className="kpi-value" style={{ color: 'var(--blue-600)' }}>{r.paradas}</div></div>
            <div className="kpi">
              <div className="kpi-label">Sin conexión</div>
              <div className="kpi-value" style={{ color: r.cortes ? 'var(--danger-500)' : 'var(--ok-600)', fontSize: 22 }}>
                {r.cortes ? duracionCorte((datos.sinConexion ?? []).reduce((t, c) => t + c.duracionMs, 0)) : 'Nunca'}
                {r.cortes ? <span style={{ fontSize: 13, fontWeight: 400 }}> · {r.cortes} {r.cortes === 1 ? 'corte' : 'cortes'}</span> : null}
              </div>
            </div>
            <div className="kpi"><div className="kpi-label">Primer y último punto</div><div className="kpi-value" style={{ color: 'var(--cyan-600)', fontSize: 20 }}>{r.inicio ? `${horaBo(r.inicio)} – ${horaBo(r.fin!)}` : '—'}</div></div>
          </section>

          {!datos.segmentos.length ? (
            <div className="alert alert-info" style={{ marginTop: 16 }}><span>Sin recorrido registrado ese día.</span></div>
          ) : (
            <section className="card fade-up" style={{ marginTop: 16 }}>
              <div className="card-head">
                <div>
                  <h2 className="card-title">{datos.persona?.nombre ?? 'Celular'} {datos.persona?.ci ? <span style={{ fontSize: 13, fontWeight: 400 }}>· CI {datos.persona.ci}</span> : null}</h2>
                  <div className="card-sub">{datos.persona?.recinto ? `Recinto asignado: ${datos.persona.recinto} · ` : ''}{r.puntos} puntos GPS</div>
                </div>
              </div>
              <div className="card-body" style={{ paddingTop: 0 }}>
                {/* Reproducción */}
                <div className="toolbar" style={{ alignItems: 'center' }}>
                  <button
                    className="btn btn-primary btn-sm"
                    onClick={() => {
                      if (!reproduciendo && (tiempo == null || tiempo >= r.fin!)) setTiempo(r.inicio);
                      setReproduciendo((x) => !x);
                    }}
                    aria-label={reproduciendo ? 'Pausar' : 'Reproducir'}
                  >
                    {reproduciendo ? '❚❚ Pausa' : '▶ Reproducir'}
                  </button>
                  <div role="group" aria-label="Velocidad" style={{ display: 'flex', gap: 4 }}>
                    {VELOCIDADES.map((v) => (
                      <button key={v} className={`btn btn-sm ${velocidad === v ? 'btn-primary' : 'btn-outline'}`} onClick={() => setVelocidad(v)}>{v}×</button>
                    ))}
                  </div>
                  <input
                    type="range"
                    min={r.inicio!}
                    max={r.fin!}
                    step={1000}
                    value={tiempo ?? r.inicio!}
                    onChange={(e) => { setReproduciendo(false); setTiempo(Number(e.target.value)); }}
                    style={{ flex: 1, minWidth: 200 }}
                    aria-label="Momento del recorrido"
                  />
                  <span className="tabular" style={{ minWidth: 70 }}>{horaBo(tiempo ?? r.inicio!)}</span>
                </div>

                <div className="despliegue-grid" style={{ display: 'grid', gridTemplateColumns: '360px minmax(0, 1fr)', gap: 12 }}>
                  <div ref={listaRef} style={{ maxHeight: 520, overflowY: 'auto', paddingRight: 4 }}>
                    {datos.segmentos.map((s, i) => {
                      const eventos = datos.eventos.filter((e) => e.segmento === i);
                      const cortes = (datos.sinConexion ?? []).filter((c) => c.segmento === i);
                      const activo = i === elegido || i === segmentoActual;
                      const esParada = s.tipo === 'parada';
                      if (esParada) numeroParada++;
                      return (
                        <div key={i} data-seg={i} style={{ display: 'flex', gap: 10 }}>
                          {/* Línea de tiempo: punto para paradas, tramo vertical para trayectos */}
                          <div style={{ width: 26, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                            {esParada ? (
                              <div style={{ width: 24, height: 24, borderRadius: '50%', background: '#0a1a33', border: '2px solid #c9a227', color: '#fff', display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 700, marginTop: 8 }}>{numeroParada}</div>
                            ) : (
                              <div style={{ width: 4, flex: 1, minHeight: 40, background: activo ? '#c9a227' : 'var(--border)', borderRadius: 2, margin: '2px 0' }} />
                            )}
                          </div>
                          <button
                            onClick={() => seleccionar(i)}
                            style={{
                              flex: 1, textAlign: 'left', margin: '4px 0', padding: '8px 10px', borderRadius: 10, cursor: 'pointer',
                              border: `1px solid ${activo ? '#c9a227' : 'var(--border)'}`,
                              background: activo ? 'var(--surface-3)' : esParada ? 'var(--surface-2)' : 'transparent',
                              color: 'inherit', font: 'inherit',
                            }}
                          >
                            {s.tipo === 'parada' ? (
                              <>
                                <strong>{s.lugar ?? (s.cerca ? `Cerca de ${s.cerca}` : 'Parada')}</strong>
                                {s.lugarTipo === 'cdl' && <span className="badge badge-gold" style={{ marginLeft: 6 }}>CDL</span>}
                                {s.lugarTipo === 'recinto' && <span className="badge badge-blue" style={{ marginLeft: 6 }}>Recinto</span>}
                                <div style={{ fontSize: 12 }}>{horaBo(s.inicio)} – {horaBo(s.fin)} · {duracion(s.fin - s.inicio)}</div>
                              </>
                            ) : (
                              <>
                                <strong>{s.modo === 'vehiculo' ? '🚌 En vehículo' : '🚶 A pie'}</strong>
                                <div style={{ fontSize: 12 }}>
                                  {horaBo(s.inicio)} – {horaBo(s.fin)} · {duracion(s.fin - s.inicio)} · {s.distanciaKm} km · {s.velocidadPromKmh} km/h prom. (máx. {s.velocidadMaxKmh})
                                </div>
                              </>
                            )}
                            {eventos.map((e, k) => (
                              <div key={k} style={{ fontSize: 12, marginTop: 4, paddingLeft: 8, borderLeft: '2px solid #c9a227' }}>
                                <span className="tabular">{horaBo(e.ts)}</span> · {EVENTO[e.tipo] ?? e.tipo}
                                {e.referencia ? ` · ${e.referencia}` : ''}
                              </div>
                            ))}
                            {cortes.map((c, k) => (
                              <div
                                key={`corte-${k}`}
                                style={{ fontSize: 12, marginTop: 6, padding: '6px 8px', borderRadius: 8, borderLeft: '3px solid var(--danger-500)', background: 'var(--danger-100)' }}
                              >
                                <strong>📵 Perdió la conexión a las <span className="tabular">{horaBo(c.inicio)}</span></strong>
                                <div>
                                  {c.enCurso ? (
                                    <>Sigue sin conexión desde hace {duracionCorte(c.duracionMs)}.</>
                                  ) : (
                                    <>Volvió a las <span className="tabular">{horaBo(c.fin)}</span> · {duracionCorte(c.duracionMs)} sin conexión</>
                                  )}
                                </div>
                                <div style={{ opacity: 0.85 }}>
                                  {c.puntos} {c.puntos === 1 ? 'punto guardado' : 'puntos guardados'} en el teléfono
                                  {c.enviadoEn ? <> · enviados a las <span className="tabular">{horaBo(c.enviadoEn)}</span></> : ' · todavía no se enviaron'}
                                </div>
                              </div>
                            ))}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                  <MapaCronologia
                    recorrido={datos.recorrido}
                    paradas={paradas}
                    resaltado={resaltado}
                    tiempo={tiempo}
                    onSeleccionarParada={(n) => {
                      const p = paradas.find((x) => x.indice === n);
                      if (p) seleccionar(p.segmento);
                    }}
                  />
                </div>
              </div>
            </section>
          )}
        </>
      )}
    </AppShell>
  );
}
