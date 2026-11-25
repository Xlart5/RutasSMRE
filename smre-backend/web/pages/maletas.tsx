import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useCallback, useEffect, useRef, useState } from 'react';
import AppShell from '../components/AppShell';

const UbicacionPicker = dynamic(() => import('../components/UbicacionPicker'), {
  ssr: false,
});
import { apiFetch } from '../lib/api';
import { claims } from '../lib/auth';
import { useRequireAuth } from '../lib/useRequireAuth';

type Maleta = {
  id: string;
  codigo_qr: string;
  estado: string;
  estado_etiqueta?: string;
  descripcion?: string | null;
  ruta_id?: string | null;
  chofer_id?: string | null;
  creada_por?: string | null;
  creada_en: string;
  actualizada_en: string;
  transporte?: string | null;
  tiene_acta_entrega: boolean;
  tiene_acta_recojo: boolean;
  recinto_id?: number | null;
  recinto_codigo?: string | null;
  recinto_nombre?: string | null;
  recinto_direccion?: string | null;
  recinto_latitud?: number | null;
  recinto_longitud?: number | null;
  cdl_id?: number | null;
  cdl_codigo?: string | null;
  cdl_nombre?: string | null;
  total_eventos?: number;
  ultimo_evento?: string | null;
  qrPayload?: string;
  siguienteEvento?: string | null;
  siguienteEtiqueta?: string | null;
  lugarRequerido?: string | null;
  requiereRecinto?: boolean;
  radioMetros?: number;
  eventos?: Evento[];
};

type Evento = {
  id: string;
  tipo: string;
  estado_anterior?: string | null;
  estado_nuevo?: string | null;
  latitud?: number | null;
  longitud?: number | null;
  actor?: string | null;
  tiene_foto: boolean;
  observaciones?: string | null;
  metadata?: any;
  creado_en: string;
};

type Lugar = {
  id: number;
  codigo: string;
  nombre: string;
  direccion?: string | null;
  latitud: number | null;
  longitud: number | null;
  tipo: string;
  circunscripcion?: number | null;
  municipio?: string | null;
  provincia?: string | null;
  activo?: boolean;
};

type Stats = {
  total: number;
  registradas: number;
  en_custodia: number;
  en_camino: number;
  en_recinto: number;
  en_retorno: number;
  en_cdl: number;
  con_destino: number;
  eventos_hoy: number;
};

const ESTADOS = [
  'registrada',
  'en_custodia',
  'en_camino',
  'en_recinto',
  'en_retorno',
  'en_cdl',
] as const;

const ETIQUETA_ESTADO: Record<string, string> = {
  registrada: 'Registrada en CDL',
  en_custodia: 'En custodia',
  en_camino: 'En camino / bus',
  en_recinto: 'En recinto',
  en_retorno: 'En retorno',
  en_cdl: 'En CDL',
};

const BADGE_ESTADO: Record<string, string> = {
  registrada: 'badge badge-gold',
  en_custodia: 'badge badge-blue',
  en_camino: 'badge badge-info',
  en_recinto: 'badge badge-warn',
  en_retorno: 'badge badge-warn',
  en_cdl: 'badge badge-ok',
};

const TIPO_LABEL: Record<string, string> = {
  registro: 'Registro en el CDL',
  salida_cdl: 'Salida del CDL',
  en_camino: 'En camino / en bus',
  llegada_recinto: 'Llegada al recinto electoral',
  salida_recinto: 'Salida del recinto',
  llegada_cdl: 'Llegada al CDL',
  observacion: 'Observación',
};

const COLOR_TL: Record<string, string> = {
  registro: 'var(--gold-500)',
  salida_cdl: 'var(--blue-500)',
  en_camino: 'var(--cyan-500)',
  llegada_recinto: 'var(--warn-500)',
  salida_recinto: 'var(--warn-600)',
  llegada_cdl: 'var(--ok-500)',
  observacion: 'var(--text-3)',
};

const CIRCUNSCRIPCIONES = Array.from({ length: 9 }, (_, i) => 20 + i);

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
      {ETIQUETA_ESTADO[estado] || estado}
    </span>
  );
}

