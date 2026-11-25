import { useEffect, useMemo, useState } from 'react';
import AppShell from '../components/AppShell';
import { apiFetch } from '../lib/api';
import { useRequireAuth } from '../lib/useRequireAuth';

type Tipo = 'general' | 'subnacional' | 'judicial';

type Eleccion = { anio: number; tipo: Tipo; nombre: string };
type Serie = { anio: number; tipo: Tipo; nombre: string; maletas: number };

type MunPred = {
  municipio: string;
  historico: (number | null)[];
  valor: number;
  li: number;
  ls: number;
  operativo: number;
  r2: number;
  rmse: number;
  intercepto: number;
  pendiente: number;
};

type Escenario = {
  anio: number;
  tipo: Tipo;
  etiqueta: string;
  total: {
    valor: number;
    li: number;
    ls: number;
    operativo: number;
    variacion: number;
  };
  municipios: MunPred[];
};

type Prueba = {
  anio: number;
  mape: number;
  errorTotal: number;
  totalReal: number;
  totalPred: number;
};

type FilaValidacion = {
  id: string;
  nombre: string;
  detalle: string;
  pruebas: Prueba[];
  promedioError: number;
  promedioMape: number;
};

type Payload = {
  meta: {
    ambito: string;
    unidad: string;
    equivalencia: string;
    observaciones: number;
    observacionesModelo: number;
    municipios: number;
    elecciones: number;
    ultimaEleccion: { anio: number; maletas: number };
    fuentes: { anio: number; nombre: string; fuente: string }[];
  };
  modelo: {
    id: string;
    nombre: string;
    detalle: string;
    ecuacion: string;
    variableDependiente: string;
    variableIndependiente: string;
    ventana: number[];
    nPorMunicipio: number;
    r2Global: number;
    r2MedioMunicipio: number;
    rmseGlobal: number;
    mapeValidacion: number;
    errorTotalValidacion: number;
    metodoValidacion: string;
  };
  elecciones: Eleccion[];
  serieDepartamental: Serie[];
  escenarios: Escenario[];
  validacion: { metodo: string; filas: FilaValidacion[] };
};

const nf = new Intl.NumberFormat('es-BO');

function num(n?: number | null): string {
  if (n === null || n === undefined || Number.isNaN(n)) return '—';
  return nf.format(n);
}

function dec(n: number, d = 2): string {
  return n.toFixed(d).replace('.', ',');
}

function pct(n: number): string {
  const s = n.toFixed(1).replace('.', ',');
  return `${n > 0 ? '+' : ''}${s}%`;
}

const TIPO_COLOR: Record<Tipo, string> = {
  general: 'var(--blue-500)',
  subnacional: 'var(--gold-500)',
  judicial: 'var(--cyan-600)',
};

const TIPO_LABEL: Record<Tipo, string> = {
  general: 'General',
  subnacional: 'Subnacional',
  judicial: 'Judicial',
};

