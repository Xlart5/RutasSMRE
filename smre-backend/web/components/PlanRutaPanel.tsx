import { useEffect, useMemo, useRef, useState } from 'react';

export type ParadaPlan = {
  orden: number;
  recintoId: number;
  codigo: string;
  nombre: string;
  direccion?: string | null;
  latitud: number;
  longitud: number;
  estado: string;
  distanciaKm: number | null;
  etaMin: number | null;
};

export type RutaPlan = {
  id: string;
  codigo: string;
  nombre: string;
  estado: string;
  choferId?: string | null;
  distanciaKm: number | null;
  duracionMin: number | null;
  optimizada: boolean;
  geometria: [number, number][];
  paradas: ParadaPlan[];
};

export type ParadaPrediccion = ParadaPlan & {
  fraccion: number | null;
  superada?: boolean;
  distanciaRestanteM: number | null;
  etaMinRestante: number | null;
  llegando: boolean;
};

export type Prediccion = {
  disponible: boolean;
  mensaje?: string;
  ruta?: {
    id: string;
    codigo: string;
    nombre: string;
    estado: string;
    distanciaKm: number | null;
    duracionMin: number | null;
    paradas: number;
  };
  actual?: {
    lat: number;
    lon: number;
    velocidadKmh: number;
    timestamp: string;
  };
  puntoRuta?: { lat: number; lon: number };
  desvioMetros?: number;
  enRuta?: boolean;
  avancePct?: number;
  distanciaRestanteM?: number;
  siguienteParada?: ParadaPrediccion | null;
  fueraDeOrden?: boolean;
  paradas?: ParadaPrediccion[];
  proyeccion?: {
    horizonteSegundos: number;
    velocidadUsadaKmh: number;
    distanciaMetros: number;
    fraccion: number;
    punto: { lat: number; lon: number };
    tramo: [number, number][];
    finDeRuta: boolean;
  };
  regresion?: {
    disponible: boolean;
    mensaje?: string;
    modelo?: string;
    variableDependiente?: string;
    variableIndependiente?: string;
    horizonteSegundos?: number;
    muestras?: number;
    ventanaMin?: number;
    beta0?: number;
    beta1?: number;
    r2?: number;
    velocidadKmh?: number;
    sActualKm?: number;
    sPredichaKm?: number;
    avanceM?: number;
    punto?: { lat: number; lon: number };
    tramo?: [number, number][];
    finDeRuta?: boolean;
    siguienteParada?: {
      orden: number;
      codigo: string;
      nombre: string;
      distanciaM: number;
      etaMin: number | null;
    } | null;
    confiable?: boolean;
    motivo?: string | null;
  };
};

export type RutaResumen = {
  id: string;
  codigo: string;
  nombre: string;
  estado: string;
  choferId?: string | null;
  distanciaKm: number | null;
  duracionMin: number | null;
  optimizada: boolean;
  creadaEn: string;
  paradas: number;
  completadas: number;
};

function minutos(m: number | null | undefined): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return '—';
  if (m < 60) return `${Math.max(1, Math.round(m))} min`;
  const h = Math.floor(m / 60);
  const r = Math.round(m % 60);
  return `${h} h ${String(r).padStart(2, '0')} min`;
}

function distancia(m: number | null | undefined): string {
  if (m === null || m === undefined || !Number.isFinite(m)) return '—';
  if (m < 1000) return `${Math.round(m)} m`;
  return `${(m / 1000).toFixed(1)} km`;
}

type Props = {
  plan: RutaPlan | null;
  pred: Prediccion | null;
  rutas: RutaResumen[];
  abierto: boolean;
  cargando: boolean;
  onToggle: () => void;
  onSeleccionar: (id: string) => void;
  onPlanificar: () => void;
};