export default function Maletas() {
  const autorizado = useRequireAuth();
  const router = useRouter();
  const [maletas, setMaletas] = useState<Maleta[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [cdls, setCdls] = useState<Lugar[]>([]);
  const [recintos, setRecintos] = useState<Lugar[]>([]);
  const [estado, setEstado] = useState('');
  const [q, setQ] = useState('');
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const [seleccion, setSeleccion] = useState<Maleta | null>(null);
  const [qrUrl, setQrUrl] = useState('');
  const qrUrlRef = useRef('');

  const [mostrarCrear, setMostrarCrear] = useState(false);
  const [mostrarRecintos, setMostrarRecintos] = useState(false);
  const [creando, setCreando] = useState(false);
  const [fCrear, setFCrear] = useState({
    codigoQr: '',
    cdlId: '',
    recintoCodigo: '',
    recintoNombre: '',
    recintoDireccion: '',
    recintoLat: '',
    recintoLng: '',
    rutaId: '',
    choferId: '',
    descripcion: '',
  });

  const [tipoEvento, setTipoEvento] = useState('observacion');
  const [obsEvento, setObsEvento] = useState('');
  const [latEvento, setLatEvento] = useState('');
  const [lngEvento, setLngEvento] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [registrando, setRegistrando] = useState(false);
  const [recintoEvento, setRecintoEvento] = useState('');

  const [payloadQr, setPayloadQr] = useState('');
  const [resultadoQr, setResultadoQr] = useState<any>(null);
  const [validando, setValidando] = useState(false);
  const [cdlValidar, setCdlValidar] = useState('');

  const [qRecinto, setQRecinto] = useState('');
  const [circRecinto, setCircRecinto] = useState('');
  const [creandoRecinto, setCreandoRecinto] = useState(false);
  const [lugarEditando, setLugarEditando] = useState<string | null>(null);
  const [mostrarMapa, setMostrarMapa] = useState(false);
  const [fRecinto, setFRecinto] = useState({
    codigo: '',
    nombre: '',
    direccion: '',
    circunscripcion: '',
    municipio: '',
    provincia: '',
    latitud: '',
    longitud: '',
    tipo: 'recinto',
  });

  const esAdmin = (claims()?.realm_access?.roles || []).includes('admin');

  const cargar = useCallback(async () => {
    setCargando(true);
    setError('');
    try {
      const p = new URLSearchParams();
      if (estado) p.set('estado', estado);
      if (q.trim()) p.set('q', q.trim());
      const [rl, rs, rc] = await Promise.all([
        apiFetch(`/maletas?${p.toString()}`),
        apiFetch('/maletas/estadisticas'),
        apiFetch('/maletas/cdl'),
      ]);
      if (!rl.ok) throw new Error(`HTTP ${rl.status}`);
      const lista = await rl.json();
      setMaletas(Array.isArray(lista) ? lista : []);
      if (rs.ok) setStats(await rs.json());
      if (rc.ok) {
        const data = await rc.json();
        setCdls(Array.isArray(data) ? data : []);
      }
    } catch (e: any) {
      setError(e?.message || 'No se pudieron cargar las maletas');
    } finally {
      setCargando(false);
    }
  }, [estado, q]);

  const cargarRecintos = useCallback(async () => {
    try {
      const p = new URLSearchParams();
      if (qRecinto.trim()) p.set('q', qRecinto.trim());
      if (circRecinto) p.set('circunscripcion', circRecinto);
      p.set('limit', '300');
      const r = await apiFetch(`/maletas/recintos?${p.toString()}`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data = await r.json();
      setRecintos(Array.isArray(data) ? data : []);
    } catch (e: any) {
      setError(e?.message || 'No se pudo cargar el catálogo de recintos');
    }
  }, [qRecinto, circRecinto]);

  useEffect(() => {
    if (autorizado) cargar();
  }, [autorizado, cargar]);

  useEffect(() => {
    if (autorizado) cargarRecintos();
  }, [autorizado, cargarRecintos]);

  useEffect(() => {
    return () => {
      if (qrUrlRef.current) URL.revokeObjectURL(qrUrlRef.current);
    };
  }, []);

  useEffect(() => {
    if (!aviso) return;
    const t = window.setTimeout(() => setAviso(''), 6500);
    return () => window.clearTimeout(t);
  }, [aviso]);
  useEffect(() => {
    if (!error) return;
    const t = window.setTimeout(() => setError(''), 8000);
    return () => window.clearTimeout(t);
  }, [error]);

  const abrirDetalle = async (m: Maleta) => {
    setSeleccion(m);
    setAviso('');
    setResultadoQr(null);
    setTipoEvento(m.siguienteEvento || 'observacion');
    setObsEvento('');
    setFoto(null);
    setRecintoEvento(m.recinto_codigo || '');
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
        setRecintoEvento(d.recinto_codigo || '');
      }
    } catch {
      /* se conserva el registro de la lista */
    }
  };

  // Enlace directo: /maletas?codigo=SMRE-MAL-...
  useEffect(() => {
    if (!autorizado || !router.query.codigo) return;
    const raw = router.query.codigo;
    const codigo = Array.isArray(raw) ? raw[0] : raw;
    if (!codigo) return;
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

  useEffect(() => {
    if (cdls.length > 0 && !cdlValidar) setCdlValidar(String(cdls[0].id));
  }, [cdls, cdlValidar]);

  const crear = async () => {
    setCreando(true);
    setError('');
    try {
      const body: any = {};
      if (fCrear.codigoQr.trim()) body.codigoQr = fCrear.codigoQr.trim();
      if (fCrear.cdlId) body.cdlId = Number(fCrear.cdlId);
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
        cdlId: '',
        recintoCodigo: '',
        recintoNombre: '',
        recintoDireccion: '',
        recintoLat: '',
        recintoLng: '',
        rutaId: '',
        choferId: '',
        descripcion: '',
      });
      setAviso(`Maleta ${data.codigo_qr} creada en estado ${ETIQUETA_ESTADO[data.estado] || data.estado}.`);
      await cargar();
      await abrirDetalle(data);
    } catch (e: any) {
      setError(e?.message || 'No se pudo crear la maleta');
    } finally {
      setCreando(false);
    }
  };

  const crearRecinto = async () => {
    setError('');
    if (!fRecinto.nombre.trim()) {
      setError('El nombre del recinto es obligatorio');
      return;
    }
    if (!fRecinto.latitud || !fRecinto.longitud) {
      setError('Capture la latitud y longitud: son obligatorias para la geocerca de 300 m');
      return;
    }
    setCreandoRecinto(true);
    try {
      const body: any = {
        nombre: fRecinto.nombre.trim(),
        direccion: fRecinto.direccion.trim() || undefined,
        latitud: Number(fRecinto.latitud),
        longitud: Number(fRecinto.longitud),
        tipo: fRecinto.tipo,
        circunscripcion: fRecinto.circunscripcion
          ? Number(fRecinto.circunscripcion)
          : undefined,
        municipio: fRecinto.municipio.trim() || undefined,
        provincia: fRecinto.provincia.trim() || undefined,
      };
      if (fRecinto.codigo.trim()) body.codigo = fRecinto.codigo.trim();
      const r = await apiFetch('/maletas/recintos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error(data?.message || `HTTP ${r.status}`);
      setAviso(
        `${data.tipo === 'cdl' ? 'CDL' : 'Recinto'} ${data.codigo} guardado. ` +
          'La geocerca ya usa las coordenadas nuevas.',
      );
      setLugarEditando(null);
      setFRecinto(formularioLugarVacio());
      await Promise.all([cargarRecintos(), cargar()]);
    } catch (e: any) {
      setError(e?.message || 'No se pudo guardar el recinto');
    } finally {
      setCreandoRecinto(false);
    }
  };

  /** Carga un CDL/recinto existente en el formulario para cambiar su GPS. */
  const editarLugar = (l: Lugar) => {
    setLugarEditando(l.codigo);
    setFRecinto({
      codigo: l.codigo,
      nombre: l.nombre,
      direccion: l.direccion || '',
      circunscripcion: l.circunscripcion ? String(l.circunscripcion) : '',
      municipio: l.municipio || '',
      provincia: l.provincia || '',
      latitud: l.latitud === null ? '' : String(l.latitud),
      longitud: l.longitud === null ? '' : String(l.longitud),
      tipo: l.tipo,
    });
    setAviso(
      `Editando ${l.codigo}. Coloque el teléfono en el lugar y use «Usar mi ubicación».`,
    );
    window.scrollTo({ top: 0, behavior: 'smooth' });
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
        setAviso(`Ubicación capturada (±${Math.round(pos.coords.accuracy)} m).`);
      },
      () => setError('No se pudo obtener la ubicación del dispositivo'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const usarUbicacionRecinto = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('El navegador no expone geolocalización');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFRecinto((f) => ({
          ...f,
          latitud: pos.coords.latitude.toFixed(7),
          longitud: pos.coords.longitude.toFixed(7),
        }));
        setAviso(`Ubicación del recinto capturada (±${Math.round(pos.coords.accuracy)} m).`);
      },
      () => setError('No se pudo obtener la ubicación del dispositivo'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const registrar = async (tipoForzado?: string) => {
    if (!seleccion) return;
    const tipo = tipoForzado || tipoEvento;
    if (tipo !== 'observacion' && (!latEvento || !lngEvento)) {
      setError('La geocerca exige ubicación: use «Usar mi ubicación» antes de avanzar el estado.');
      return;
    }
    setRegistrando(true);
    setError('');
    setAviso('');
    try {
      const fd = new FormData();
      fd.append('tipo', tipo);
      if (latEvento) fd.append('latitud', latEvento);
      if (lngEvento) fd.append('longitud', lngEvento);
      if (recintoEvento) fd.append('recintoCodigo', recintoEvento);
      if (seleccion.cdl_id) fd.append('cdlId', String(seleccion.cdl_id));
      else if (cdlValidar) fd.append('cdlId', cdlValidar);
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
      setRecintoEvento(data.recinto_codigo || '');
      setObsEvento('');
      setFoto(null);
      setAviso(data.mensaje || `Estado actual: ${ETIQUETA_ESTADO[data.estado] || data.estado}.`);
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
          cdlId: cdlValidar ? Number(cdlValidar) : undefined,
        }),
      });
      const data = await r.json().catch(() => null);
      if (!r.ok) throw new Error(data?.message || `HTTP ${r.status}`);
      setResultadoQr(data);
      if (data.existe && data.maleta) {
        setAviso('QR válido. Abriendo la maleta…');
      }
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

  const lugarSiguiente =
    seleccion?.siguienteEvento === 'llegada_recinto' ||
    seleccion?.siguienteEvento === 'salida_recinto'
      ? seleccion?.recinto_nombre
      : seleccion?.cdl_nombre;

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <div className="eyebrow">Trazabilidad electoral</div>
          <h1 className="page-title">Maletas electorales</h1>
          <p className="page-sub">
            Cadena completa con geocerca de 300 m: registro y salida del CDL, en
            camino / en bus, llegada y salida del recinto, y retorno al CDL.
          </p>
        </div>
        <div className="page-actions">
          <button type="button" className="btn btn-outline" onClick={cargar} disabled={cargando}>
            {cargando ? <span className="spinner spinner--dark" /> : 'Actualizar'}
          </button>
          {esAdmin && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setMostrarRecintos((v) => !v)}
              aria-expanded={mostrarRecintos}
            >
              {mostrarRecintos ? 'Cerrar admin de lugares' : 'CDL y recintos (admin)'}
            </button>
          )}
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
        <Kpi etiqueta="Registradas" valor={stats?.registradas} color="var(--gold-600)" />
        <Kpi etiqueta="En custodia" valor={stats?.en_custodia} color="var(--blue-600)" />
        <Kpi etiqueta="En camino" valor={stats?.en_camino} color="var(--cyan-600)" />
        <Kpi etiqueta="En recinto" valor={stats?.en_recinto} color="var(--warn-600)" />
        <Kpi etiqueta="En retorno" valor={stats?.en_retorno} color="var(--warn-600)" />
        <Kpi etiqueta="En CDL" valor={stats?.en_cdl} color="var(--ok-600)" />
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
          placeholder="Buscar por código, recinto, CDL o descripción…"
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
              {ETIQUETA_ESTADO[e]}
            </option>
          ))}
        </select>
        <button type="button" className="btn btn-primary" onClick={cargar} disabled={cargando}>
          {cargando ? 'Buscando…' : 'Buscar'}
        </button>
      </div>

      {mostrarRecintos && esAdmin && (
        <section className="card fade-up">
          <div className="card-head">
            <div>
              <h2 className="card-title">Administración de lugares (super admin)</h2>
              <div className="card-sub">
                Ubicación del CDL y de los recintos. Busque el lugar en el mapa y
                coloque un pin, o use «Usar mi ubicación» si está en el sitio. Guarde
                y la geocerca de 300 m cambia de inmediato.
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={crearRecinto}
                disabled={creandoRecinto}
              >
                {creandoRecinto
                  ? 'Guardando…'
                  : lugarEditando
                    ? `Guardar cambios de ${lugarEditando}`
                    : 'Guardar recinto / CDL'}
              </button>
              <span className="badge badge-warn">Solo administrador</span>
            </div>
          </div>
          <div className="card-body">
            <div className="toolbar" style={{ marginTop: 0 }}>
              <input
                className="input"
                value={qRecinto}
                onChange={(e) => setQRecinto(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') cargarRecintos();
                }}
                placeholder="Buscar recinto por nombre o código…"
                aria-label="Buscar recinto"
              />
              <select
                className="select"
                value={circRecinto}
                onChange={(e) => setCircRecinto(e.target.value)}
                aria-label="Filtrar por circunscripción"
              >
                <option value="">Todas las circunscripciones</option>
                {CIRCUNSCRIPCIONES.map((c) => (
                  <option key={c} value={c}>
                    Circunscripción {c}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-primary" onClick={cargarRecintos}>
                Buscar
              </button>
            </div>

            <div className="divider" />

            {lugarEditando && (
              <div className="alert alert-info" style={{ marginBottom: 12 }}>
                <div>
                  <strong>Editando {lugarEditando}.</strong> El código se mantiene;
                  al guardar se actualizan nombre, tipo y coordenadas.
                </div>
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => {
                    setLugarEditando(null);
                    setFRecinto(formularioLugarVacio());
                  }}
                >
                  Cancelar
                </button>
              </div>
            )}

            <div className="form-grid">
              <Campo
                etiqueta="Código (opcional)"
                value={fRecinto.codigo}
                onChange={(v) => setFRecinto({ ...fRecinto, codigo: v })}
                placeholder="REC-821-999"
              />
              <Campo
                etiqueta="Nombre"
                value={fRecinto.nombre}
                onChange={(v) => setFRecinto({ ...fRecinto, nombre: v })}
                placeholder="Unidad Educativa…"
              />
              <Campo
                etiqueta="Dirección"
                value={fRecinto.direccion}
                onChange={(v) => setFRecinto({ ...fRecinto, direccion: v })}
                placeholder="Calle / zona"
              />
              <Campo
                etiqueta="Circunscripción"
                value={fRecinto.circunscripcion}
                onChange={(v) => setFRecinto({ ...fRecinto, circunscripcion: v })}
                placeholder="26"
              />
              <Campo
                etiqueta="Municipio"
                value={fRecinto.municipio}
                onChange={(v) => setFRecinto({ ...fRecinto, municipio: v })}
                placeholder="Punata"
              />
              <Campo
                etiqueta="Provincia"
                value={fRecinto.provincia}
                onChange={(v) => setFRecinto({ ...fRecinto, provincia: v })}
                placeholder="Punata"
              />
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <span className="label">Ubicación en el mapa</span>
                <div className="toolbar" style={{ marginTop: 4 }}>
                  <div className="muted" style={{ flex: 1, fontSize: 12 }}>
                    {fRecinto.latitud && fRecinto.longitud
                      ? `Pin actual: ${fRecinto.latitud}, ${fRecinto.longitud}`
                      : 'Busque el recinto o el CDL, coloque el pin y se llenarán las coordenadas.'}
                  </div>
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => setMostrarMapa(true)}
                  >
                    Elegir en el mapa
                  </button>
                </div>
              </div>
              <Campo
                etiqueta="Latitud"
                value={fRecinto.latitud}
                onChange={(v) => setFRecinto({ ...fRecinto, latitud: v })}
                placeholder="-17.5734"
              />
              <Campo
                etiqueta="Longitud"
                value={fRecinto.longitud}
                onChange={(v) => setFRecinto({ ...fRecinto, longitud: v })}
                placeholder="-65.7754"
              />
              <label className="field">
                <span className="label">Tipo</span>
                <select
                  className="select"
                  value={fRecinto.tipo}
                  onChange={(e) => setFRecinto({ ...fRecinto, tipo: e.target.value })}
                >
                  <option value="recinto">Recinto electoral</option>
                  <option value="cdl">CDL</option>
                </select>
              </label>
            </div>
            <div className="row row-wrap" style={{ marginTop: 14 }}>
              <button type="button" className="btn btn-outline" onClick={usarUbicacionRecinto}>
                Usar mi ubicación
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={crearRecinto}
                disabled={creandoRecinto}
              >
                {creandoRecinto
                  ? 'Guardando…'
                  : lugarEditando
                    ? `Guardar cambios de ${lugarEditando}`
                    : 'Guardar recinto / CDL'}
              </button>
              <span className="muted" style={{ fontSize: 12 }}>
                {recintos.length} lugar(es) en el catálogo filtrado.
              </span>
            </div>

            <div className="divider" />
            <div className="table-wrap only-desktop">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Código</th>
                    <th>Nombre</th>
                    <th>Tipo</th>
                    <th>Circ.</th>
                    <th>Coordenadas</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {cdls.map((c) => (
                    <tr key={`cdl-${c.id}`}>
                      <td className="mono">{c.codigo}</td>
                      <td>{c.nombre}</td>
                      <td>
                        <span className="badge badge-blue">CDL</span>
                      </td>
                      <td className="tabular">{c.circunscripcion ?? '—'}</td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        {c.latitud ?? '—'}, {c.longitud ?? '—'}
                      </td>
                      <td>
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => editarLugar(c)}>
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                  {recintos.map((r) => (
                    <tr key={`rec-${r.id}`}>
                      <td className="mono">{r.codigo}</td>
                      <td>{r.nombre}</td>
                      <td>
                        <span className="badge badge-gold">Recinto</span>
                      </td>
                      <td className="tabular">{r.circunscripcion ?? '—'}</td>
                      <td className="mono" style={{ fontSize: 11 }}>
                        {r.latitud ?? '—'}, {r.longitud ?? '—'}
                      </td>
                      <td>
                        <button type="button" className="btn btn-sm btn-outline" onClick={() => editarLugar(r)}>
                          Editar
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="only-mobile stack">
              {[...cdls, ...recintos].slice(0, 40).map((r) => (
                <div key={`m-${r.tipo}-${r.id}`} className="maleta-card" style={{ cursor: 'default' }}>
                  <div className="row between">
                    <span className="mono" style={{ fontSize: 12, fontWeight: 700 }}>
                      {r.codigo}
                    </span>
                    <span className={r.tipo === 'cdl' ? 'badge badge-blue' : 'badge badge-gold'}>
                      {r.tipo === 'cdl' ? 'CDL' : 'Recinto'}
                    </span>
                  </div>
                  <div className="muted" style={{ fontSize: 12 }}>
                    {r.nombre}
                  </div>
                  <div className="maleta-card__meta">
                    <span>Circ. {r.circunscripcion ?? '—'}</span>
                    <span>
                      {r.latitud ?? '—'}, {r.longitud ?? '—'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="btn btn-sm btn-outline btn-block"
                    style={{ marginTop: 8 }}
                    onClick={() => editarLugar(r)}
                  >
                    Editar ubicación
                  </button>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      {mostrarCrear && esAdmin && (
        <section className="card fade-up">
          <div className="card-head">
            <div>
              <h2 className="card-title">Nueva maleta electoral</h2>
              <div className="card-sub">
                El QR se firma con HMAC-SHA256 y la maleta nace en estado
                «registrada en CDL».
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
              <label className="field">
                <span className="label">CDL de origen</span>
                <select
                  className="select"
                  value={fCrear.cdlId}
                  onChange={(e) => setFCrear({ ...fCrear, cdlId: e.target.value })}
                >
                  <option value="">Sin CDL</option>
                  {cdls.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.codigo} · {c.nombre}
                    </option>
                  ))}
                </select>
              </label>
              <Campo
                etiqueta="Recinto destino · código"
                value={fCrear.recintoCodigo}
                onChange={(v) => setFCrear({ ...fCrear, recintoCodigo: v })}
                placeholder="REC-884-5001"
              />
              <Campo
                etiqueta="Recinto destino · nombre"
                value={fCrear.recintoNombre}
                onChange={(v) => setFCrear({ ...fCrear, recintoNombre: v })}
                placeholder="Escuela Gualberto Villarroel"
              />
              <Campo
                etiqueta="Recinto · dirección"
                value={fCrear.recintoDireccion}
                onChange={(v) => setFCrear({ ...fCrear, recintoDireccion: v })}
                placeholder="Punata"
              />
              <Campo
                etiqueta="Latitud"
                value={fCrear.recintoLat}
                onChange={(v) => setFCrear({ ...fCrear, recintoLat: v })}
                placeholder="-17.5734"
              />
              <Campo
                etiqueta="Longitud"
                value={fCrear.recintoLng}
                onChange={(v) => setFCrear({ ...fCrear, recintoLng: v })}
                placeholder="-65.7754"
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
                Los cambios de estado requieren estar dentro de los 300 m del CDL o
                del recinto.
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
              Pega el contenido del QR y capture la ubicación para verificar la
              geocerca antes de mover la maleta.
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
            <select
              className="select"
              value={cdlValidar}
              onChange={(e) => setCdlValidar(e.target.value)}
              aria-label="CDL"
              style={{ flex: '0 1 260px' }}
            >
              <option value="">CDL más cercano</option>
              {cdls.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.codigo} · {c.nombre}
                </option>
              ))}
            </select>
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
            <div
              className={
                resultadoQr.existe
                  ? resultadoQr.puedeAvanzar
                    ? 'alert alert-ok'
                    : 'alert alert-warn'
                  : 'alert alert-info'
              }
              style={{ marginTop: 12 }}
            >
              <div>
                <strong>{resultadoQr.existe ? 'QR válido.' : 'Maleta nueva.'}</strong>{' '}
                {resultadoQr.mensaje}
                {resultadoQr.distanciaMetros !== null &&
                  resultadoQr.distanciaMetros !== undefined && (
                    <>
                      {' '}
                      Distancia: <strong>{resultadoQr.distanciaMetros} m</strong>{' '}
                      {resultadoQr.dentroDelRadio ? '(dentro)' : '(fuera)'}.
                    </>
                  )}
              </div>
              {resultadoQr.existe && resultadoQr.maleta && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  onClick={() => abrirDetalle(resultadoQr.maleta)}
                >
                  Abrir maleta
                </button>
              )}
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
                      <th>CDL / Recinto</th>
                      <th>Siguiente</th>
                      <th>Eventos</th>
                      <th>Actualizada</th>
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
                            <div style={{ fontWeight: 650 }}>
                              {m.cdl_codigo || '—'}
                            </div>
                            <div className="muted" style={{ fontSize: 11 }}>
                              {m.recinto_codigo || 'Sin recinto'}
                            </div>
                          </td>
                          <td className="muted" style={{ fontSize: 12 }}>
                            {m.siguienteEvento ? TIPO_LABEL[m.siguienteEvento] : 'Completa'}
                          </td>
                          <td className="tabular">{m.total_eventos ?? 0}</td>
                          <td className="tabular">{fmt(m.actualizada_en)}</td>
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
                      Siguiente: {TIPO_LABEL[seleccion.siguienteEvento]}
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
                    <b>CDL:</b> {seleccion.cdl_nombre || '—'}
                  </div>
                  <div>
                    <b>Recinto:</b> {seleccion.recinto_nombre || 'Sin asignar'}
                  </div>
                  <div>
                    <b>Código:</b> {seleccion.recinto_codigo || '—'}
                  </div>
                  <div>
                    <b>Transporte:</b> {seleccion.transporte || '—'}
                  </div>
                  <div>
                    <b>Creada:</b> {fmt(seleccion.creada_en)}
                  </div>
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
                    <div className="card-title" style={{ marginBottom: 6 }}>
                      Avanzar estado
                    </div>
                    <div className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
                      Paso: <b>{TIPO_LABEL[seleccion.siguienteEvento]}</b>
                      {lugarSiguiente && (
                        <>
                          {' '}· lugar: <b>{lugarSiguiente}</b>
                        </>
                      )}
                      {' '}· radio <b>{seleccion.radioMetros || 300} m</b>
                    </div>
                    <div className="stack">
                      {seleccion.requiereRecinto && seleccion.siguienteEvento !== 'salida_cdl' && (
                        <label className="field">
                          <span className="label">Recinto destino</span>
                          <select
                            className="select"
                            value={recintoEvento}
                            onChange={(e) => setRecintoEvento(e.target.value)}
                          >
                            <option value="">Seleccione un recinto…</option>
                            {recintos.map((r) => (
                              <option key={r.id} value={r.codigo}>
                                {r.codigo} · {r.nombre}
                              </option>
                            ))}
                          </select>
                        </label>
                      )}
                      <div className="field-row">
                        <label className="field">
                          <span className="label">Latitud</span>
                          <input className="input" value={latEvento} onChange={(e) => setLatEvento(e.target.value)} placeholder="-17.3340774" />
                        </label>
                        <label className="field">
                          <span className="label">Longitud</span>
                          <input className="input" value={lngEvento} onChange={(e) => setLngEvento(e.target.value)} placeholder="-66.2307009" />
                        </label>
                      </div>
                      <button type="button" className="btn btn-outline btn-sm" onClick={usarUbicacion}>
                        Usar ubicación del dispositivo
                      </button>
                      <label className="field">
                        <span className="label">Observaciones (opcional)</span>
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
                      <button type="button" className="btn btn-primary btn-block" onClick={() => registrar()} disabled={registrando}>
                        {registrando
                          ? 'Registrando…'
                          : `Registrar ${TIPO_LABEL[seleccion.siguienteEvento]}`}
                      </button>
                    </div>
                  </div>
                </>
              )}

              <div className="divider" />
              <div className="stack">
                <div className="card-title">Observación sin cambio de estado</div>
                <textarea
                  className="textarea"
                  value={obsEvento}
                  onChange={(e) => setObsEvento(e.target.value)}
                  rows={3}
                  placeholder="Detalle de la novedad…"
                />
                <button
                  type="button"
                  className="btn btn-outline btn-block"
                  onClick={() => registrar('observacion')}
                  disabled={registrando || !obsEvento.trim()}
                >
                  {registrando ? 'Guardando…' : 'Guardar observación'}
                </button>
              </div>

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
                        {ev.estado_anterior
                          ? `${ETIQUETA_ESTADO[ev.estado_anterior] || ev.estado_anterior} → `
                          : ''}
                        {ETIQUETA_ESTADO[ev.estado_nuevo || ''] || ev.estado_nuevo || '—'} · {fmt(ev.creado_en)}
                      </div>
                      <div className="tl-item__meta">
                        {ev.actor || 'sistema'}
                        {ev.latitud !== null && ev.latitud !== undefined
                          ? ` · ${Number(ev.latitud).toFixed(5)}, ${Number(ev.longitud).toFixed(5)}`
                          : ''}
                        {ev.metadata?.distanciaMetros !== null &&
                        ev.metadata?.distanciaMetros !== undefined
                          ? ` · ${ev.metadata.distanciaMetros} m`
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
        Geocerca obligatoria de 300 m: el servidor rechaza cualquier cambio de estado
        fuera del CDL o del recinto. <Link href="/historial">Ver historial de rutas</Link>
      </div>

      {mostrarMapa && (
        <UbicacionPicker
          lat={fRecinto.latitud ? Number(fRecinto.latitud) : null}
          lng={fRecinto.longitud ? Number(fRecinto.longitud) : null}
          onClose={() => setMostrarMapa(false)}
          onSeleccionar={(lat, lng, direccion) => {
            setFRecinto((f) => ({
              ...f,
              latitud: lat.toFixed(7),
              longitud: lng.toFixed(7),
              direccion: f.direccion.trim() ? f.direccion : direccion.slice(0, 160),
            }));
            setMostrarMapa(false);
            setAviso('Ubicación colocada en el mapa. Guarde los cambios para aplicarla.');
          }}
        />
      )}
    </AppShell>
  );
}

function formularioLugarVacio() {
  return {
    codigo: '',
    nombre: '',
    direccion: '',
    circunscripcion: '',
    municipio: '',
    provincia: '',
    latitud: '',
    longitud: '',
    tipo: 'recinto',
  };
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
