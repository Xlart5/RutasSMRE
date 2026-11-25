import { useCallback, useEffect, useState } from 'react';
import AppShell from '../components/AppShell';
import { apiFetch } from '../lib/api';
import { claims } from '../lib/auth';
import { useRequireAuth } from '../lib/useRequireAuth';

type Resumen = {
  lineas: Array<{
    linea: number;
    total: number;
    exitosos: number;
    registros: number;
    salidas: number;
    en_camino: number;
    errores: number;
    ultimo: string;
  }>;
  total: { total: number; exitosos: number; errores: number };
};

const CIRCUNSCRIPCIONES = [20, 21, 22, 23, 24, 25, 26, 27, 28];

const fmtHora = (valor?: string | null) =>
  valor
    ? new Date(valor).toLocaleTimeString('es-BO', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : '—';

const fmtFecha = (valor?: string | null) =>
  valor
    ? new Date(valor).toLocaleString('es-BO', {
        day: '2-digit',
        month: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '—';

const ETIQUETA_TIPO: Record<string, string> = {
  registro: 'Registro (armado)',
  salida_cdl: 'Salida del CDL',
  en_camino: 'En camino',
  duplicado: 'Ya registrada',
  consulta: 'Consulta',
  error: 'Error',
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

/**
 * Panel de operadores de CDL: todo lo que escanean las 6 líneas de despacho.
 * El escaneo se hace en las apps de los celulares; aquí solo se monitorea.
 */
export default function CdlPage() {
  const autorizado = useRequireAuth();
  const esAdmin = (claims()?.realm_access?.roles || []).includes('admin');

  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [escaneos, setEscaneos] = useState<any[]>([]);
  const [operadores, setOperadores] = useState<any[]>([]);
  const [cdls, setCdls] = useState<any[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linea, setLinea] = useState('');
  const [circ, setCirc] = useState('');
  const [estado, setEstado] = useState('');
  const [q, setQ] = useState('');
  const [nuevo, setNuevo] = useState({
    nombre: '',
    carnet: '',
    linea: '1',
    circunscripcion: '25',
    cdlId: '',
  });
  const [credencial, setCredencial] = useState<string | null>(null);
  const [regenerando, setRegenerando] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (linea) params.set('linea', linea);
      if (circ) params.set('circunscripcion', circ);
      if (estado) params.set('estado', estado);
      if (q) params.set('q', q);
      params.set('limit', '200');
      const [rRes, rEsc] = await Promise.all([
        apiFetch('/cdl/resumen'),
        apiFetch(`/cdl/escaneos?${params.toString()}`),
      ]);
      if (!rRes.ok || !rEsc.ok) {
        throw new Error('No se pudo cargar la información del CDL');
      }
      setResumen(await rRes.json());
      setEscaneos(await rEsc.json());
    } catch (e: any) {
      setError(e?.message ?? 'Error de conexión');
    } finally {
      setCargando(false);
    }
  }, [linea, circ, estado, q]);

  const cargarAdmin = useCallback(async () => {
    if (!esAdmin) return;
    try {
      const [rOp, rCdls] = await Promise.all([
        apiFetch('/cdl/operadores'),
        apiFetch('/maletas/cdl'),
      ]);
      if (rOp.ok) setOperadores(await rOp.json());
      if (rCdls.ok) {
        const lista = await rCdls.json();
        setCdls(lista);
        setNuevo((n) => (n.cdlId ? n : { ...n, cdlId: String(lista[0]?.id ?? '') }));
      }
    } catch {
      /* el panel principal ya muestra el error */
    }
  }, [esAdmin]);

  useEffect(() => {
    if (autorizado) void cargar();
  }, [autorizado, cargar]);

  useEffect(() => {
    if (autorizado) void cargarAdmin();
  }, [autorizado, cargarAdmin]);

  useEffect(() => {
    if (!autorizado) return;
    const t = window.setInterval(() => void cargar(), 15000);
    return () => window.clearInterval(t);
  }, [autorizado, cargar]);

  const crearOperador = async () => {
    setGuardando(true);
    setError(null);
    setCredencial(null);
    try {
      const r = await apiFetch('/cdl/operadores', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombre: nuevo.nombre,
          carnet: nuevo.carnet,
          linea: Number(nuevo.linea),
          circunscripcion: Number(nuevo.circunscripcion),
          cdlId: Number(nuevo.cdlId),
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.message ?? 'No se pudo crear el operador');
      setCredencial(j.codigoAcceso);
      setNuevo((n) => ({ ...n, nombre: '', carnet: '' }));
      void cargarAdmin();
    } catch (e: any) {
      setError(e?.message ?? 'Error al crear el operador');
    } finally {
      setGuardando(false);
    }
  };

  const regenerarCredencial = async (id: string, nombre: string) => {
    setRegenerando(id);
    setError(null);
    try {
      const r = await apiFetch(`/cdl/operadores/${id}/credencial`, {
        method: 'POST',
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j?.message ?? 'No se pudo generar la credencial');
      setCredencial(j.codigoAcceso);
    } catch (e: any) {
      setError(e?.message ?? 'Error al generar la credencial');
    } finally {
      setRegenerando(null);
    }
  };

  if (!autorizado) return null;

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <div className="eyebrow">CDL · Líneas de despacho</div>
          <h1 className="page-title">Escaneo del CDL</h1>
          <p className="page-sub">
            Registro de maletas (armado) y despacho por línea. El escaneo se hace
            en los celulares de operador; aquí se ve todo lo que registran, con
            la hora, la línea y el resultado de cada lectura.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-outline" onClick={() => void cargar()} disabled={cargando}>
            {cargando ? <span className="spinner spinner--dark" /> : 'Actualizar'}
          </button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}

      <section className="kpi-grid" aria-label="Indicadores del CDL">
        <Kpi etiqueta="Escaneos 24 h" valor={resumen?.total?.total} color="var(--navy-600)" />
        <Kpi etiqueta="Correctos" valor={resumen?.total?.exitosos} color="var(--ok-600)" />
        <Kpi etiqueta="Registros" valor={resumen?.lineas?.reduce((a, l) => a + l.registros, 0)} color="var(--gold-600)" />
        <Kpi etiqueta="Salidas" valor={resumen?.lineas?.reduce((a, l) => a + l.salidas, 0)} color="var(--blue-600)" />
        <Kpi etiqueta="En camino" valor={resumen?.lineas?.reduce((a, l) => a + l.en_camino, 0)} color="var(--cyan-600)" />
        <Kpi etiqueta="Errores" valor={resumen?.total?.errores} color="var(--danger-600)" />
      </section>

      <section className="card fade-up" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2 className="card-title">Líneas de despacho · últimas 24 h</h2>
            <div className="card-sub">
              Una fila por celular de línea. El último escaneo permite ver si la
              línea sigue activa.
            </div>
          </div>
        </div>
        <div className="card-body" style={{ paddingTop: 0 }}>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Línea</th>
                  <th>Escaneos</th>
                  <th>Registros</th>
                  <th>Salidas</th>
                  <th>En camino</th>
                  <th>Errores</th>
                  <th>Último</th>
                </tr>
              </thead>
              <tbody>
                {(resumen?.lineas ?? []).map((l) => (
                  <tr key={l.linea}>
                    <td><strong>Línea {l.linea}</strong></td>
                    <td>{l.total}</td>
                    <td>{l.registros}</td>
                    <td>{l.salidas}</td>
                    <td>{l.en_camino}</td>
                    <td>{l.errores > 0 ? <span className="badge badge-danger">{l.errores}</span> : 0}</td>
                    <td>{fmtHora(l.ultimo)}</td>
                  </tr>
                ))}
                {(resumen?.lineas ?? []).length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty">Todavía no hay escaneos.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <section className="card fade-up" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2 className="card-title">Bitácora de escaneos</h2>
            <div className="card-sub">
              Cada lectura queda registrada, incluso cuando falla por geocerca o
              por duplicado.
            </div>
          </div>
        </div>
        <div className="card-body" style={{ paddingTop: 0 }}>
          <div className="toolbar">
            <input
              className="input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && void cargar()}
              placeholder="Código de maleta u operador…"
              aria-label="Buscar escaneo"
            />
            <select className="select" value={linea} onChange={(e) => setLinea(e.target.value)} aria-label="Línea">
              <option value="">Todas las líneas</option>
              {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((n) => (
                <option key={n} value={n}>Línea {n}</option>
              ))}
            </select>
            <select className="select" value={circ} onChange={(e) => setCirc(e.target.value)} aria-label="Circunscripción">
              <option value="">Todas las circunscripciones</option>
              {CIRCUNSCRIPCIONES.map((c) => (
                <option key={c} value={c}>Circunscripción {c}</option>
              ))}
            </select>
            <select className="select" value={estado} onChange={(e) => setEstado(e.target.value)} aria-label="Tipo de escaneo">
              <option value="">Todos los tipos</option>
              {Object.entries(ETIQUETA_TIPO).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <button className="btn btn-primary" onClick={() => void cargar()} disabled={cargando}>
              Buscar
            </button>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Hora</th>
                  <th>Línea</th>
                  <th>Operador</th>
                  <th>Maleta</th>
                  <th>Tipo</th>
                  <th>Resultado</th>
                  <th>Detalle</th>
                </tr>
              </thead>
              <tbody>
                {escaneos.map((s) => (
                  <tr key={s.id}>
                    <td className="tabular">{fmtFecha(s.creado_en)}</td>
                    <td>L{s.linea}</td>
                    <td>{s.operador_nombre}</td>
                    <td><strong>{s.codigo}</strong></td>
                    <td>{ETIQUETA_TIPO[s.tipo] ?? s.tipo}</td>
                    <td>
                      {s.exitoso ? (
                        <span className="badge badge-ok">Correcto</span>
                      ) : (
                        <span className="badge badge-danger">{s.tipo === 'duplicado' ? 'Duplicado' : 'Error'}</span>
                      )}
                    </td>
                    <td>{s.mensaje}</td>
                  </tr>
                ))}
                {escaneos.length === 0 && (
                  <tr>
                    <td colSpan={7} className="empty">Sin escaneos para estos filtros.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {esAdmin && (
        <section className="card fade-up" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div>
              <h2 className="card-title">Operadores de CDL (admin)</h2>
              <div className="card-sub">
                Cada operador recibe una credencial única. Se escribe una sola
                vez en su celular; ese teléfono queda vinculado a la línea.
              </div>
            </div>
            <span className="badge badge-warn">Solo administrador</span>
          </div>
          <div className="card-body">
            <div className="toolbar">
              <input
                className="input"
                placeholder="Nombre completo"
                value={nuevo.nombre}
                onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })}
              />
              <input
                className="input"
                placeholder="Carnet"
                value={nuevo.carnet}
                onChange={(e) => setNuevo({ ...nuevo, carnet: e.target.value })}
              />
              <select className="select" value={nuevo.linea} onChange={(e) => setNuevo({ ...nuevo, linea: e.target.value })}>
                {Array.from({ length: 12 }, (_, i) => String(i + 1)).map((n) => (
                  <option key={n} value={n}>Línea {n}</option>
                ))}
              </select>
              <select
                className="select"
                value={nuevo.circunscripcion}
                onChange={(e) => setNuevo({ ...nuevo, circunscripcion: e.target.value })}
              >
                {CIRCUNSCRIPCIONES.map((c) => (
                  <option key={c} value={c}>Circ. {c}</option>
                ))}
              </select>
              <select className="select" value={nuevo.cdlId} onChange={(e) => setNuevo({ ...nuevo, cdlId: e.target.value })}>
                <option value="">CDL…</option>
                {cdls.map((c) => (
                  <option key={c.id} value={c.id}>{c.nombre}</option>
                ))}
              </select>
              <button
                className="btn btn-primary"
                onClick={() => void crearOperador()}
                disabled={guardando || !nuevo.nombre || !nuevo.carnet || !nuevo.cdlId}
              >
                {guardando ? 'Creando…' : 'Crear operador'}
              </button>
            </div>

            {credencial && (
              <div className="alert alert-ok">
                Credencial: <strong>{credencial}</strong>. Cópiela ahora: no se
                volverá a mostrar.
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ marginLeft: 10 }}
                  onClick={() => void navigator.clipboard?.writeText(credencial)}
                >
                  Copiar
                </button>
              </div>
            )}

            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Línea</th>
                    <th>Operador</th>
                    <th>Carnet</th>
                    <th>Circ.</th>
                    <th>CDL</th>
                    <th>Último acceso</th>
                    <th>Credencial</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {operadores.map((o) => (
                    <tr key={o.id}>
                      <td>L{o.linea}</td>
                      <td>{o.nombre}</td>
                      <td>{o.carnet}</td>
                      <td>{o.circunscripcion}</td>
                      <td>{o.cdl_codigo ?? o.cdl_nombre}</td>
                      <td>{fmtFecha(o.ultimo_acceso)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => void regenerarCredencial(o.id, o.nombre)}
                          disabled={regenerando === o.id}
                          title="Genera una nueva credencial para este operador"
                        >
                          {regenerando === o.id ? 'Generando…' : 'Nueva credencial'}
                        </button>
                      </td>
                      <td>
                        {o.activo ? <span className="badge badge-ok">Activo</span> : <span className="badge badge-danger">Inactivo</span>}
                      </td>
                    </tr>
                  ))}
                  {operadores.length === 0 && (
                    <tr><td colSpan={8} className="empty">Sin operadores creados.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
    </AppShell>
  );
}
