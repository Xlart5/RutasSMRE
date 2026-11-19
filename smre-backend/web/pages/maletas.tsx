import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import { apiFetch } from '../lib/api';
import { claims } from '../lib/auth';
import { useRequireAuth } from '../lib/useRequireAuth';

type Maleta = {
  id: string;
  codigo_qr: string;
  estado: string;
  descripcion?: string | null;
  ruta_id?: string | null;
  chofer_id?: string | null;
  creada_por?: string | null;
  creada_en: string;
  actualizada_en: string;
  tiene_acta_entrega: boolean;
  tiene_acta_recojo: boolean;
  recinto_codigo?: string | null;
  recinto_nombre?: string | null;
  recinto_direccion?: string | null;
  recinto_latitud?: number | null;
  recinto_longitud?: number | null;
  total_eventos?: number;
  ultimo_evento?: string | null;
  qrPayload?: string;
  siguienteEvento?: string | null;
  eventos?: Evento[];
};

type Evento = {
  id: string;
  tipo: string;
  estado_anterior: string;
  estado_nuevo: string;
  latitud?: number | null;
  longitud?: number | null;
  actor?: string | null;
  tiene_foto: boolean;
  observaciones?: string | null;
  metadata?: any;
  creado_en: string;
};

type Stats = {
  total: number;
  armadas: number;
  entregadas: number;
  recogidas: number;
  verificadas: number;
  con_acta_entrega: number;
  con_acta_recojo: number;
  eventos_hoy: number;
};

const ESTADOS = ['armada', 'entregada', 'recogida', 'verificada'] as const;

const BADGE_ESTADO: Record<string, string> = {
  armada: 'badge badge-blue',
  entregada: 'badge badge-info',
  recogida: 'badge badge-warn',
  verificada: 'badge badge-ok',
};

const TIPO_LABEL: Record<string, string> = {
  entrega: 'Entrega en el recinto',
  recojo: 'Recojo de la maleta',
  verificacion: 'Verificación en el CDL',
  observacion: 'Observación',
};

const COLOR_TL: Record<string, string> = {
  entrega: 'var(--blue-500)',
  recojo: 'var(--warn-500)',
  verificacion: 'var(--ok-500)',
  observacion: 'var(--text-3)',
};

