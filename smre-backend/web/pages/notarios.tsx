import dynamic from 'next/dynamic';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import { COLOR_ESTADO_NOTARIO as COLOR_ESTADO, type PuntoMapa } from '../lib/mapa';
import { apiFetch } from '../lib/api';
import { claims } from '../lib/auth';
import { leerCsv, normalizar } from '../lib/csv';
import { useRequireAuth } from '../lib/useRequireAuth';

const MapaPuntos = dynamic(() => import('../components/MapaPuntos'), { ssr: false });

type PuntoNotario = {
  id: string;
  nombre: string;
  ci: string;
  lat: number;
  lon: number;
  estado: string;
  municipio?: string | null;
};
const UbicacionPicker = dynamic(() => import('../components/UbicacionPicker'), {
  ssr: false,
});

type Notario = {
  id: string;
  ci: string;
  nombres: string;
  apellidos: string;
  telefono: string | null;
  correo: string | null;
  domicilio_direccion: string | null;
  domicilio_lat: number | null;
  domicilio_lon: number | null;
  provincia: string | null;
  municipio: string | null;
  circunscripcion: number | null;
  recinto_id: number | null;
  recinto_codigo: string | null;
  recinto_nombre: string | null;
  app_vinculada: boolean;
  codigo_vigente?: boolean;
  activacion_emitida_en?: string | null;
  activacion_intentos?: number;
  estado: string;
  observaciones: string | null;
};

/** Intentos fallidos con los que el servidor bloquea un código de activación. */
const MAX_INTENTOS_ACTIVACION = 10;