export default function PlanRutaPanel({
  plan,
  pred,
  rutas,
  abierto,
  cargando,
  onToggle,
  onSeleccionar,
  onPlanificar,
}: Props) {
  const paradas = useMemo<ParadaPrediccion[]>(() => {
    if (pred?.paradas?.length) return pred.paradas;
    return (plan?.paradas ?? []).map((p) => ({
      ...p,
      fraccion: null,
      distanciaRestanteM: null,
      etaMinRestante: null,
      llegando: false,
    }));
  }, [plan, pred]);

  const bodyRef = useRef<HTMLDivElement>(null);
  const [hayMas, setHayMas] = useState(false);

  // Muestra un degradado al pie del panel cuando queda contenido por ver,
  // para que la tarjeta de regresión no parezca recortada.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el) return;
    const medir = () =>
      setHayMas(el.scrollHeight - el.scrollTop - el.clientHeight > 8);
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(el);
    const mo = new MutationObserver(medir);
    mo.observe(el, { childList: true, subtree: true, characterData: true });
    el.addEventListener('scroll', medir, { passive: true });
    window.addEventListener('resize', medir);
    return () => {
      ro.disconnect();
      mo.disconnect();
      el.removeEventListener('scroll', medir);
      window.removeEventListener('resize', medir);
    };
  }, [abierto, plan?.id]);

  if (!abierto) return null;

  const siguiente =
    pred?.siguienteParada ??
    paradas.find((p) => p.estado === 'pendiente') ??
    null;
  const avance = Math.max(0, Math.min(100, pred?.avancePct ?? 0));
  const enRuta = pred?.enRuta ?? true;
  const desvio = pred?.desvioMetros ?? null;

  return (
    <aside className="map-plan glass" aria-label="Ruta planificada y proyección">
      <div className="plan-panel__head">
        <div className="plan-panel__title">
          <span className="plan-panel__icon" aria-hidden="true">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none">
              <circle cx="6" cy="18" r="2.4" stroke="currentColor" strokeWidth="1.8" />
              <circle cx="18" cy="6" r="2.4" stroke="currentColor" strokeWidth="1.8" />
              <path d="M8.4 18H13a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </span>
          <div>
            <div className="plan-panel__kicker">Ruta planificada</div>
            <div className="plan-panel__name">
              {plan?.nombre || 'Sin ruta activa'}
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm plan-panel__collapse"
            onClick={onToggle}
            aria-label="Ocultar panel de ruta"
          >
            ×
          </button>
        </div>

        <select
          className="input plan-panel__select"
          value={plan?.id || ''}
          onChange={(e) => onSeleccionar(e.target.value)}
          aria-label="Seleccionar ruta planificada"
        >
          <option value="">Seleccionar ruta…</option>
          {plan && !rutas.some((r) => r.id === plan?.id) && (
            <option value={plan.id}>
              {plan.codigo} · {plan.nombre}
            </option>
          )}
          {rutas.map((r) => (
            <option key={r.id} value={r.id}>
              {r.codigo} · {r.nombre}
            </option>
          ))}
        </select>
      </div>

      <div className={`plan-panel__scroll ${hayMas ? 'is-more' : ''}`}>
        <div className="plan-panel__body" ref={bodyRef}>
        {!plan && (
          <div className="plan-empty">
            <p>
              Todavía no hay una ruta planificada. Elegí los recintos y el
              sistema calcula el orden óptimo de visita.
            </p>
            <button type="button" className="btn btn-gold" onClick={onPlanificar}>
              Planificar ruta
            </button>
          </div>
        )}

        {plan && (
          <>
            <div className="plan-progress" aria-label={`Avance ${avance.toFixed(0)}%`}>
              <div className="plan-progress__bar">
                <span style={{ width: `${avance}%` }} />
              </div>
              <div className="plan-progress__meta">
                <span>{avance.toFixed(0)}% recorrido</span>
                <span>{plan.paradas.length} recintos</span>
              </div>
            </div>

            {pred?.disponible === false && (
              <div className="plan-note">{pred.mensaje}</div>
            )}

            {siguiente && (
              <div className="plan-next" aria-live="polite">
                <div className="plan-next__top">
                  <span className="plan-next__badge">{siguiente.orden}</span>
                  <div className="plan-next__text">
                    <div className="plan-next__label">
                      {siguiente.llegando ? 'Llegando al recinto' : 'Próximo recinto'}
                    </div>
                    <div className="plan-next__name">{siguiente.nombre}</div>
                    <div className="plan-next__code">{siguiente.codigo}</div>
                  </div>
                </div>
                <div className="plan-next__stats">
                  <div>
                    <span>Distancia</span>
                    <b>{distancia(siguiente.distanciaRestanteM)}</b>
                  </div>
                  <div>
                    <span>ETA</span>
                    <b>{minutos(siguiente.etaMinRestante)}</b>
                  </div>
                  <div>
                    <span>Proyección</span>
                    <b>
                      {pred?.proyeccion
                        ? `${pred.proyeccion.horizonteSegundos} s`
                        : '—'}
                    </b>
                  </div>
                </div>
              </div>
            )}

            <div className="plan-metrics">
              <div className="plan-metric">
                <span>Desvío</span>
                <b className={enRuta ? 'is-ok' : 'is-bad'}>
                  {desvio === null ? '—' : distancia(desvio)}
                </b>
                <small>{enRuta ? 'sobre la ruta' : 'fuera de ruta'}</small>
              </div>
              <div className="plan-metric">
                <span>Restante</span>
                <b>{distancia(pred?.distanciaRestanteM)}</b>
                <small>hasta el final</small>
              </div>
              <div className="plan-metric">
                <span>Velocidad</span>
                <b>
                  {pred?.proyeccion
                    ? `${pred.proyeccion.velocidadUsadaKmh.toFixed(0)} km/h`
                    : '—'}
                </b>
                <small>usada en la proyección</small>
              </div>
            </div>

            {pred?.fueraDeOrden && (
              <div className="plan-alert">
                El vehículo está cerca de un recinto posterior. El orden
                planificado es {siguiente?.orden ?? '—'}.
              </div>
            )}

            {pred?.regresion && (
              <div
                className={`plan-reg ${
                  pred.regresion.disponible && pred.regresion.confiable
                    ? ''
                    : 'is-low'
                }`}
                title={
                  pred.regresion.punto
                    ? `Posición estimada: ${pred.regresion.punto.lat.toFixed(
                        5,
                      )}, ${pred.regresion.punto.lon.toFixed(5)}`
                    : undefined
                }
              >
                <div className="plan-reg__head">
                  <span className="plan-reg__badge" aria-hidden="true">
                    β
                  </span>
                  <div className="plan-reg__text">
                    <div className="plan-reg__kicker">
                      Regresión lineal ·{' '}
                      {Math.round(
                        (pred.regresion.horizonteSegundos ?? 300) / 60,
                      )}{' '}
                      min
                    </div>
                    <div className="plan-reg__title">
                      {pred.regresion.disponible
                        ? pred.regresion.finDeRuta
                          ? 'Llegará al final de la ruta'
                          : `Avanzará ${distancia(pred.regresion.avanceM)}`
                        : 'Sin datos suficientes'}
                    </div>
                  </div>
                  {pred.regresion.disponible &&
                    pred.regresion.r2 != null && (
                      <span
                        className="plan-reg__r2"
                        title="Coeficiente de determinación del ajuste"
                      >
                        R² {pred.regresion.r2.toFixed(2)}
                      </span>
                    )}
                </div>

                {pred.regresion.disponible ? (
                  <>
                    <div className="plan-reg__dest">
                      {pred.regresion.siguienteParada ? (
                        <>
                          A{' '}
                          <b>
                            {distancia(
                              pred.regresion.siguienteParada.distanciaM,
                            )}
                          </b>{' '}
                          de {pred.regresion.siguienteParada.nombre}
                          {pred.regresion.siguienteParada.etaMin != null
                            ? ` · ETA ${minutos(
                                pred.regresion.siguienteParada.etaMin,
                              )}`
                            : ''}
                        </>
                      ) : (
                        <>Sin recintos pendientes por delante.</>
                      )}
                    </div>
                    <div className="plan-reg__meta">
                      <span>
                        β1{' '}
                        {pred.regresion.velocidadKmh != null
                          ? `${pred.regresion.velocidadKmh.toFixed(0)} km/h`
                          : '—'}
                      </span>
                      <span>{pred.regresion.muestras ?? '—'} muestras</span>
                      {pred.regresion.punto && (
                        <span className="mono">
                          {pred.regresion.punto.lat.toFixed(5)},{' '}
                          {pred.regresion.punto.lon.toFixed(5)}
                        </span>
                      )}
                    </div>
                    {pred.regresion.confiable === false &&
                      pred.regresion.motivo && (
                        <div className="plan-reg__warn">
                          {pred.regresion.motivo}
                        </div>
                      )}
                  </>
                ) : (
                  <div className="plan-reg__dest">{pred.regresion.mensaje}</div>
                )}
              </div>
            )}

            <div className="plan-stops" role="list">
              {paradas.map((p) => {
                const esSiguiente = siguiente?.orden === p.orden;
                const hecho = p.estado === 'llegado';
                const pasada = !!p.superada && !hecho;
                return (
                  <div
                    key={`${p.recintoId}-${p.orden}`}
                    role="listitem"
                    className={`plan-stop-row ${esSiguiente ? 'is-next' : ''} ${
                      hecho ? 'is-done' : ''
                    } ${pasada ? 'is-passed' : ''}`}
                  >
                    <span className="plan-stop-row__num">
                      {hecho ? '✓' : p.orden}
                    </span>
                    <div className="plan-stop-row__info">
                      <div className="plan-stop-row__name">{p.nombre}</div>
                      <div className="plan-stop-row__meta">
                        {p.codigo}
                        {pasada
                          ? ' · ya superado'
                          : p.etaMinRestante !== null
                            ? ` · ETA ${minutos(p.etaMinRestante)}`
                            : p.etaMin !== null
                              ? ` · ETA ${minutos(p.etaMin)}`
                              : ''}
                      </div>
                    </div>
                    <span className="plan-stop-row__dist">
                      {pasada ? '—' : distancia(p.distanciaRestanteM)}
                    </span>
                  </div>
                );
              })}
            </div>

            <div className="plan-panel__foot">
              <span className="plan-panel__hint">
                {cargando
                  ? 'Actualizando…'
                  : plan.optimizada
                    ? 'Orden optimizado por cercanía'
                    : 'Orden manual'}
              </span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={onPlanificar}
              >
                Nueva ruta
              </button>
            </div>
          </>
        )}
      </div>
      </div>
    </aside>
  );
}