function fmt(iso?: string | null): string {
  if (!iso) return '—';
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

function Chip({ estado }: { estado: string }) {
  return (
    <span className={BADGE_ESTADO[estado] || 'badge'}>
      <span className="badge-dot" />
      {estado}
    </span>
  );
}

export default function Maletas() {
  const autorizado = useRequireAuth();
  const router = useRouter();
  const [maletas, setMaletas] = useState<Maleta[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [estado, setEstado] = useState('');
  const [q, setQ] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const [seleccion, setSeleccion] = useState<Maleta | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const qrUrlRef = useRef('');
  const deepRef = useRef(false);

  const [mostrarCrear, setMostrarCrear] = useState(false);
  const [creando, setCreando] = useState(false);
  const [fCrear, setFCrear] = useState({
    codigoQr: '',
    recintoCodigo: '',
    recintoNombre: '',
    recintoDireccion: '',
    recintoLat: '',
    recintoLng: '',
    rutaId: '',
    choferId: '',
    descripcion: '',
  });

  const [tipoEvento, setTipoEvento] = useState('entrega');
  const [obsEvento, setObsEvento] = useState('');
  const [latEvento, setLatEvento] = useState('');
  const [lngEvento, setLngEvento] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [registrando, setRegistrando] = useState(false);

  const [payloadQr, setPayloadQr] = useState('');
  const [resultadoQr, setResultadoQr] = useState<any>(null);
  const [validando, setValidando] = useState(false);

  const esAdmin = (claims()?.realm_access?.roles || []).includes('admin');

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      const p = new URLSearchParams();
      if (estado) p.set('estado', estado);
      if (q.trim()) p.set('q', q.trim());
      const [rl, rs] = await Promise.all([
        apiFetch(`/maletas?${p.toString()}`),
        apiFetch('/maletas/estadisticas'),
      ]);
      if (!rl.ok) throw new Error(`HTTP ${rl.status}`);
      const lista = await rl.json();
      setMaletas(Array.isArray(lista) ? lista : []);
      if (rs.ok) setStats(await rs.json());
    } catch (e: any) {
      setError(e?.message || 'No se pudieron cargar las maletas');
    } finally {
      setCargando(false);
    }
  }, [estado, q]);

  useEffect(() => {
    if (autorizado) cargar();
  }, [autorizado, cargar]);

  useEffect(() => {
    return () => {
      if (qrUrlRef.current) URL.revokeObjectURL(qrUrlRef.current);
    };
  }, []);

  // Auto-oculta los avisos
  useEffect(() => {
    if (!aviso) return;
    const t = window.setTimeout(() => setAviso(''), 5200);
    return () => window.clearTimeout(t);
  }, [aviso]);
  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => setError(''), 7200);
    return () => window.clearTimeout(t);
  }, [error]);

  const abrirDetalle = async (m: Maleta) => {
    setSeleccion(m);
    setAviso('');
    setResultadoQr(null);
    setTipoEvento(m.siguienteEvento || 'observacion');
    setObsEvento('');
    setFoto(null);
    if (qrUrlRef.current) {
      URL.revokeObjectURL(qrUrlRef.current);
      qrUrlRef.current = '';
      setQrUrl('');
    }
    try {
      const r = await apiFetch(`/maletas/${m.codigo_qr}/qr`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      qrUrlRef.current = url;
      setQrUrl(url);
    } catch (e: any) {
      setError(e?.message || 'No se pudo cargar el QR');
    }
    try {
      const r = await apiFetch(`/maletas/${m.codigo_qr}`);
      if (r.ok) {
        const d = await r.json();
        setSeleccion(d);
        setTipoEvento(d.siguienteEvento || 'observacion');
      }
    } catch {
      /* se conserva el registro de la lista */
    }
  };

  // Enlace directo: /maletas?codigo=SMRE-MAL-...
  useEffect(() => {
    if (!autorizado || deepRef.current) return;
    const raw = router.query.codigo;
    const codigo = Array.isArray(raw) ? raw[0] : raw;
    if (!codigo) return;
    deepRef.current = true;
    let cancelado = false;
    (async () => {
      try {
        const r = await apiFetch(`/maletas/${codigo}`);
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const d = await r.json();
        if (!cancelado) await abrirDetalle(d);
      } catch (e: any) {
        if (!cancelado) setError(e?.message || 'No se encontró la maleta solicitada');
      }
    })();
    return () => {
      cancelado = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autorizado, router.query.codigo]);

  const crear = async () => {
    setCreando(true);
    setError('');
    try {
      const body: any = {};
      if (fCrear.codigoQr.trim()) body.codigoQr = fCrear.codigoQr.trim();
      if (fCrear.recintoCodigo.trim() || fCrear.recintoNombre.trim()) {
        body.recinto = {
          codigo: fCrear.recintoCodigo.trim(),
          nombre: fCrear.recintoNombre.trim(),
          direccion: fCrear.recintoDireccion.trim() || undefined,
          latitud: fCrear.recintoLat ? Number(fCrear.recintoLat) : undefined,
          longitud: fCrear.recintoLng ? Number(fCrear.recintoLng) : undefined,
        };
      }
      if (fCrear.rutaId.trim()) body.rutaId = fCrear.rutaId.trim();
      if (fCrear.choferId.trim()) body.choferId = fCrear.choferId.trim();
      if (fCrear.descripcion.trim()) body.descripcion = fCrear.descripcion.trim();

      const r = await apiFetch('/maletas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error(data?.message || `HTTP ${r.status}`);
      setMostrarCrear(false);
      setFCrear({
        codigoQr: '',
        recintoCodigo: '',
        recintoNombre: '',
        recintoDireccion: '',
        recintoLat: '',
        recintoLng: '',
        rutaId: '',
        choferId: '',
        descripcion: '',
      });
      setAviso(`Maleta ${data.codigo_qr} creada en estado ${data.estado}.`);
      await cargar();
      await abrirDetalle(data);
    } catch (e: any) {
      setError(e?.message || 'No se pudo crear la maleta');
    } finally {
      setCreando(false);
    }
  };

  const usarUbicacion = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('El navegador no expone geolocalización');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLatEvento(pos.coords.latitude.toFixed(7));
        setLngEvento(pos.coords.longitude.toFixed(7));
        setAviso('Ubicación del dispositivo capturada.');
      },
      () => setError('No se pudo obtener la ubicación del dispositivo'),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const registrar = async () => {
    if (!seleccion) return;
    setRegistrando(true);
    setError('');
    setAviso('');
    try {
      const fd = new FormData();
      fd.append('tipo', tipoEvento);
      if (latEvento) fd.append('latitud', latEvento);
      if (lngEvento) fd.append('longitud', lngEvento);
      if (seleccion.recinto_codigo) fd.append('recintoCodigo', seleccion.recinto_codigo);
      if (obsEvento.trim()) fd.append('observaciones', obsEvento.trim());
      if (foto) fd.append('foto', foto);

      const r = await apiFetch(`/maletas/${seleccion.codigo_qr}/evento`, {
        method: 'POST',
        body: fd,
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error(data?.message || `HTTP ${r.status}`);
      setSeleccion(data);
      setTipoEvento(data.siguienteEvento || 'observacion');
      setObsEvento('');
      setFoto(null);
      setAviso(data.advertencia || `Evento registrado. Estado actual: ${data.estado}.`);
      await cargar();
    } catch (e: any) {
      setError(e?.message || 'No se pudo registrar el evento');
    } finally {
      setRegistrando(false);
    }
  };

  const validarQr = async () => {
    setValidando(true);
    setResultadoQr(null);
    setError('');
    try {
      const r = await apiFetch('/maletas/validar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          payload: payloadQr.trim(),
          latitud: latEvento ? Number(latEvento) : undefined,
          longitud: lngEvento ? Number(lngEvento) : undefined,
        }),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error(data?.message || `HTTP ${r.status}`);
      setResultadoQr(data);
    } catch (e: any) {
      setError(e?.message || 'QR no válido');
    } finally {
      setValidando(false);
    }
  };

  const verActa = async (tipo: 'entrega' | 'recojo') => {
    if (!seleccion) return;
    try {
      const r = await apiFetch(`/maletas/${seleccion.codigo_qr}/acta?tipo=${tipo}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank', 'noopener,noreferrer');
      window.setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e: any) {
      setError(e?.message || 'No se pudo abrir el acta');
    }
  };

  if (!autorizado) {
    return (
      <div className="boot">
        <div className="boot__card">
          <span className="spinner spinner--dark" />
          <div>
            <div className="boot__title">Verificando sesión…</div>
            <div className="boot__sub">Cargando trazabilidad de maletas</div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <div className="eyebrow">Trazabilidad electoral</div>
          <h1 className="page-title">Maletas electorales</h1>
          <p className="page-sub">
            Control por QR firmado: armado, entrega en recinto, recojo y verificación
            en el CDL, con actas y bitácora inmutable.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-outline" onClick={cargar} disabled={cargando}>
            {cargando ? <span className="spinner spinner--dark" /> : 'Actualizar'}
          </button>
          {esAdmin && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setMostrarCrear((v) => !v)}
              aria-expanded={mostrarCrear}
            >
              {mostrarCrear ? 'Cerrar alta' : '+ Nueva maleta'}
            </button>
          )}
        </div>
      </div>

      <section className="kpi-grid" aria-label="Indicadores de maletas">
        <Kpi etiqueta="Total" valor={stats?.total} color="var(--navy-600)" />
        <Kpi etiqueta="Armadas" valor={stats?.armadas} color="var(--blue-600)" />
        <Kpi etiqueta="Entregadas" valor={stats?.entregadas} color="var(--cyan-600)" />
        <Kpi etiqueta="Recogidas" valor={stats?.recogidas} color="var(--warn-600)" />
        <Kpi etiqueta="Verificadas" valor={stats?.verificadas} color="var(--ok-600)" />
        <Kpi etiqueta="Acta entrega" valor={stats?.con_acta_entrega} color="var(--gold-600)" />
        <Kpi etiqueta="Acta recojo" valor={stats?.con_acta_recojo} color="var(--gold-600)" />
        <Kpi etiqueta="Eventos hoy" valor={stats?.eventos_hoy} color="var(--text-2)" />
      </section>

      <div className="toolbar">
        <input
          className="input"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') cargar();
          }}
          placeholder="Buscar por código, recinto o descripción…"
          aria-label="Buscar maleta"
        />
        <select
          className="select"
          value={estado}
          onChange={(e) => setEstado(e.target.value)}
          aria-label="Filtrar por estado"
        >
          <option value="">Todos los estados</option>
          {ESTADOS.map((e) => (
            <option key={e} value={e}>
              {e}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-primary" onClick={cargar} disabled={cargando}>
          {cargando ? 'Buscando…' : 'Buscar'}
        </button>
      </div>

      {mostrarCrear && esAdmin && (
        <section className="card fade-up">
          <div className="card-head">
            <div>
              <h2 className="card-title">Nueva maleta electoral</h2>
              <div className="card-sub">
                El QR se firma con HMAC-SHA256 y queda listo para imprimir.
              </div>
            </div>
            <span className="badge badge-gold">Solo administrador</span>
          </div>
          <div className="card-body">
            <div className="form-grid">
              <Campo
                etiqueta="Código QR (opcional)"
                value={fCrear.codigoQr}
                onChange={(v) => setFCrear({ ...fCrear, codigoQr: v })}
                placeholder="SMRE-MAL-2026-XXXX"
              />
              <Campo
                etiqueta="Recinto · código"
                value={fCrear.recintoCodigo}
                onChange={(v) => setFCrear({ ...fCrear, recintoCodigo: v })}
                placeholder="REC-001"
              />
              <Campo
                etiqueta="Recinto · nombre"
                value={fCrear.recintoNombre}
                onChange={(v) => setFCrear({ ...fCrear, recintoNombre: v })}
                placeholder="Colegio Nacional Sucre"
              />
              <Campo
                etiqueta="Recinto · dirección"
                value={fCrear.recintoDireccion}
                onChange={(v) => setFCrear({ ...fCrear, recintoDireccion: v })}
                placeholder="Calle Sucre esq. Bolívar"
              />
              <Campo
                etiqueta="Latitud"
                value={fCrear.recintoLat}
                onChange={(v) => setFCrear({ ...fCrear, recintoLat: v })}
                placeholder="-17.3935"
              />
              <Campo
                etiqueta="Longitud"
                value={fCrear.recintoLng}
                onChange={(v) => setFCrear({ ...fCrear, recintoLng: v })}
                placeholder="-66.1568"
              />
              <Campo
                etiqueta="rutaId (UUID, opcional)"
                value={fCrear.rutaId}
                onChange={(v) => setFCrear({ ...fCrear, rutaId: v })}
                placeholder="4050ab63-…"
              />
              <Campo
                etiqueta="choferId (UUID, opcional)"
                value={fCrear.choferId}
                onChange={(v) => setFCrear({ ...fCrear, choferId: v })}
                placeholder="7038553a-…"
              />
              <Campo
                etiqueta="Descripción"
                value={fCrear.descripcion}
                onChange={(v) => setFCrear({ ...fCrear, descripcion: v })}
                placeholder="Maleta 1 · Acta 123"
              />
            </div>
            <div className="row row-wrap" style={{ marginTop: 14 }}>
              <button type="button" className="btn btn-primary" onClick={crear} disabled={creando}>
                {creando ? 'Creando…' : 'Crear y generar QR'}
              </button>
              <span className="muted" style={{ fontSize: 12 }}>
                La maleta nace en estado <b>armada</b>.
              </span>
            </div>
          </div>
        </section>
      )}

      <section className="card">
        <div className="card-head">
          <div>
            <h2 className="card-title">Validar un QR</h2>
            <div className="card-sub">
              Pega el contenido del QR o escanéalo desde la app móvil.
            </div>
          </div>
          <span className="badge badge-ok">HMAC-SHA256</span>
        </div>
        <div className="card-body">
          <div className="row row-wrap">
            <input
              className="input mono"
              value={payloadQr}
              onChange={(e) => setPayloadQr(e.target.value)}
              placeholder="SMRE1|SMRE-MAL-2026-XXXX|firma"
              style={{ flex: '1 1 320px' }}
              aria-label="Contenido del QR"
            />
            <button
              type="button"
              className="btn btn-primary"
              onClick={validarQr}
              disabled={validando || !payloadQr.trim()}
            >
              {validando ? 'Validando…' : 'Validar firma'}
            </button>
          </div>
          {resultadoQr && (
            <div className="alert alert-ok" style={{ marginTop: 12 }}>
              <div>
                <strong>QR válido.</strong> {resultadoQr.mensaje}
                {resultadoQr.distanciaRecintoMetros !== null &&
                  resultadoQr.distanciaRecintoMetros !== undefined && (
                    <>
                      {' '}
                      Distancia al recinto:{' '}
                      <strong>{resultadoQr.distanciaRecintoMetros} m</strong>{' '}
                      {resultadoQr.dentroDelRecinto ? '(dentro)' : '(fuera)'}.
                    </>
                  )}
              </div>
              <button
                type="button"
                className="btn btn-sm btn-outline"
                onClick={() => abrirDetalle(resultadoQr.maleta)}
              >
                Abrir maleta
              </button>
            </div>
          )}
        </div>
      </section>

      <div className={`maletas-grid ${seleccion ? 'has-detail' : ''}`}>
        <section className="card">
          <div className="card-head">
            <h2 className="card-title">Maletas registradas</h2>
            <span className="card-sub">{maletas.length} resultado(s)</span>
          </div>

          {maletas.length === 0 && !cargando && (
            <div className="empty">
              <div className="empty__icon" aria-hidden="true">
                <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                  <path d="M12 3 4 7.2v9.6L12 21l8-4.2V7.2L12 3Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                  <path d="M4.3 7.3 12 11.5l7.7-4.2M12 11.5V21" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                </svg>
              </div>
              <div>No hay maletas que coincidan con el filtro.</div>
            </div>
          )}

          {cargando && maletas.length === 0 && (
            <div className="stack" style={{ padding: 16 }}>
              <div className="skeleton" style={{ height: 34 }} />
              <div className="skeleton" style={{ height: 34 }} />
              <div className="skeleton" style={{ height: 34 }} />
            </div>
          )}

          {maletas.length > 0 && (
            <>
              <div className="table-wrap only-desktop">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Código</th>
                      <th>Estado</th>
                      <th>Recinto</th>
                      <th>Eventos</th>
                      <th>Actualizada</th>
                      <th>Actas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {maletas.map((m) => {
                      const activa = seleccion?.codigo_qr === m.codigo_qr;
                      return (
                        <tr
                          key={m.id}
                          onClick={() => abrirDetalle(m)}
                          className={activa ? 'is-active' : ''}
                          tabIndex={0}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') abrirDetalle(m);
                          }}
                          style={{ cursor: 'pointer' }}
                        >
                          <td>
                            <span className="mono" style={{ fontWeight: 700 }}>
                              {m.codigo_qr}
                            </span>
                            {m.descripcion && (
                              <div className="muted" style={{ fontSize: 11 }}>
                                {m.descripcion}
                              </div>
                            )}
                          </td>
                          <td>
                            <Chip estado={m.estado} />
                          </td>
                          <td>
                            <div style={{ fontWeight: 650 }}>{m.recinto_codigo || '—'}</div>
                            <div className="muted" style={{ fontSize: 11 }}>
                              {m.recinto_nombre || 'Sin recinto'}
                            </div>
                          </td>
                          <td className="tabular">{m.total_eventos ?? 0}</td>
                          <td className="tabular">{fmt(m.actualizada_en)}</td>
                          <td>
                            <span className="badge badge-ok" style={{ marginRight: 4, opacity: m.tiene_acta_entrega ? 1 : 0.35 }}>
                              E
                            </span>
                            <span className="badge badge-warn" style={{ opacity: m.tiene_acta_recojo ? 1 : 0.35 }}>
                              R
                            </span>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="maletas-cards only-mobile">
                {maletas.map((m) => {
                  const activa = seleccion?.codigo_qr === m.codigo_qr;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      className={`maleta-card ${activa ? 'is-active' : ''}`}
                      onClick={() => abrirDetalle(m)}
                    >
                      <div className="row between">
                        <span className="mono break-anywhere" style={{ fontWeight: 700, fontSize: 12 }}>
                          {m.codigo_qr}
                        </span>
                        <Chip estado={m.estado} />
                      </div>
                      <div className="maleta-card__meta">
                        <span>{m.recinto_codigo || 'Sin recinto'}</span>
                        <span>{m.total_eventos ?? 0} eventos</span>
                        <span>{fmt(m.actualizada_en)}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </section>

        {seleccion && (
          <aside className="detail-panel card fade-in">
            <div className="card-head">
              <div style={{ minWidth: 0 }}>
                <div className="mono break-anywhere" style={{ fontWeight: 800, fontSize: 13 }}>
                  {seleccion.codigo_qr}
                </div>
                <div className="row row-wrap" style={{ marginTop: 5 }}>
                  <Chip estado={seleccion.estado} />
                  {seleccion.siguienteEvento && (
                    <span className="muted" style={{ fontSize: 11 }}>
                      Siguiente: {seleccion.siguienteEvento}
                    </span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="header-btn"
                onClick={() => setSeleccion(null)}
                title="Cerrar detalle"
                aria-label="Cerrar detalle"
                style={{ color: 'var(--text-3)', borderColor: 'var(--border)', background: 'var(--surface-2)' }}
              >
                ×
              </button>
            </div>

            <div className="card-body stack">
              <div className="detail-meta">
                <div className="qr-box">
                  {qrUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={qrUrl} alt={`QR ${seleccion.codigo_qr}`} />
                  ) : (
                    <div className="muted" style={{ fontSize: 11, padding: 26 }}>
                      Generando QR…
                    </div>
                  )}
                  {qrUrl && (
                    <a
                      href={qrUrl}
                      download={`QR-${seleccion.codigo_qr}.png`}
                      className="btn btn-sm btn-ghost btn-block"
                      style={{ marginTop: 6 }}
                    >
                      Descargar PNG
                    </a>
                  )}
                </div>
                <div className="meta-list">
                  <div>
                    <b>Recinto:</b> {seleccion.recinto_nombre || 'Sin recinto'}
                  </div>
                  <div>
                    <b>Código:</b> {seleccion.recinto_codigo || '—'}
                  </div>
                  <div>
                    <b>Dirección:</b> {seleccion.recinto_direccion || '—'}
                  </div>
                  <div>
                    <b>Creada:</b> {fmt(seleccion.creada_en)}
                  </div>
                  {seleccion.creada_por && (
                    <div className="break-anywhere">
                      <b>Por:</b> {seleccion.creada_por}
                    </div>
                  )}
                  <div className="row row-wrap" style={{ marginTop: 8 }}>
                    {seleccion.tiene_acta_entrega && (
                      <button type="button" className="btn btn-sm btn-outline" onClick={() => verActa('entrega')}>
                        Acta entrega
                      </button>
                    )}
                    {seleccion.tiene_acta_recojo && (
                      <button type="button" className="btn btn-sm btn-outline" onClick={() => verActa('recojo')}>
                        Acta recojo
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {seleccion.siguienteEvento && (
                <>
                  <div className="divider" />
                  <div>
                    <div className="card-title" style={{ marginBottom: 10 }}>
                      Registrar evento
                    </div>
                    <div className="stack">
                      <label className="field">
                        <span className="label">Tipo de hito</span>
                        <select className="select" value={tipoEvento} onChange={(e) => setTipoEvento(e.target.value)}>
                          <option value="entrega">Entrega en el recinto</option>
                          <option value="recojo">Recojo de la maleta</option>
                          <option value="verificacion">Verificación en el CDL</option>
                          <option value="observacion">Observación</option>
                        </select>
                      </label>
                      <div className="field-row">
                        <label className="field">
                          <span className="label">Latitud</span>
                          <input className="input" value={latEvento} onChange={(e) => setLatEvento(e.target.value)} placeholder="-17.3935" />
                        </label>
                        <label className="field">
                          <span className="label">Longitud</span>
                          <input className="input" value={lngEvento} onChange={(e) => setLngEvento(e.target.value)} placeholder="-66.1568" />
                        </label>
                      </div>
                      <button type="button" className="btn btn-outline btn-sm" onClick={usarUbicacion}>
                        Usar ubicación del dispositivo
                      </button>
                      <label className="field">
                        <span className="label">Observaciones</span>
                        <textarea
                          className="textarea"
                          value={obsEvento}
                          onChange={(e) => setObsEvento(e.target.value)}
                          rows={2}
                        />
                      </label>
                      <label className="field">
                        <span className="label">Acta (JPG, PNG, WEBP o PDF · máx. 12 MB)</span>
                        <input
                          className="file-input"
                          type="file"
                          accept="image/jpeg,image/png,image/webp,application/pdf"
                          onChange={(e) => setFoto(e.target.files?.[0] || null)}
                        />
                      </label>
                      <button type="button" className="btn btn-primary btn-block" onClick={registrar} disabled={registrando}>
                        {registrando ? 'Registrando…' : `Registrar ${tipoEvento}`}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div className="divider" />
              <div>
                <div className="row between" style={{ marginBottom: 9 }}>
                  <div className="card-title">Bitácora de trazabilidad</div>
                  <span className="badge">{seleccion.eventos?.length || 0}</span>
                </div>
                {(!seleccion.eventos || seleccion.eventos.length === 0) && (
                  <div className="empty" style={{ padding: '18px 8px' }}>
                    Todavía no hay eventos registrados.
                  </div>
                )}
                <div className="timeline">
                  {(seleccion.eventos || []).map((ev: Evento) => (
                    <div key={ev.id} className="tl-item" style={{ '--tl-color': COLOR_TL[ev.tipo] || 'var(--blue-500)' } as any}>
                      <div className="tl-item__title">{TIPO_LABEL[ev.tipo] || ev.tipo}</div>
                      <div className="tl-item__meta">
                        {ev.estado_anterior} → {ev.estado_nuevo} · {fmt(ev.creado_en)}
                      </div>
                      <div className="tl-item__meta">
                        {ev.actor || 'sistema'}
                        {ev.latitud !== null && ev.latitud !== undefined
                          ? ` · ${Number(ev.latitud).toFixed(5)}, ${Number(ev.longitud).toFixed(5)}`
                          : ''}
                        {ev.tiene_foto ? ' · acta adjunta' : ''}
                      </div>
                      {ev.observaciones && <div className="tl-item__obs">{ev.observaciones}</div>}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        )}
      </div>

      {(aviso || error) && (
        <div className="toast-wrap" aria-live="polite">
          {aviso && (
            <div className="toast toast-ok">
              <span className="badge-dot" />
              <span>{aviso}</span>
              <button type="button" className="toast__close" onClick={() => setAviso('')} aria-label="Cerrar aviso">
                ×
              </button>
            </div>
          )}
          {error && (
            <div className="toast toast-danger">
              <span className="badge-dot" />
              <span>{error}</span>
              <button type="button" className="toast__close" onClick={() => setError('')} aria-label="Cerrar error">
                ×
              </button>
            </div>
          )}
        </div>
      )}

      <div className="muted" style={{ fontSize: 11.5, textAlign: 'center', paddingBottom: 8 }}>
        Los movimientos quedan asociados a tu usuario de Keycloak y no pueden editarse.{' '}
        <Link href="/historial">Ver historial de rutas</Link>
      </div>
    </AppShell>
  );
}

function Kpi({
  etiqueta,
  valor,
  color,
}: {
  etiqueta: string;
  valor?: number;
  color: string;
}) {
  return (
    <div className="kpi" style={{ '--kpi-color': color } as any}>
      <div className="kpi-label">{etiqueta}</div>
      <div className="kpi-value tabular">{valor ?? '—'}</div>
    </div>
  );
}

function Campo({
  etiqueta,
  value,
  onChange,
  placeholder,
}: {
  etiqueta: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="field">
      <span className="label">{etiqueta}</span>
      <input className="input" value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  );
}