/** Celda CSV segura: comillas escapadas y sin fórmulas de Excel (=, +, -, @). */
function celdaCsv(v: unknown): string {
  let t = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

async function mensajeError(r: Response, porDefecto: string): Promise<string> {
  try {
    const j = await r.json();
    return Array.isArray(j?.message) ? j.message.join(' · ') : j?.message ?? porDefecto;
  } catch {
    return porDefecto;
  }
}

type Resumen = {
  total: number;
  con_app: number;
  sin_domicilio: number;
  con_recinto: number;
  baja: number;
};

type Recinto = { id: number; codigo: string; nombre: string };

type ErrorFila = { fila: number; ci?: string; mensaje: string };

/** Provincias de Cochabamba, con la misma escritura que usa la app móvil. */
const PROVINCIAS = [
  'Arani', 'Arque', 'Ayopaya', 'Bolívar', 'Campero', 'Capinota', 'Carrasco',
  'Cercado', 'Chapare', 'Esteban Arze', 'Germán Jordán', 'Mizque', 'Punata',
  'Quillacollo', 'Tapacarí', 'Tiraque',
];
const CIRCUNSCRIPCIONES = [20, 21, 22, 23, 24, 25, 26, 27, 28];

const ESTADOS: Record<string, string> = {
  registrado: 'Registrado',
  app_vinculada: 'App vinculada',
  asignado: 'Asignado a recinto',
  activo: 'En operación',
  finalizado: 'Finalizado',
  baja: 'Baja',
};

const CLASE_ESTADO: Record<string, string> = {
  registrado: 'badge-info',
  app_vinculada: 'badge-blue',
  asignado: 'badge-gold',
  activo: 'badge-ok',
  finalizado: 'badge-info',
  baja: 'badge-danger',
};

const POR_PAGINA = 50;

type Formulario = {
  id: string | null;
  ci: string;
  nombres: string;
  apellidos: string;
  telefono: string;
  correo: string;
  domicilioDireccion: string;
  domicilioLat: string;
  domicilioLon: string;
  provincia: string;
  municipio: string;
  circunscripcion: string;
  recintoId: string;
  recintoEtiqueta: string;
  observaciones: string;
};

const VACIO: Formulario = {
  id: null,
  ci: '',
  nombres: '',
  apellidos: '',
  telefono: '',
  correo: '',
  domicilioDireccion: '',
  domicilioLat: '',
  domicilioLon: '',
  provincia: '',
  municipio: '',
  circunscripcion: '',
  recintoId: '',
  recintoEtiqueta: '',
  observaciones: '',
};

// ------------------------------------------------------------------ CSV

/** Encabezados aceptados (sin tildes, espacios ni mayúsculas) → campo de la API. */
const COLUMNAS: Record<string, string> = {
  ci: 'ci',
  carnet: 'ci',
  nombres: 'nombres',
  nombre: 'nombres',
  apellidos: 'apellidos',
  telefono: 'telefono',
  celular: 'telefono',
  correo: 'correo',
  email: 'correo',
  direccion: 'domicilioDireccion',
  domicilio: 'domicilioDireccion',
  latitud: 'domicilioLat',
  lat: 'domicilioLat',
  longitud: 'domicilioLon',
  lon: 'domicilioLon',
  lng: 'domicilioLon',
  provincia: 'provincia',
  municipio: 'municipio',
  circunscripcion: 'circunscripcion',
  recintoid: 'recintoId',
  recinto: 'recintoId',
};
const NUMERICOS = new Set(['domicilioLat', 'domicilioLon', 'circunscripcion', 'recintoId']);

const PLANTILLA =
  'ci;nombres;apellidos;telefono;correo;direccion;latitud;longitud;provincia;municipio;circunscripcion;recinto_id\n' +
  '1234567;Juan Carlos;Mamani Quispe;70712345;;Av. Villazón km 4;-17.3800;-66.1200;Cercado;Cochabamba;20;\n';

/** Convierte el CSV en objetos para `POST /notarios/importar`. */
function filasDesdeCsv(texto: string): { filas: Record<string, unknown>[]; ignoradas: string[] } {
  const [encabezado, ...resto] = leerCsv(texto);
  if (!encabezado) return { filas: [], ignoradas: [] };
  const campos = encabezado.map((h) => COLUMNAS[normalizar(h)] ?? null);
  const ignoradas = encabezado.filter((_, i) => !campos[i]);
  const filas = resto.map((celdas) => {
    const obj: Record<string, unknown> = {};
    campos.forEach((campo, i) => {
      const valor = (celdas[i] ?? '').trim();
      if (!campo || valor === '') return;
      obj[campo] = NUMERICOS.has(campo) ? Number(valor.replace(',', '.')) : valor;
    });
    return obj;
  });
  return { filas, ignoradas };
}

// ------------------------------------------------------------------ página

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

function Campo({
  etiqueta,
  value,
  onChange,
  placeholder,
  type = 'text',
}: {
  etiqueta: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  type?: string;
}) {
  return (
    <label className="field">
      <span className="label">{etiqueta}</span>
      <input
        className="input"
        type={type}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
    </label>
  );
}

/**
 * Notarios electorales: registro (uno por uno o por CSV), domicilio en mapa y
 * estado de vinculación de la app móvil.
 */
export default function NotariosPage() {
  const autorizado = useRequireAuth();
  const esAdmin = (claims()?.realm_access?.roles || []).includes('admin');

  const [resumen, setResumen] = useState<Resumen | null>(null);
  const [items, setItems] = useState<Notario[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [puntos, setPuntos] = useState<PuntoNotario[]>([]);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const [q, setQ] = useState('');
  const [provincia, setProvincia] = useState('');
  const [estado, setEstado] = useState('');
  const [conApp, setConApp] = useState('');
  const [sinDomicilio, setSinDomicilio] = useState(false);

  const [form, setForm] = useState<Formulario | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [mostrarMapa, setMostrarMapa] = useState(false);
  const [recintos, setRecintos] = useState<Recinto[]>([]);
  const [buscarRecinto, setBuscarRecinto] = useState('');

  const [importando, setImportando] = useState(false);
  const [reporte, setReporte] = useState<{
    creados: number;
    actualizados: number;
    errores: ErrorFila[];
    ignoradas: string[];
  } | null>(null);
  const archivoRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLElement>(null);

  const cargarLista = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const params = new URLSearchParams({ page: String(pagina), limit: String(POR_PAGINA) });
      if (q.trim()) params.set('q', q.trim());
      if (provincia) params.set('provincia', provincia);
      if (estado) params.set('estado', estado);
      if (conApp) params.set('conApp', conApp);
      if (sinDomicilio) params.set('sinDomicilio', 'true');
      const r = await apiFetch(`/notarios?${params}`);
      if (!r.ok) throw new Error('No se pudo cargar la lista de notarios');
      const j = await r.json();
      setItems(j.items);
      setTotal(j.total);
    } catch (e: any) {
      setError(e?.message ?? 'Error de conexión');
    } finally {
      setCargando(false);
    }
  }, [pagina, q, provincia, estado, conApp, sinDomicilio]);

  const cargarGeneral = useCallback(async () => {
    try {
      const [rRes, rMapa] = await Promise.all([
        apiFetch('/notarios/resumen'),
        apiFetch('/notarios/mapa'),
      ]);
      if (rRes.ok) setResumen(await rRes.json());
      if (rMapa.ok) setPuntos(await rMapa.json());
    } catch {
      /* la lista ya informa el error de conexión */
    }
  }, []);

  const recargar = useCallback(() => {
    void cargarLista();
    void cargarGeneral();
  }, [cargarLista, cargarGeneral]);

  useEffect(() => {
    if (autorizado) void cargarLista();
  }, [autorizado, cargarLista]);

  useEffect(() => {
    if (autorizado) void cargarGeneral();
  }, [autorizado, cargarGeneral]);

  // Búsqueda de recintos para el formulario (hay ~830: no se cargan todos).
  useEffect(() => {
    if (!form) return;
    const t = window.setTimeout(async () => {
      const params = new URLSearchParams({ limit: '30' });
      if (buscarRecinto.trim()) params.set('q', buscarRecinto.trim());
      const r = await apiFetch(`/maletas/recintos?${params}`);
      if (r.ok) setRecintos(await r.json());
    }, 300);
    return () => window.clearTimeout(t);
  }, [buscarRecinto, form]);

  const filtrar = () => {
    if (pagina !== 1) setPagina(1);
    else void cargarLista();
  };

  const abrirFormulario = (n?: Notario) => {
    setAviso(null);
    setError(null);
    setBuscarRecinto('');
    setForm(
      n
        ? {
            id: n.id,
            ci: n.ci,
            nombres: n.nombres,
            apellidos: n.apellidos,
            telefono: n.telefono ?? '',
            correo: n.correo ?? '',
            domicilioDireccion: n.domicilio_direccion ?? '',
            domicilioLat: n.domicilio_lat != null ? String(n.domicilio_lat) : '',
            domicilioLon: n.domicilio_lon != null ? String(n.domicilio_lon) : '',
            provincia: n.provincia ?? '',
            municipio: n.municipio ?? '',
            circunscripcion: n.circunscripcion != null ? String(n.circunscripcion) : '',
            recintoId: n.recinto_id != null ? String(n.recinto_id) : '',
            recintoEtiqueta: n.recinto_id ? `${n.recinto_codigo} · ${n.recinto_nombre}` : '',
            observaciones: n.observaciones ?? '',
          }
        : { ...VACIO },
    );
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const abrirPorId = async (id: string) => {
    const r = await apiFetch(`/notarios/${id}`);
    if (r.ok) abrirFormulario(await r.json());
  };

  const guardar = async () => {
    if (!form) return;
    setGuardando(true);
    setError(null);
    const num = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));
    const txt = (v: string) => (v.trim() === '' ? null : v.trim());
    const cuerpo: Record<string, unknown> = {
      ci: form.ci.trim(),
      nombres: form.nombres.trim(),
      apellidos: form.apellidos.trim(),
      telefono: txt(form.telefono),
      correo: txt(form.correo),
      domicilioDireccion: txt(form.domicilioDireccion),
      domicilioLat: num(form.domicilioLat),
      domicilioLon: num(form.domicilioLon),
      provincia: txt(form.provincia),
      municipio: txt(form.municipio),
      circunscripcion: num(form.circunscripcion),
      recintoId: num(form.recintoId),
      observaciones: txt(form.observaciones),
    };
    // Al crear, los nulos sobran: se omiten.
    if (!form.id) {
      for (const k of Object.keys(cuerpo)) if (cuerpo[k] === null) delete cuerpo[k];
    }
    try {
      const r = await apiFetch(form.id ? `/notarios/${form.id}` : '/notarios', {
        method: form.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      });
      const j = await r.json();
      if (!r.ok) {
        const m = Array.isArray(j?.message) ? j.message.join(' · ') : j?.message;
        throw new Error(m ?? 'No se pudo guardar');
      }
      setAviso(form.id ? 'Notario actualizado.' : `Notario ${j.nombres} ${j.apellidos} registrado.`);
      setForm(null);
      recargar();
    } catch (e: any) {
      setError(e?.message ?? 'Error al guardar');
    } finally {
      setGuardando(false);
    }
  };

  const accion = async (n: Notario, ruta: string, metodo: string, confirmar: string, ok: string) => {
    if (!window.confirm(confirmar)) return;
    setError(null);
    const r = await apiFetch(`/notarios/${n.id}${ruta}`, { method: metodo });
    if (!r.ok) {
      setError('No se pudo completar la acción');
      return;
    }
    setAviso(ok);
    setForm(null);
    recargar();
  };

  /** Código de activación de un notario: se muestra una sola vez. */
  const emitirCodigo = async (n: Notario) => {
    const aviso = n.codigo_vigente
      ? `${n.nombres} ya tiene un código emitido. Si emite otro, el anterior deja de servir. ¿Continuar?`
      : `¿Emitir el código de activación de ${n.nombres} ${n.apellidos}?`;
    if (!window.confirm(aviso)) return;
    setError(null);
    setAviso(null);
    const r = await apiFetch(`/notarios/${n.id}/codigo-activacion`, { method: 'POST' });
    if (!r.ok) {
      setError(await mensajeError(r, 'No se pudo emitir el código'));
      return;
    }
    const j = await r.json();
    if (j?.demo) {
      setAviso(j.mensaje);
      return;
    }
    setAviso(
      `Código de activación de ${j.nombres} ${j.apellidos} (CI ${j.ci}): ${j.codigo}. ` +
        'Entrégueselo en persona; no se volverá a mostrar.',
    );
    recargar();
  };

  /** Códigos para todos los notarios sin celular vinculado, en un CSV para imprimir. */
  const emitirCodigosPendientes = async () => {
    if (
      !window.confirm(
        'Se emitirá un código de activación para cada notario activo sin celular vinculado que aún no tenga uno. ' +
          'Los códigos se descargan en un CSV una sola vez. ¿Continuar?',
      )
    )
      return;
    setError(null);
    setAviso(null);
    const r = await apiFetch('/notarios/codigos-activacion', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ soloSinCodigo: true }),
    });
    if (!r.ok) {
      setError(await mensajeError(r, 'No se pudieron emitir los códigos'));
      return;
    }
    const j = (await r.json()) as {
      emitidos: number;
      codigos: Array<{ ci: string; nombres: string; apellidos: string; municipio: string | null; recinto: string | null; codigo: string }>;
    };
    if ((j as any).demo) {
      setAviso((j as any).mensaje);
      return;
    }
    if (!j.emitidos) {
      setAviso('Todos los notarios sin celular ya tienen un código emitido. Para reponer uno, use «Código» en su fila.');
      return;
    }
    const lineas = [
      ['CI', 'Apellidos', 'Nombres', 'Municipio', 'Recinto', 'Código de activación'].join(';'),
      ...j.codigos.map((c) => [c.ci, c.apellidos, c.nombres, c.municipio, c.recinto, c.codigo].map(celdaCsv).join(';')),
    ];
    const url = URL.createObjectURL(new Blob(['\uFEFF' + lineas.join('\r\n')], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `codigos_activacion_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    setAviso(`Se emitieron ${j.emitidos} códigos y se descargó el CSV. Guárdelo en un lugar seguro: no se puede volver a descargar.`);
    recargar();
  };

  const importar = async (archivo: File) => {
    setImportando(true);
    setReporte(null);
    setError(null);
    try {
      const { filas, ignoradas } = filasDesdeCsv(await archivo.text());
      if (!filas.length) throw new Error('El archivo no tiene filas de datos.');
      const acumulado = { creados: 0, actualizados: 0, errores: [] as ErrorFila[], ignoradas };
      const LOTE = 300;
      for (let i = 0; i < filas.length; i += LOTE) {
        const r = await apiFetch('/notarios/importar', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          // Fila 1 = encabezado; los datos empiezan en la fila 2 del archivo.
          body: JSON.stringify({ filas: filas.slice(i, i + LOTE), filaInicial: i + 2 }),
        });
        const j = await r.json();
        if (!r.ok) {
          const m = Array.isArray(j?.message) ? j.message.join(' · ') : j?.message;
          throw new Error(m ?? 'No se pudo importar el archivo');
        }
        acumulado.creados += j.creados;
        acumulado.actualizados += j.actualizados;
        acumulado.errores.push(...j.errores);
      }
      setReporte(acumulado);
      recargar();
    } catch (e: any) {
      setError(e?.message ?? 'Error al importar');
    } finally {
      setImportando(false);
      if (archivoRef.current) archivoRef.current.value = '';
    }
  };

  const descargarPlantilla = () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + PLANTILLA], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla_notarios.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  // Memorizado: si cambiara en cada render, el mapa se reencuadraría al escribir.
  const puntosMapa = useMemo<PuntoMapa[]>(
    () =>
      puntos.map((p) => ({
        id: p.id,
        lat: p.lat,
        lon: p.lon,
        color: COLOR_ESTADO[p.estado] ?? '#64748b',
        titulo: p.nombre,
        detalle: `CI ${p.ci}${p.municipio ? ` · ${p.municipio}` : ''}`,
      })),
    [puntos],
  );

  if (!autorizado) return null;

  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <h1 className="page-title">Notarios electorales</h1>
          <p className="page-sub">
            Registro de los notarios que llevan la app móvil: datos personales,
            domicilio y vínculo con su teléfono. El domicilio sirve para
            asignarles maletas de recintos cercanos.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-outline" onClick={recargar} disabled={cargando}>
            {cargando ? <span className="spinner spinner--dark" /> : 'Actualizar'}
          </button>
          {esAdmin && (
            <button className="btn btn-outline" onClick={() => void emitirCodigosPendientes()}>
              Códigos de activación
            </button>
          )}
          {esAdmin && (
            <button className="btn btn-primary" onClick={() => abrirFormulario()}>
              Nuevo notario
            </button>
          )}
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {aviso && <div className="alert alert-ok">{aviso}</div>}

      <section className="kpi-grid" aria-label="Indicadores de notarios">
        <Kpi etiqueta="Notarios" valor={resumen?.total} color="var(--navy-600)" />
        <Kpi etiqueta="Con app vinculada" valor={resumen?.con_app} color="var(--blue-600)" />
        <Kpi etiqueta="Sin domicilio" valor={resumen?.sin_domicilio} color="var(--danger-600)" />
        <Kpi etiqueta="Con recinto" valor={resumen?.con_recinto} color="var(--gold-600)" />
        <Kpi etiqueta="De baja" valor={resumen?.baja} color="var(--cyan-600)" />
      </section>

      {form && esAdmin && (
        <section ref={formRef} className="card fade-up" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div>
              <h2 className="card-title">{form.id ? 'Editar notario' : 'Nuevo notario'}</h2>
              <div className="card-sub">
                El CI une este registro con el que hace el notario al instalar la app.
              </div>
            </div>
          </div>
          <div className="card-body stack">
            <div className="form-grid">
              <Campo etiqueta="CI" value={form.ci} onChange={(v) => setForm({ ...form, ci: v.toUpperCase() })} placeholder="1234567" />
              <Campo etiqueta="Nombres" value={form.nombres} onChange={(v) => setForm({ ...form, nombres: v })} />
              <Campo etiqueta="Apellidos" value={form.apellidos} onChange={(v) => setForm({ ...form, apellidos: v })} />
              <Campo etiqueta="Teléfono" value={form.telefono} onChange={(v) => setForm({ ...form, telefono: v })} placeholder="70712345" />
              <Campo etiqueta="Correo (opcional)" type="email" value={form.correo} onChange={(v) => setForm({ ...form, correo: v })} />
              <label className="field">
                <span className="label">Provincia</span>
                <select className="select" value={form.provincia} onChange={(e) => setForm({ ...form, provincia: e.target.value })}>
                  <option value="">Seleccione…</option>
                  {PROVINCIAS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </label>
              <Campo etiqueta="Municipio" value={form.municipio} onChange={(v) => setForm({ ...form, municipio: v })} />
              <label className="field">
                <span className="label">Circunscripción</span>
                <select className="select" value={form.circunscripcion} onChange={(e) => setForm({ ...form, circunscripcion: e.target.value })}>
                  <option value="">—</option>
                  {CIRCUNSCRIPCIONES.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="form-grid">
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <span className="label">Domicilio</span>
                <input
                  className="input"
                  value={form.domicilioDireccion}
                  onChange={(e) => setForm({ ...form, domicilioDireccion: e.target.value })}
                  placeholder="Dirección o referencia"
                />
              </div>
              <Campo etiqueta="Latitud" value={form.domicilioLat} onChange={(v) => setForm({ ...form, domicilioLat: v })} placeholder="-17.3800" />
              <Campo etiqueta="Longitud" value={form.domicilioLon} onChange={(v) => setForm({ ...form, domicilioLon: v })} placeholder="-66.1500" />
              <div className="field" style={{ alignSelf: 'end' }}>
                <button type="button" className="btn btn-outline" onClick={() => setMostrarMapa(true)}>
                  Elegir en el mapa
                </button>
              </div>
            </div>

            <div className="form-grid">
              <label className="field">
                <span className="label">Buscar recinto asignado (opcional)</span>
                <input
                  className="input"
                  value={buscarRecinto}
                  onChange={(e) => setBuscarRecinto(e.target.value)}
                  placeholder="Nombre o código del recinto"
                />
              </label>
              <label className="field" style={{ gridColumn: 'span 2' }}>
                <span className="label">Recinto</span>
                <select
                  className="select"
                  value={form.recintoId}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      recintoId: e.target.value,
                      recintoEtiqueta: e.target.selectedOptions[0]?.text ?? '',
                    })
                  }
                >
                  <option value="">Sin recinto</option>
                  {form.recintoId && !recintos.some((r) => String(r.id) === form.recintoId) && (
                    <option value={form.recintoId}>{form.recintoEtiqueta}</option>
                  )}
                  {recintos.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.codigo} · {r.nombre}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <label className="field">
              <span className="label">Observaciones</span>
              <textarea
                className="textarea"
                rows={2}
                value={form.observaciones}
                onChange={(e) => setForm({ ...form, observaciones: e.target.value })}
              />
            </label>

            <div className="toolbar">
              <button
                className="btn btn-primary"
                onClick={() => void guardar()}
                disabled={guardando || form.ci.trim().length < 4 || form.nombres.trim().length < 2}
              >
                {guardando ? 'Guardando…' : 'Guardar'}
              </button>
              <button className="btn btn-outline" onClick={() => setForm(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </section>
      )}

      <section className="card fade-up" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2 className="card-title">Domicilios</h2>
            <div className="card-sub">
              {puntos.length} notarios con domicilio en el mapa. Color por estado:
              {Object.entries(COLOR_ESTADO).map(([k, c]) => (
                <span key={k} style={{ marginLeft: 10, whiteSpace: 'nowrap' }}>
                  <span
                    style={{
                      display: 'inline-block',
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      background: c,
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
            etiqueta="Mapa de domicilios de notarios"
            puntos={puntosMapa}
            onSeleccionar={esAdmin ? (id) => void abrirPorId(id) : undefined}
          />
        </div>
      </section>

      <section className="card fade-up" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2 className="card-title">Listado</h2>
            <div className="card-sub">{total} notarios con estos filtros.</div>
          </div>
        </div>
        <div className="card-body" style={{ paddingTop: 0 }}>
          <div className="toolbar">
            <input
              className="input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && filtrar()}
              placeholder="CI, nombre o teléfono…"
              aria-label="Buscar notario"
            />
            <select className="select" value={provincia} onChange={(e) => { setProvincia(e.target.value); setPagina(1); }} aria-label="Provincia">
              <option value="">Todas las provincias</option>
              {PROVINCIAS.map((p) => (
                <option key={p} value={p}>{p}</option>
              ))}
            </select>
            <select className="select" value={estado} onChange={(e) => { setEstado(e.target.value); setPagina(1); }} aria-label="Estado">
              <option value="">Todos los estados (sin bajas)</option>
              {Object.entries(ESTADOS).map(([k, v]) => (
                <option key={k} value={k}>{v}</option>
              ))}
            </select>
            <select className="select" value={conApp} onChange={(e) => { setConApp(e.target.value); setPagina(1); }} aria-label="App móvil">
              <option value="">Con y sin app</option>
              <option value="true">Con app vinculada</option>
              <option value="false">Sin app</option>
            </select>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <input type="checkbox" checked={sinDomicilio} onChange={(e) => { setSinDomicilio(e.target.checked); setPagina(1); }} />
              Sin domicilio
            </label>
            <button className="btn btn-primary" onClick={filtrar} disabled={cargando}>
              Buscar
            </button>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>CI</th>
                  <th>Notario</th>
                  <th>Teléfono</th>
                  <th>Territorio</th>
                  <th>Domicilio</th>
                  <th>Recinto</th>
                  <th>App</th>
                  <th>Estado</th>
                  {esAdmin && <th>Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((n) => (
                  <tr key={n.id}>
                    <td className="tabular">{n.ci}</td>
                    <td><strong>{n.apellidos} {n.nombres}</strong></td>
                    <td>{n.telefono ?? '—'}</td>
                    <td>{[n.municipio, n.provincia].filter(Boolean).join(' · ') || '—'}</td>
                    <td>
                      {n.domicilio_lat != null ? (
                        <span title={n.domicilio_direccion ?? ''}>{n.domicilio_direccion || 'En mapa'}</span>
                      ) : (
                        <span className="badge badge-danger">Falta</span>
                      )}
                    </td>
                    <td>{n.recinto_nombre ?? '—'}</td>
                    <td>
                      {n.app_vinculada ? (
                        <span className="badge badge-ok">Sí</span>
                      ) : n.codigo_vigente && (n.activacion_intentos ?? 0) >= MAX_INTENTOS_ACTIVACION ? (
                        <span className="badge badge-danger" title="Demasiados intentos fallidos: emita otro código">Código bloqueado</span>
                      ) : n.codigo_vigente ? (
                        <span className="badge badge-warn" title="El notario aún no activó su celular">Código emitido</span>
                      ) : (
                        <span className="badge badge-info">No</span>
                      )}
                    </td>
                    <td><span className={`badge ${CLASE_ESTADO[n.estado] ?? 'badge-info'}`}>{ESTADOS[n.estado] ?? n.estado}</span></td>
                    {esAdmin && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn btn-outline btn-sm" onClick={() => abrirFormulario(n)}>
                          Editar
                        </button>{' '}
                        {!n.app_vinculada && n.estado !== 'baja' && (
                          <button className="btn btn-outline btn-sm" onClick={() => void emitirCodigo(n)}>
                            Código
                          </button>
                        )}{' '}
                        {n.app_vinculada && (
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() =>
                              void accion(n, '/desvincular-app', 'POST',
                                `¿Desvincular el teléfono de ${n.nombres}? Para registrar otro necesitará un código de activación nuevo.`,
                                'Teléfono desvinculado.')
                            }
                          >
                            Desvincular app
                          </button>
                        )}{' '}
                        {n.estado !== 'baja' && (
                          <button
                            className="btn btn-outline btn-sm"
                            onClick={() =>
                              void accion(n, '', 'DELETE',
                                `¿Dar de baja a ${n.nombres} ${n.apellidos}? Su historial se conserva.`,
                                'Notario dado de baja.')
                            }
                          >
                            Dar de baja
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {items.length === 0 && (
                  <tr>
                    <td colSpan={esAdmin ? 9 : 8} className="empty">
                      {cargando ? 'Cargando…' : 'No hay notarios con estos filtros.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="toolbar" style={{ justifyContent: 'space-between', marginTop: 12 }}>
            <span className="tabular">
              Página {pagina} de {paginas}
            </span>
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

      {esAdmin && (
        <section className="card fade-up" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div>
              <h2 className="card-title">Importación masiva</h2>
              <div className="card-sub">
                Archivo CSV (desde Excel: «Guardar como → CSV»). Si el CI ya existe,
                se actualizan solo las columnas que traen dato. Columnas:
                ci, nombres, apellidos, telefono, correo, direccion, latitud,
                longitud, provincia, municipio, circunscripcion, recinto_id.
              </div>
            </div>
            <span className="badge badge-warn">Solo administrador</span>
          </div>
          <div className="card-body stack">
            <div className="toolbar">
              <input
                ref={archivoRef}
                className="file-input"
                type="file"
                accept=".csv,text/csv"
                disabled={importando}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importar(f);
                }}
                aria-label="Archivo CSV de notarios"
              />
              <button type="button" className="btn btn-outline" onClick={descargarPlantilla}>
                Descargar plantilla
              </button>
              {importando && <span className="spinner spinner--dark" />}
            </div>

            {reporte && (
              <div className={`alert ${reporte.errores.length ? 'alert-danger' : 'alert-ok'}`}>
                {reporte.creados} nuevos · {reporte.actualizados} actualizados ·{' '}
                {reporte.errores.length} filas con error
                {reporte.ignoradas.length > 0 && (
                  <> · columnas ignoradas: {reporte.ignoradas.join(', ')}</>
                )}
              </div>
            )}
            {reporte && reporte.errores.length > 0 && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Fila</th>
                      <th>CI</th>
                      <th>Error</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reporte.errores.map((e) => (
                      <tr key={e.fila}>
                        <td className="tabular">{e.fila}</td>
                        <td>{e.ci ?? '—'}</td>
                        <td>{e.mensaje}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      {mostrarMapa && form && (
        <UbicacionPicker
          lat={form.domicilioLat ? Number(form.domicilioLat) : null}
          lng={form.domicilioLon ? Number(form.domicilioLon) : null}
          onClose={() => setMostrarMapa(false)}
          onSeleccionar={(lat, lng, direccion) => {
            setForm((f) =>
              f && {
                ...f,
                domicilioLat: lat.toFixed(7),
                domicilioLon: lng.toFixed(7),
                domicilioDireccion: f.domicilioDireccion.trim() ? f.domicilioDireccion : direccion.slice(0, 200),
              },
            );
            setMostrarMapa(false);
          }}
        />
      )}
    </AppShell>
  );
}