export default function Prediccion() {
  const autorizado = useRequireAuth();
  const [data, setData] = useState<Payload | null>(null);
  const [error, setError] = useState('');
  const [cargando, setCargando] = useState(false);
  const [sel, setSel] = useState(0);
  const [q, setQ] = useState('');
  const [orden, setOrden] = useState<'mayor' | 'menor' | 'alfa'>('mayor');

  const cargar = async () => {
    setCargando(true);
    setError('');
    try {
      const r = await apiFetch('/prediccion/maletas');
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const d = (await r.json()) as Payload;
      setData(d);
      setSel(0);
    } catch (e: any) {
      setError(e?.message || 'No se pudo cargar el modelo de predicción');
    } finally {
      setCargando(false);
    }
  };

  useEffect(() => {
    if (autorizado) cargar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autorizado]);

  const escenario = data?.escenarios[sel] || null;

  const filas = useMemo(() => {
    if (!escenario) return [];
    const texto = q.trim().toLowerCase();
    const lista = escenario.municipios.filter((m) =>
      texto ? m.municipio.toLowerCase().includes(texto) : true,
    );
    const copia = [...lista];
    if (orden === 'mayor') copia.sort((a, b) => b.valor - a.valor);
    else if (orden === 'menor') copia.sort((a, b) => a.valor - b.valor);
    else copia.sort((a, b) => a.municipio.localeCompare(b.municipio, 'es'));
    return copia;
  }, [escenario, q, orden]);

  const descargarCsv = () => {
    if (!data || !escenario) return;
    const anios = data.elecciones.map((e) => e.anio);
    const cab = [
      'Municipio',
      ...anios,
      `Prediccion ${escenario.anio}`,
      'IC95 inferior',
      'IC95 superior',
      'Operativo',
      'R2',
      'Pendiente',
    ];
    const lineas = [cab.join(',')];
    escenario.municipios.forEach((m) => {
      lineas.push(
        [
          `"${m.municipio}"`,
          ...m.historico.map((v) => (v === null ? '' : v)),
          m.valor.toFixed(2),
          m.li.toFixed(2),
          m.ls.toFixed(2),
          m.operativo,
          m.r2,
          m.pendiente,
        ].join(','),
      );
    });
    lineas.push(
      [
        '"TOTAL"',
        ...data.serieDepartamental.map((s) => s.maletas),
        escenario.total.valor.toFixed(2),
        escenario.total.li,
        escenario.total.ls,
        escenario.total.operativo,
        '',
        '',
      ].join(','),
    );
    const blob = new Blob(['\uFEFF' + lineas.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `maletas-${escenario.anio}-${escenario.tipo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!autorizado) {
    return (
      <div className="boot">
        <div className="boot__card">
          <span className="spinner spinner--dark" />
          <div>
            <div className="boot__title">Verificando sesión…</div>
            <div className="boot__sub">Cargando el modelo de maletas electorales</div>
          </div>
        </div>
      </div>
    );
  }

  if (!data || !escenario) {
    return (
      <AppShell>
        <div className="page-head">
          <div>
            <div className="eyebrow">Modelo predictivo</div>
            <h1 className="page-title">Maletas electorales necesarias</h1>
            <p className="page-sub">
              Regresión lineal sobre el histórico oficial de mesas de sufragio.
            </p>
          </div>
        </div>
        {error ? (
          <div className="alert alert-danger">{error}</div>
        ) : (
          <div className="card">
            <div className="card-body stack">
              <div className="skeleton" style={{ height: 90 }} />
              <div className="skeleton" style={{ height: 200 }} />
              <div className="skeleton" style={{ height: 260 }} />
            </div>
          </div>
        )}
      </AppShell>
    );
  }

  const { modelo, meta, serieDepartamental } = data;
  const anios = data.elecciones.map((e) => e.anio);
  const ultimo = serieDepartamental[serieDepartamental.length - 1];

  return (
    <AppShell>
      <div className="pred-wrap">
        <section className="pred-hero">
          <div className="pred-hero__head">
            <div>
              <div className="pred-hero__eye">
                {meta.ambito} · {escenario.etiqueta}
              </div>
              <div className="pred-hero__number tabular">
                {num(escenario.total.operativo)}
              </div>
              <div className="pred-hero__label">Maletas necesarias · elección</div>
              <div className="pred-hero__sub">
                Valor del modelo{' '}
                <b className="tabular">{num(escenario.total.valor)}</b> · IC 95%{' '}
                <b className="tabular">
                  {num(escenario.total.li)}–{num(escenario.total.ls)}
                </b>
              </div>
            </div>
            <div className="pred-hero__chips">
              <span className="pred-chip">
                <b className="tabular">{num(escenario.total.operativo)}</b> cifra
                operativa
              </span>
              <span className="pred-chip">
                R² <b>{dec(modelo.r2Global, 4)}</b>
              </span>
              <span className="pred-chip">
                {meta.observacionesModelo} observaciones de modelo
              </span>
              <span className="pred-chip">
                Versus {ultimo.anio}: {pct(escenario.total.variacion)}
              </span>
            </div>
          </div>
          <div className="pred-hero__body">
            <div className="pred-hero__note">
              Cifra operativa: se redondea hacia arriba cada municipio porque no
              existen fracciones de maleta. La cifra del modelo es{' '}
              {num(escenario.total.valor)}.
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Escenarios</h2>
              <div className="card-sub">Procesos electorales previstos</div>
            </div>
            <div className="pred-tools">
              <button type="button" className="btn btn-outline" onClick={cargar} disabled={cargando}>
                {cargando ? <span className="spinner spinner--dark" /> : 'Recalcular'}
              </button>
              <button type="button" className="btn btn-primary" onClick={descargarCsv}>
                Descargar CSV
              </button>
            </div>
          </div>
          <div className="card-body">
            <div className="pred-scenarios">
              {data.escenarios.map((e, i) => (
                <button
                  key={`${e.anio}-${e.tipo}`}
                  type="button"
                  className={`pred-scenario ${i === sel ? 'is-active' : ''}`}
                  onClick={() => setSel(i)}
                >
                  <span className="pred-scenario__dot" style={{ background: TIPO_COLOR[e.tipo] }} />
                  <span className="pred-scenario__txt">
                    <b>{e.etiqueta}</b>
                    <small>
                      IC 95% {num(e.total.li)}–{num(e.total.ls)} ·{' '}
                      {pct(e.total.variacion)} versus {ultimo.anio}
                    </small>
                  </span>
                  <span className="pred-scenario__val tabular">
                    {num(e.total.operativo)}
                  </span>
                </button>
              ))}
              <div className="divider" />
              <div className="mono" style={{ fontSize: 12 }}>
                {modelo.ecuacion}
              </div>
              <div className="pred-note">
                Ventana {modelo.ventana[0]}–{modelo.ventana[modelo.ventana.length - 1]}{' '}
                ({modelo.nPorMunicipio} elecciones por municipio).
              </div>
            </div>
          </div>
        </section>

        <section className="pred-kpis" aria-label="Métricas del modelo">
          <Kpi etiqueta="R² global" valor={dec(modelo.r2Global, 4)} color="var(--navy-600)" />
          <Kpi
            etiqueta="R² medio por municipio"
            valor={dec(modelo.r2MedioMunicipio, 3)}
            color="var(--blue-600)"
          />
          <Kpi
            etiqueta="RMSE global"
            valor={`${dec(modelo.rmseGlobal, 1)} maletas`}
            color="var(--cyan-600)"
          />
          <Kpi etiqueta="MAPE validación" valor={`${dec(modelo.mapeValidacion, 2)}%`} color="var(--gold-500)" />
          <Kpi etiqueta="Error total validación" valor={`${dec(modelo.errorTotalValidacion, 2)}%`} color="var(--ok-600)" />
          <Kpi etiqueta="Observaciones del modelo" valor={`${meta.observacionesModelo}`} color="var(--text-2)" />
          <Kpi etiqueta="Maletas del departamento" valor={`${num(ultimo.maletas)}`} color="var(--navy-500)" />
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Serie histórica y proyección</h2>
              <div className="card-sub">
                Maletas del departamento por elección, con la banda de incertidumbre.
              </div>
            </div>
            <span className="badge badge-gold">1 maleta = 1 mesa</span>
          </div>
          <div className="card-body">
            <div className="pred-chart-wrap">
              <Grafico serie={serieDepartamental} escenarios={data.escenarios} sel={sel} />
            </div>
            <div className="pred-legend">
              {(['general', 'subnacional', 'judicial'] as Tipo[]).map((t) => (
                <span key={t} className="pred-legend__item">
                  <span className="pred-legend__dot" style={{ background: TIPO_COLOR[t] }} />
                  {TIPO_LABEL[t]}
                </span>
              ))}
              <span className="pred-legend__item">
                <span className="pred-legend__line" />
                Histórico
              </span>
              <span className="pred-legend__item">
                <span className="pred-legend__line is-proj" />
                Proyección
              </span>
            </div>
          </div>
        </section>

        <section className="card">
          <div className="card-head">
            <div>
              <h2 className="card-title">Predicción por municipio</h2>
              <div className="card-sub">
                {escenario.etiqueta} · {filas.length} de {escenario.municipios.length}{' '}
                municipios
              </div>
            </div>
            <div className="pred-tools">
              <input
                className="input"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Buscar municipio…"
                aria-label="Buscar municipio"
              />
              <select
                className="select"
                value={orden}
                onChange={(e) => setOrden(e.target.value as any)}
                aria-label="Ordenar municipios"
              >
                <option value="mayor">Maior predicción</option>
                <option value="menor">Menor predicción</option>
                <option value="alfa">Alfabético</option>
              </select>
            </div>
          </div>

          <div className="table-wrap only-desktop">
            <table className="data-table pred-table">
              <thead>
                <tr>
                  <th>Municipio</th>
                  {anios.map((a) => (
                    <th key={a} className="num">
                      {a}
                    </th>
                  ))}
                  <th className="num pred-col">{escenario.anio}</th>
                  <th className="num">IC 95%</th>
                  <th className="num">R²</th>
                  <th>Tendencia</th>
                </tr>
              </thead>
              <tbody>
                {filas.map((m) => (
                  <tr key={m.municipio}>
                    <td className="pred-muni">{m.municipio}</td>
                    {m.historico.map((v, i) => (
                      <td key={i} className="num">
                        {num(v)}
                      </td>
                    ))}
                    <td className="num pred-col">
                      <b>{num(m.valor)}</b>
                      <div className="pred-op">op. {num(m.operativo)}</div>
                    </td>
                    <td className="num pred-ic">
                      {num(m.li)}–{num(m.ls)}
                    </td>
                    <td className="num">{dec(m.r2, 2)}</td>
                    <td>
                      <Spark valores={m.historico} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td className="pred-muni">Total departamento</td>
                  {serieDepartamental.map((s) => (
                    <td key={s.anio} className="num">
                      {num(s.maletas)}
                    </td>
                  ))}
                  <td className="num pred-col">
                    <b>{num(escenario.total.valor)}</b>
                    <div className="pred-op">op. {num(escenario.total.operativo)}</div>
                  </td>
                  <td className="num pred-ic">
                    {num(escenario.total.li)}–{num(escenario.total.ls)}
                  </td>
                  <td />
                  <td />
                </tr>
              </tfoot>
            </table>
          </div>

          <div className="pred-cards only-mobile">
            {filas.map((m) => {
              const base = m.historico[m.historico.length - 1] ?? 0;
              const delta = ((m.valor - base) / Math.max(base, 1)) * 100;
              return (
                <div key={m.municipio} className="pred-card">
                  <div className="row between" style={{ alignItems: 'flex-start' }}>
                    <div className="pred-card__name">{m.municipio}</div>
                    <span className={`pred-delta ${delta < 0 ? 'is-down' : 'is-up'}`}>
                      {pct(delta)}
                    </span>
                  </div>
                  <div className="row between" style={{ alignItems: 'flex-end' }}>
                    <div>
                      <div className="pred-card__val tabular">{num(m.operativo)}</div>
                      <div className="pred-card__sub">
                        modelo {num(m.valor)} · IC {num(m.li)}–{num(m.ls)}
                      </div>
                    </div>
                    <Spark valores={m.historico} ancho={86} alto={24} />
                  </div>
                </div>
              );
            })}
            <div className="pred-card pred-card--total">
              <div className="pred-card__name">Total departamento</div>
              <div className="pred-card__val tabular">
                {num(escenario.total.operativo)}
              </div>
              <div className="pred-card__sub">
                modelo {num(escenario.total.valor)} · IC {num(escenario.total.li)}–
                {num(escenario.total.ls)}
              </div>
            </div>
          </div>
        </section>

        <section className="pred-grid2">
          <div className="card">
            <div className="card-head">
              <div>
                <h2 className="card-title">Cómo se eligió el modelo</h2>
                <div className="card-sub">{modelo.metodoValidacion}</div>
              </div>
              <span className="badge badge-ok">Validado</span>
            </div>
            <div className="table-wrap">
              <table className="data-table pred-val">
                <thead>
                  <tr>
                    <th>Especificación</th>
                    <th className="num">2024</th>
                    <th className="num">2025</th>
                    <th className="num">2026</th>
                    <th className="num">MAPE prom.</th>
                    <th className="num">Error total</th>
                  </tr>
                </thead>
                <tbody>
                  {data.validacion.filas.map((f) => {
                    const activo = f.id === modelo.id;
                    return (
                      <tr key={f.id} className={activo ? 'is-active' : ''}>
                        <td>
                          <div className="pred-val__name">
                            {f.nombre}
                            {activo && <span className="badge badge-ok">Elegido</span>}
                          </div>
                          <div className="muted" style={{ fontSize: 11 }}>
                            {f.detalle}
                          </div>
                        </td>
                        {f.pruebas.map((p) => (
                          <td key={p.anio} className="num muted">
                            {dec(p.errorTotal, 2)}%
                          </td>
                        ))}
                        <td className="num">
                          <b>{dec(f.promedioMape, 2)}%</b>
                        </td>
                        <td className="num muted">{dec(f.promedioError, 2)}%</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="card-body">
              <div className="pred-note">
                Cada fila se entrena sin la elección evaluada y predice sus 48
                municipios. El MAPE promedio desempata; un R² alto con error de
                proyección alto no sirve para planificar maletas.
              </div>
            </div>
          </div>

          <div className="stack">
            <div className="card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Ficha metodológica</h2>
                </div>
              </div>
              <div className="card-body">
                <dl className="pred-dl">
                  <dt>Variable dependiente</dt>
                  <dd>{modelo.variableDependiente}</dd>
                  <dt>Variable independiente</dt>
                  <dd>{modelo.variableIndependiente}</dd>
                  <dt>Modelo</dt>
                  <dd className="mono">{modelo.ecuacion}</dd>
                  <dt>Ventana</dt>
                  <dd>
                    {modelo.ventana.join(', ')} · {modelo.nPorMunicipio} elecciones por
                    municipio
                  </dd>
                  <dt>Muestra</dt>
                  <dd>
                    {meta.municipios} municipios × {modelo.nPorMunicipio} elecciones de la
                    ventana = {meta.observacionesModelo} observaciones
                    <div className="pred-note">
                      Panel histórico completo: {meta.observaciones} registros con dato
                      en {meta.elecciones} elecciones. Dos posiciones de 2014 quedan
                      fuera por comparabilidad territorial (Raqaypampa aún no era
                      municipio y Mizque incluía ese territorio).
                    </div>
                  </dd>
                  <dt>Unidad</dt>
                  <dd>{meta.equivalencia}</dd>
                </dl>
                <div className="pred-note" style={{ marginTop: 10 }}>
                  El R² global ({dec(modelo.r2Global, 5)}) incluye las diferencias de
                  nivel entre municipios; el R² medio por municipio (
                  {dec(modelo.r2MedioMunicipio, 2)}) mide el ajuste de la tendencia
                  temporal dentro de cada uno.
                </div>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <div>
                  <h2 className="card-title">Fuentes oficiales</h2>
                </div>
                <span className="badge badge-blue">OEP</span>
              </div>
              <div className="card-body stack-sm">
                {meta.fuentes.map((f) => (
                  <div key={f.anio} className="pred-fuente">
                    <b>{f.anio}</b>
                    <span>{f.fuente}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="alert alert-warn">
              <div>
                <strong>Alcance.</strong> La proyección es a 4–5 años y el error de
                validación se mide a un año ({dec(modelo.mapeValidacion, 2)}% MAPE). El
                intervalo al 95% refleja la incertidumbre del ajuste, no cambios
                normativos ni rediseños del padrón.
              </div>
            </div>
          </div>
        </section>

        {error && (
          <div className="toast-wrap" aria-live="polite">
            <div className="toast toast-danger">
              <span className="badge-dot" />
              <span>{error}</span>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}

function Kpi({ etiqueta, valor, color }: { etiqueta: string; valor: string; color: string }) {
  return (
    <div className="pred-kpi" style={{ '--kpi-color': color } as any}>
      <div className="pred-kpi__label">{etiqueta}</div>
      <div className="pred-kpi__value tabular">{valor}</div>
    </div>
  );
}

/** Minigráfico de la serie histórica de un municipio. */
function Spark({
  valores,
  ancho = 76,
  alto = 24,
}: {
  valores: (number | null)[];
  ancho?: number;
  alto?: number;
}) {
  const conDato = valores
    .map((v, i) => ({ v, i }))
    .filter((p): p is { v: number; i: number } => p.v !== null);
  if (conDato.length === 0) return null;
  const min = Math.min(...conDato.map((p) => p.v));
  const max = Math.max(...conDato.map((p) => p.v));
  const rango = max - min || 1;
  const pad = 2;
  const puntos = conDato.map((p) => {
    const x = pad + (p.i / Math.max(valores.length - 1, 1)) * (ancho - pad * 2);
    const y = alto - pad - ((p.v - min) / rango) * (alto - pad * 2);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  const ultimo = conDato[conDato.length - 1].v;
  const primero = conDato[0].v;
  const color = ultimo >= primero ? 'var(--ok-600)' : 'var(--danger-600)';
  return (
    <svg
      width={ancho}
      height={alto}
      viewBox={`0 0 ${ancho} ${alto}`}
      aria-hidden="true"
      className="pred-spark"
    >
      <polyline
        points={puntos.join(' ')}
        fill="none"
        stroke={color}
        strokeWidth="1.6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle
        cx={puntos[puntos.length - 1].split(',')[0]}
        cy={puntos[puntos.length - 1].split(',')[1]}
        r="1.9"
        fill={color}
      />
    </svg>
  );
}

/** Gráfico principal: serie histórica + escenarios con banda de confianza. */
function Grafico({
  serie,
  escenarios,
  sel,
}: {
  serie: Serie[];
  escenarios: Escenario[];
  sel: number;
}) {
  const W = 760;
  const H = 300;
  const ML = 52;
  const MR = 22;
  const MT = 22;
  const MB = 38;

  const xMin = serie[0].anio - 0.4;
  const xMax = Math.max(...escenarios.map((e) => e.anio)) + 0.6;
  const yMin = 5000;
  const yMax = 6800;

  const px = (a: number) => ML + ((a - xMin) / (xMax - xMin)) * (W - ML - MR);
  const py = (v: number) =>
    MT + (1 - (v - yMin) / (yMax - yMin)) * (H - MT - MB);

  const hist = serie
    .map((s, i) => `${i === 0 ? 'M' : 'L'} ${px(s.anio).toFixed(1)} ${py(s.maletas).toFixed(1)}`)
    .join(' ');

  const ordenados = [...escenarios].sort((a, b) => a.anio - b.anio);
  const base = serie[serie.length - 1];
  const proy = [
    `${px(base.anio).toFixed(1)},${py(base.maletas).toFixed(1)}`,
    ...ordenados.map((e) => `${px(e.anio).toFixed(1)},${py(e.total.valor).toFixed(1)}`),
  ].join(' ');

  const banda = [
    `${px(base.anio).toFixed(1)},${py(base.maletas).toFixed(1)}`,
    ...ordenados.map((e) => `${px(e.anio).toFixed(1)},${py(e.total.li).toFixed(1)}`),
    ...[...ordenados]
      .reverse()
      .map((e) => `${px(e.anio).toFixed(1)},${py(e.total.ls).toFixed(1)}`),
  ].join(' ');

  const ticksY = [5000, 5500, 6000, 6500];
  const ultimoAnio = base.anio;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="pred-chart"
      role="img"
      aria-label="Serie histórica de maletas electorales y proyección"
    >
      {ticksY.map((v) => (
        <g key={v}>
          <line
            x1={ML}
            x2={W - MR}
            y1={py(v)}
            y2={py(v)}
            stroke="var(--border)"
            strokeDasharray="3 5"
          />
          <text x={ML - 10} y={py(v) + 4} textAnchor="end" className="pred-axis">
            {nf.format(v)}
          </text>
        </g>
      ))}

      <line
        x1={px(ultimoAnio)}
        x2={px(ultimoAnio)}
        y1={MT}
        y2={H - MB}
        stroke="var(--border-strong)"
        strokeDasharray="4 4"
      />
      <text x={px(ultimoAnio) - 6} y={MT + 10} textAnchor="end" className="pred-axis">
        histórico
      </text>
      <text x={px(ultimoAnio) + 6} y={MT + 10} className="pred-axis">
        proyección
      </text>

      <polygon points={banda} fill="rgba(201, 162, 39, 0.16)" />

      <path d={hist} className="pred-line-hist" />
      <polyline points={proy} className="pred-line-pred" />

      {serie.map((s) => (
        <g key={s.anio}>
          <circle
            cx={px(s.anio)}
            cy={py(s.maletas)}
            r="4.2"
            fill="var(--surface)"
            stroke={TIPO_COLOR[s.tipo]}
            strokeWidth="2.4"
          />
          <text x={px(s.anio)} y={H - MB + 18} textAnchor="middle" className="pred-axis">
            {s.anio}
          </text>
        </g>
      ))}

      {ordenados.map((e, i) => (
        <g key={e.anio}>
          <circle
            cx={px(e.anio)}
            cy={py(e.total.valor)}
            r={i === sel ? 6.2 : 4.6}
            fill={i === sel ? 'var(--gold-500)' : 'var(--surface)'}
            stroke="var(--gold-500)"
            strokeWidth="2.2"
          />
          <text
            x={px(e.anio)}
            y={py(e.total.valor) - 12}
            textAnchor="middle"
            className="pred-axis"
            style={{ fontSize: 10.5 }}
          >
            {nf.format(e.total.operativo)}
          </text>
          <text
            x={px(e.anio)}
            y={H - MB + 18}
            textAnchor="middle"
            className="pred-axis"
          >
            {e.anio}
          </text>
        </g>
      ))}
    </svg>
  );
}
