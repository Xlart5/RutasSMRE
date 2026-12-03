import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import AppShell from '../components/AppShell';
import { apiFetch } from '../lib/api';
import { claims } from '../lib/auth';
import { type ConfigCarga, coincide, estimarMaletas } from '../lib/capacidad';
import { leerCsv, normalizar } from '../lib/csv';
import { useRequireAuth } from '../lib/useRequireAuth';

type Tipo = 'auto' | 'vagoneta' | 'camioneta' | 'minibus' | 'micro' | 'bus';

type Capacidad = { maletas: number; porVolumen: number; porPeso: number | null; cabeMaleta: boolean; manual: boolean };

type Modelo = {
  id: string;
  marca: string;
  modelo: string;
  tipo: Tipo;
  anio_desde: number | null;
  anio_hasta: number | null;
  largo_mm: number | null;
  ancho_mm: number | null;
  alto_mm: number | null;
  carga_largo_cm: number | null;
  carga_ancho_cm: number | null;
  carga_alto_cm: number | null;
  volumen_carga_l: number;
  asientos: number;
  carga_max_kg: number | null;
  verificado: boolean;
  fuente: string | null;
  vehiculos: number;
  capacidad: Capacidad;
};

type Vehiculo = {
  id: string;
  placa: string;
  modelo_id: string | null;
  tipo: Tipo;
  marca: string;
  modelo: string;
  anio: number | null;
  color: string | null;
  propietario: string | null;
  chofer_nombre: string | null;
  chofer_ci: string | null;
  chofer_telefono: string | null;
  chofer_licencia: string | null;
  asientos: number;
  volumen_carga_l: number;
  carga_max_kg: number | null;
  carga_largo_cm: number | null;
  carga_ancho_cm: number | null;
  carga_alto_cm: number | null;
  capacidad_maletas: number | null;
  estado: string;
  cdl_id: string | null;
  cdl_nombre: string | null;
  observaciones: string | null;
  modelo_verificado: boolean | null;
  capacidad: Capacidad;
};

const TIPOS: Record<Tipo, string> = {
  auto: 'Auto',
  vagoneta: 'Vagoneta',
  camioneta: 'Camioneta',
  minibus: 'Minibús',
  micro: 'Micro',
  bus: 'Bus',
};
const ESTADOS: Record<string, { texto: string; clase: string }> = {
  disponible: { texto: 'Disponible', clase: 'badge-ok' },
  asignado: { texto: 'Asignado', clase: 'badge-gold' },
  en_ruta: { texto: 'En ruta', clase: 'badge-blue' },
  finalizado: { texto: 'Finalizado', clase: 'badge-info' },
  fuera_de_servicio: { texto: 'Fuera de servicio', clase: 'badge-danger' },
};
const POR_PAGINA = 50;

type Formulario = {
  id: string | null;
  placa: string;
  modeloId: string | null;
  modeloTexto: string;
  tipo: string;
  marca: string;
  modelo: string;
  anio: string;
  color: string;
  propietario: string;
  choferNombre: string;
  choferCi: string;
  choferTelefono: string;
  choferLicencia: string;
  asientos: string;
  volumenCargaL: string;
  cargaMaxKg: string;
  cargaLargoCm: string;
  cargaAnchoCm: string;
  cargaAltoCm: string;
  capacidadMaletas: string;
  cdlId: string;
  observaciones: string;
};

const VACIO: Formulario = {
  id: null, placa: '', modeloId: null, modeloTexto: '', tipo: '', marca: '', modelo: '', anio: '', color: '',
  propietario: '', choferNombre: '', choferCi: '', choferTelefono: '', choferLicencia: '', asientos: '',
  volumenCargaL: '', cargaMaxKg: '', cargaLargoCm: '', cargaAnchoCm: '', cargaAltoCm: '', capacidadMaletas: '',
  cdlId: '', observaciones: '',
};

const PLANTILLA =
  'placa;modelo;anio;color;propietario;chofer;chofer_ci;telefono;licencia;cdl;capacidad_maletas\n' +
  '1234ABC;Toyota Hiace Commuter (H200);2015;Blanco;Cooperativa 1 de Mayo;Juan Pérez;4455667;70012345;B-123456;CDL-CBB-01;\n';

const s = (v: unknown) => (v == null ? '' : String(v));
const n = (v: string) => (v.trim() === '' ? null : Number(v));

const mensajeError = async (r: Response, porDefecto: string) => {
  try {
    const j = await r.json();
    return Array.isArray(j?.message) ? j.message.join(' · ') : j?.message ?? porDefecto;
  } catch {
    return porDefecto;
  }
};

function Kpi({ etiqueta, valor, color }: { etiqueta: string; valor?: number | string; color: string }) {
  return (
    <div className="kpi">
      <div className="kpi-label">{etiqueta}</div>
      <div className="kpi-value" style={{ color }}>{valor ?? 0}</div>
    </div>
  );
}

function Campo({ etiqueta, value, onChange, placeholder, type = 'text', ancho }: {
  etiqueta: string; value: string; onChange: (v: string) => void; placeholder?: string; type?: string; ancho?: number;
}) {
  return (
    <label className="field" style={ancho ? { maxWidth: ancho } : undefined}>
      <span className="label">{etiqueta}</span>
      <input className="input" type={type} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} />
    </label>
  );
}

/** Buscador de modelos con autocompletado (búsqueda difusa sobre el catálogo). */
function BuscadorModelo({ modelos, texto, onTexto, onElegir }: {
  modelos: Modelo[]; texto: string; onTexto: (t: string) => void; onElegir: (m: Modelo) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [activo, setActivo] = useState(0);
  const opciones = useMemo(
    () =>
      modelos
        .map((m) => ({ m, p: coincide(`${m.marca} ${m.modelo} ${TIPOS[m.tipo]}`, texto) }))
        .filter((x) => x.p > 0)
        .sort((a, b) => b.p - a.p)
        .slice(0, 8)
        .map((x) => x.m),
    [modelos, texto],
  );
  const elegir = (m: Modelo) => {
    onElegir(m);
    setAbierto(false);
  };
  return (
    <div className="field" style={{ position: 'relative', gridColumn: 'span 2' }}>
      <span className="label">Modelo (escriba para buscar)</span>
      <input
        className="input"
        value={texto}
        placeholder="Ej. hiace, coaster, hilux…"
        role="combobox"
        aria-expanded={abierto}
        aria-controls="lista-modelos"
        aria-autocomplete="list"
        onChange={(e) => { onTexto(e.target.value); setAbierto(true); setActivo(0); }}
        onFocus={() => setAbierto(true)}
        onBlur={() => window.setTimeout(() => setAbierto(false), 150)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActivo((a) => Math.min(a + 1, opciones.length - 1)); }
          if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(a - 1, 0)); }
          if (e.key === 'Enter' && abierto && opciones[activo]) { e.preventDefault(); elegir(opciones[activo]); }
          if (e.key === 'Escape') setAbierto(false);
        }}
      />
      {abierto && opciones.length > 0 && (
        <ul
          id="lista-modelos"
          role="listbox"
          style={{
            position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, margin: '4px 0 0', padding: 4,
            listStyle: 'none', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 10,
            boxShadow: '0 12px 28px rgba(0,0,0,.25)', maxHeight: 320, overflowY: 'auto',
          }}
        >
          {opciones.map((m, i) => (
            <li
              key={m.id}
              role="option"
              aria-selected={i === activo}
              onMouseDown={(e) => { e.preventDefault(); elegir(m); }}
              onMouseEnter={() => setActivo(i)}
              style={{
                padding: '8px 10px', borderRadius: 8, cursor: 'pointer',
                background: i === activo ? 'var(--surface-3)' : 'transparent',
              }}
            >
              <strong>{m.marca} {m.modelo}</strong>{' '}
              <span className="badge badge-info">{TIPOS[m.tipo]}</span>
              <div style={{ fontSize: 12, opacity: 0.8 }}>
                {m.asientos} pasajeros · {m.volumen_carga_l} L de carga · ~{m.capacidad.maletas} maletas
                {!m.verificado && ' · medidas por verificar'}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/**
 * UGLE · parque vehicular: registro uno por uno (el modelo rellena las
 * medidas), importación masiva y catálogo de modelos.
 */
export default function UglePage() {
  const autorizado = useRequireAuth();
  const esAdmin = (claims()?.realm_access?.roles || []).includes('admin');

  const [modelos, setModelos] = useState<Modelo[]>([]);
  const [resumen, setResumen] = useState<{ total: number; porTipo: Record<string, number>; asientos: number; capacidadMaletas: number; config: ConfigCarga } | null>(null);
  const [items, setItems] = useState<Vehiculo[]>([]);
  const [total, setTotal] = useState(0);
  const [pagina, setPagina] = useState(1);
  const [q, setQ] = useState('');
  const [tipo, setTipo] = useState('');
  const [estado, setEstado] = useState('');
  const [cdls, setCdls] = useState<Array<{ id: string; codigo: string; nombre: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [form, setForm] = useState<Formulario>({ ...VACIO });
  const [guardando, setGuardando] = useState(false);
  const [reporte, setReporte] = useState<{ creados: number; errores: Array<{ fila: number; placa?: string; mensaje: string }> } | null>(null);
  const [modeloEdit, setModeloEdit] = useState<Partial<Modelo> | null>(null);
  const formRef = useRef<HTMLElement>(null);
  const archivoRef = useRef<HTMLInputElement>(null);

  const cargarLista = useCallback(async () => {
    setError(null);
    const p = new URLSearchParams({ page: String(pagina), limit: String(POR_PAGINA) });
    if (q.trim()) p.set('q', q.trim());
    if (tipo) p.set('tipo', tipo);
    if (estado) p.set('estado', estado);
    const r = await apiFetch(`/ugle/vehiculos?${p}`);
    if (!r.ok) {
      setError(await mensajeError(r, 'No se pudo cargar el parque vehicular'));
      return;
    }
    const j = await r.json();
    setItems(j.items);
    setTotal(j.total);
  }, [pagina, q, tipo, estado]);

  const cargarGeneral = useCallback(async () => {
    const [rm, rr, rc] = await Promise.all([apiFetch('/ugle/modelos'), apiFetch('/ugle/resumen'), apiFetch('/maletas/cdl')]);
    if (rm.ok) setModelos(await rm.json());
    if (rr.ok) setResumen(await rr.json());
    if (rc.ok) setCdls(await rc.json());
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

  const elegirModelo = (m: Modelo) =>
    setForm((f) => ({
      ...f,
      modeloId: m.id,
      modeloTexto: `${m.marca} ${m.modelo}`,
      tipo: m.tipo,
      marca: m.marca,
      modelo: m.modelo,
      asientos: s(m.asientos),
      volumenCargaL: s(m.volumen_carga_l),
      cargaMaxKg: s(m.carga_max_kg),
      cargaLargoCm: s(m.carga_largo_cm),
      cargaAnchoCm: s(m.carga_ancho_cm),
      cargaAltoCm: s(m.carga_alto_cm),
    }));

  const editar = (v: Vehiculo) => {
    setAviso(null);
    setForm({
      id: v.id, placa: v.placa, modeloId: v.modelo_id, modeloTexto: `${v.marca} ${v.modelo}`, tipo: v.tipo,
      marca: v.marca, modelo: v.modelo, anio: s(v.anio), color: s(v.color), propietario: s(v.propietario),
      choferNombre: s(v.chofer_nombre), choferCi: s(v.chofer_ci), choferTelefono: s(v.chofer_telefono),
      choferLicencia: s(v.chofer_licencia), asientos: s(v.asientos), volumenCargaL: s(v.volumen_carga_l),
      cargaMaxKg: s(v.carga_max_kg), cargaLargoCm: s(v.carga_largo_cm), cargaAnchoCm: s(v.carga_ancho_cm),
      cargaAltoCm: s(v.carga_alto_cm), capacidadMaletas: s(v.capacidad_maletas), cdlId: s(v.cdl_id),
      observaciones: s(v.observaciones),
    });
    window.setTimeout(() => formRef.current?.scrollIntoView({ behavior: 'smooth' }), 50);
  };

  const estimacion = resumen?.config
    ? estimarMaletas(
        {
          asientos: n(form.asientos) ?? undefined,
          volumen: n(form.volumenCargaL) ?? undefined,
          cargaMax: n(form.cargaMaxKg) ?? undefined,
          dims: [n(form.cargaLargoCm) ?? undefined, n(form.cargaAnchoCm) ?? undefined, n(form.cargaAltoCm) ?? undefined],
        },
        resumen.config,
      )
    : null;

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    setAviso(null);
    const cuerpo: Record<string, unknown> = {
      placa: form.placa,
      modeloId: form.modeloId ? Number(form.modeloId) : undefined,
      tipo: form.tipo || undefined,
      marca: form.marca || undefined,
      modelo: form.modelo || undefined,
      anio: n(form.anio),
      color: form.color,
      propietario: form.propietario,
      choferNombre: form.choferNombre,
      choferCi: form.choferCi,
      choferTelefono: form.choferTelefono,
      choferLicencia: form.choferLicencia,
      asientos: n(form.asientos) ?? undefined,
      volumenCargaL: n(form.volumenCargaL) ?? undefined,
      cargaMaxKg: n(form.cargaMaxKg),
      cargaLargoCm: n(form.cargaLargoCm),
      cargaAnchoCm: n(form.cargaAnchoCm),
      cargaAltoCm: n(form.cargaAltoCm),
      capacidadMaletas: n(form.capacidadMaletas),
      cdlId: n(form.cdlId),
      observaciones: form.observaciones,
    };
    if (!form.id) for (const k of Object.keys(cuerpo)) if (cuerpo[k] === null || cuerpo[k] === '') delete cuerpo[k];
    try {
      const r = await apiFetch(form.id ? `/ugle/vehiculos/${form.id}` : '/ugle/vehiculos', {
        method: form.id ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
      });
      if (!r.ok) throw new Error(await mensajeError(r, 'No se pudo guardar'));
      const v: Vehiculo = await r.json();
      setAviso(`${form.id ? 'Actualizado' : 'Registrado'}: ${v.placa} · ${v.marca} ${v.modelo} · ${v.asientos} pasajeros · ${v.capacidad.maletas} maletas.`);
      // Para el registro uno por uno: se limpia todo menos el CDL.
      setForm({ ...VACIO, cdlId: form.cdlId });
      recargar();
    } catch (e: any) {
      setError(e?.message ?? 'Error al guardar');
    } finally {
      setGuardando(false);
    }
  };

  const darDeBaja = async (v: Vehiculo) => {
    if (!window.confirm(`¿Dar de baja ${v.placa}? Quedará fuera de servicio y no entrará en las rutas.`)) return;
    const r = await apiFetch(`/ugle/vehiculos/${v.id}`, { method: 'DELETE' });
    if (!r.ok) setError(await mensajeError(r, 'No se pudo dar de baja'));
    else {
      setAviso(`${v.placa} dado de baja.`);
      recargar();
    }
  };

  const importar = async (archivo: File) => {
    setReporte(null);
    setError(null);
    const [encabezado, ...resto] = leerCsv(await archivo.text());
    const claves = (encabezado ?? []).map((h) => normalizar(h).replace(/[^a-z]/g, ''));
    const mapa: Record<string, string> = {
      placa: 'placa', modelo: 'modelo', anio: 'anio', ano: 'anio', color: 'color', propietario: 'propietario',
      chofer: 'chofer', choferci: 'chofer_ci', ci: 'chofer_ci', telefono: 'telefono', celular: 'telefono',
      licencia: 'licencia', cdl: 'cdl', capacidadmaletas: 'capacidad_maletas', maletas: 'capacidad_maletas',
    };
    const filas = resto.map((c) => {
      const o: Record<string, string> = {};
      claves.forEach((k, i) => { if (mapa[k] && c[i]?.trim()) o[mapa[k]] = c[i].trim(); });
      return o;
    });
    const acumulado = { creados: 0, errores: [] as Array<{ fila: number; placa?: string; mensaje: string }> };
    for (let i = 0; i < filas.length; i += 500) {
      const r = await apiFetch('/ugle/vehiculos/importar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filas: filas.slice(i, i + 500), filaInicial: i + 2 }),
      });
      if (!r.ok) {
        setError(await mensajeError(r, 'No se pudo importar'));
        return;
      }
      const j = await r.json();
      acumulado.creados += j.creados;
      acumulado.errores.push(...j.errores);
    }
    setReporte(acumulado);
    recargar();
    if (archivoRef.current) archivoRef.current.value = '';
  };

  const descargarPlantilla = () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF' + PLANTILLA], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla_vehiculos.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const guardarModelo = async () => {
    if (!modeloEdit) return;
    setError(null);
    const num = (v: unknown) => (v === '' || v == null ? undefined : Number(v));
    const cuerpo = {
      marca: modeloEdit.marca, modelo: modeloEdit.modelo, tipo: modeloEdit.tipo,
      asientos: num(modeloEdit.asientos), volumenCargaL: num(modeloEdit.volumen_carga_l), cargaMaxKg: num(modeloEdit.carga_max_kg),
      cargaLargoCm: num(modeloEdit.carga_largo_cm), cargaAnchoCm: num(modeloEdit.carga_ancho_cm), cargaAltoCm: num(modeloEdit.carga_alto_cm),
      verificado: !!modeloEdit.verificado,
    };
    const r = await apiFetch(modeloEdit.id ? `/ugle/modelos/${modeloEdit.id}` : '/ugle/modelos', {
      method: modeloEdit.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    });
    if (!r.ok) {
      setError(await mensajeError(r, 'No se pudo guardar el modelo'));
      return;
    }
    setAviso(`Modelo ${cuerpo.marca} ${cuerpo.modelo} guardado.`);
    setModeloEdit(null);
    void cargarGeneral();
  };

  if (!autorizado) return null;
  const paginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const set = (k: keyof Formulario) => (v: string) => setForm((f) => ({ ...f, [k]: v }));

  return (
    <AppShell>
      <div className="page-head">
        <div>
          <div className="eyebrow">Flujo electoral · Paso 4</div>
          <h1 className="page-title">UGLE · Vehículos</h1>
          <p className="page-sub">
            Parque vehicular asignado por la UGLE. Al elegir el modelo se completan
            los pasajeros y el espacio de carga; con eso se estima cuántas maletas
            entran en cada vehículo.
          </p>
        </div>
        <div className="page-actions">
          <button className="btn btn-outline" onClick={recargar}>Actualizar</button>
        </div>
      </div>

      {error && <div className="alert alert-danger">{error}</div>}
      {aviso && <div className="alert alert-ok">{aviso}</div>}

      <section className="kpi-grid" aria-label="Indicadores del parque vehicular">
        <Kpi etiqueta="Vehículos" valor={resumen?.total} color="var(--navy-600)" />
        <Kpi etiqueta="Asientos" valor={resumen?.asientos} color="var(--blue-600)" />
        <Kpi etiqueta="Maletas (carga)" valor={resumen?.capacidadMaletas} color="var(--ok-600)" />
        {(Object.keys(TIPOS) as Tipo[]).map((t) => (
          <Kpi key={t} etiqueta={TIPOS[t]} valor={resumen?.porTipo?.[t] ?? 0} color="var(--gold-600)" />
        ))}
      </section>

      {esAdmin && (
        <section ref={formRef} className="card fade-up" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div>
              <h2 className="card-title">{form.id ? `Editar ${form.placa}` : 'Registrar vehículo'}</h2>
              <div className="card-sub">Uno por uno: placa, modelo y chofer. El CDL se conserva para el siguiente registro.</div>
            </div>
            {form.id && <button className="btn btn-outline btn-sm" onClick={() => setForm({ ...VACIO, cdlId: form.cdlId })}>Nuevo</button>}
          </div>
          <div className="card-body stack">
            <div className="form-grid">
              <Campo etiqueta="Placa" value={form.placa} onChange={(v) => set('placa')(v.toUpperCase())} placeholder="1234ABC" />
              <BuscadorModelo
                modelos={modelos}
                texto={form.modeloTexto}
                onTexto={(t) => setForm((f) => ({ ...f, modeloTexto: t, modeloId: null }))}
                onElegir={elegirModelo}
              />
              <Campo etiqueta="Año" value={form.anio} onChange={set('anio')} type="number" />
              <Campo etiqueta="Color" value={form.color} onChange={set('color')} />
              <Campo etiqueta="Propietario / cooperativa" value={form.propietario} onChange={set('propietario')} />
              <label className="field">
                <span className="label">CDL de salida</span>
                <select className="select" value={form.cdlId} onChange={(e) => set('cdlId')(e.target.value)}>
                  <option value="">—</option>
                  {cdls.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </label>
            </div>
            <div className="form-grid">
              <Campo etiqueta="Chofer" value={form.choferNombre} onChange={set('choferNombre')} />
              <Campo etiqueta="CI del chofer" value={form.choferCi} onChange={set('choferCi')} />
              <Campo etiqueta="Teléfono del chofer" value={form.choferTelefono} onChange={set('choferTelefono')} />
              <Campo etiqueta="Licencia" value={form.choferLicencia} onChange={set('choferLicencia')} />
            </div>

            {!form.modeloId && form.modeloTexto.trim() && (
              <div className="alert alert-info">
                <span>
                  El modelo no está elegido del catálogo. Elíjalo de la lista o complete tipo, marca, modelo,
                  pasajeros y carga a mano.
                </span>
              </div>
            )}
            {!form.modeloId && (
              <div className="form-grid">
                <label className="field">
                  <span className="label">Tipo</span>
                  <select className="select" value={form.tipo} onChange={(e) => set('tipo')(e.target.value)}>
                    <option value="">—</option>
                    {(Object.keys(TIPOS) as Tipo[]).map((t) => <option key={t} value={t}>{TIPOS[t]}</option>)}
                  </select>
                </label>
                <Campo etiqueta="Marca" value={form.marca} onChange={set('marca')} />
                <Campo etiqueta="Modelo" value={form.modelo} onChange={set('modelo')} />
              </div>
            )}

            <div className="form-grid">
              <Campo etiqueta="Pasajeros (sin chofer)" value={form.asientos} onChange={set('asientos')} type="number" />
              <Campo etiqueta="Espacio de carga (L)" value={form.volumenCargaL} onChange={set('volumenCargaL')} type="number" />
              <Campo etiqueta="Carga útil (kg)" value={form.cargaMaxKg} onChange={set('cargaMaxKg')} type="number" />
              <Campo etiqueta="Carga: largo (cm)" value={form.cargaLargoCm} onChange={set('cargaLargoCm')} type="number" />
              <Campo etiqueta="Carga: ancho (cm)" value={form.cargaAnchoCm} onChange={set('cargaAnchoCm')} type="number" />
              <Campo etiqueta="Carga: alto (cm)" value={form.cargaAltoCm} onChange={set('cargaAltoCm')} type="number" />
              <Campo etiqueta="Maletas (si la UGLE lo midió)" value={form.capacidadMaletas} onChange={set('capacidadMaletas')} type="number" placeholder="Estimar" />
            </div>

            {estimacion && (form.volumenCargaL || form.capacidadMaletas) && (
              <div className={`alert ${estimacion.cabe ? 'alert-ok' : 'alert-danger'}`}>
                <span>
                  {form.capacidadMaletas
                    ? `Capacidad registrada: ${form.capacidadMaletas} maletas (estimada: ${estimacion.maletas}).`
                    : estimacion.cabe
                      ? `Capacidad estimada: ${estimacion.maletas} maletas en el espacio de carga` +
                        (estimacion.porPeso != null && estimacion.porPeso < estimacion.maletas
                          ? `. Ojo: con todos los asientos ocupados, el peso solo permite ${estimacion.porPeso}.`
                          : '.')
                      : 'Una maleta no cabe en el espacio de carga indicado: revise las medidas.'}
                </span>
              </div>
            )}

            <div className="toolbar">
              <button className="btn btn-primary" onClick={() => void guardar()} disabled={guardando || form.placa.trim().length < 6}>
                {guardando ? 'Guardando…' : form.id ? 'Guardar cambios' : 'Registrar vehículo'}
              </button>
              {form.id && <button className="btn btn-outline" onClick={() => setForm({ ...VACIO, cdlId: form.cdlId })}>Cancelar</button>}
            </div>
          </div>
        </section>
      )}

      <section className="card fade-up" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2 className="card-title">Parque vehicular</h2>
            <div className="card-sub">{total} vehículos con estos filtros.</div>
          </div>
        </div>
        <div className="card-body" style={{ paddingTop: 0 }}>
          <div className="toolbar">
            <input
              className="input"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && (pagina !== 1 ? setPagina(1) : void cargarLista())}
              placeholder="Placa, modelo, chofer o propietario…"
              aria-label="Buscar vehículo"
            />
            <select className="select" value={tipo} onChange={(e) => { setTipo(e.target.value); setPagina(1); }} aria-label="Tipo">
              <option value="">Todos los tipos</option>
              {(Object.keys(TIPOS) as Tipo[]).map((t) => <option key={t} value={t}>{TIPOS[t]}</option>)}
            </select>
            <select className="select" value={estado} onChange={(e) => { setEstado(e.target.value); setPagina(1); }} aria-label="Estado">
              <option value="">Activos</option>
              {Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v.texto}</option>)}
            </select>
            <button className="btn btn-primary" onClick={() => void cargarLista()}>Buscar</button>
          </div>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Placa</th>
                  <th>Vehículo</th>
                  <th>Chofer</th>
                  <th>Pasajeros</th>
                  <th>Maletas</th>
                  <th>CDL</th>
                  <th>Estado</th>
                  {esAdmin && <th>Acciones</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((v) => (
                  <tr key={v.id}>
                    <td className="tabular"><strong>{v.placa}</strong></td>
                    <td>
                      {v.marca} {v.modelo}{v.anio ? ` (${v.anio})` : ''}
                      <div><span className="badge badge-info">{TIPOS[v.tipo]}</span>{v.color ? ` ${v.color}` : ''}</div>
                    </td>
                    <td>{v.chofer_nombre ?? '—'}{v.chofer_telefono && <div className="tabular" style={{ fontSize: 12 }}>{v.chofer_telefono}</div>}</td>
                    <td>{v.asientos}</td>
                    <td>
                      <strong>{v.capacidad.maletas}</strong>
                      {v.capacidad.manual ? (
                        <span className="badge badge-blue" style={{ marginLeft: 6 }}>medida</span>
                      ) : v.modelo_verificado === false ? (
                        <span className="badge badge-warn" style={{ marginLeft: 6 }} title="Las medidas del catálogo no están verificadas">estimada</span>
                      ) : null}
                    </td>
                    <td>{v.cdl_nombre ?? '—'}</td>
                    <td><span className={`badge ${ESTADOS[v.estado]?.clase ?? 'badge-info'}`}>{ESTADOS[v.estado]?.texto ?? v.estado}</span></td>
                    {esAdmin && (
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="btn btn-outline btn-sm" onClick={() => editar(v)}>Editar</button>{' '}
                        {v.estado !== 'fuera_de_servicio' && (
                          <button className="btn btn-outline btn-sm" onClick={() => void darDeBaja(v)}>Dar de baja</button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
                {items.length === 0 && (
                  <tr><td colSpan={esAdmin ? 8 : 7} className="empty">Todavía no hay vehículos con estos filtros.</td></tr>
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

      {esAdmin && (
        <section className="card fade-up" style={{ marginTop: 16 }}>
          <div className="card-head">
            <div>
              <h2 className="card-title">Importación masiva</h2>
              <div className="card-sub">
                CSV desde Excel. El modelo se busca en el catálogo por su nombre (p. ej. «Toyota Coaster» o «hiace h300»).
              </div>
            </div>
          </div>
          <div className="card-body stack">
            <div className="toolbar">
              <input ref={archivoRef} className="file-input" type="file" accept=".csv,text/csv"
                onChange={(e) => { const f = e.target.files?.[0]; if (f) void importar(f); }} aria-label="Archivo CSV de vehículos" />
              <button className="btn btn-outline" onClick={descargarPlantilla}>Descargar plantilla</button>
            </div>
            {reporte && (
              <div className={`alert ${reporte.errores.length ? 'alert-danger' : 'alert-ok'}`}>
                <span>{reporte.creados} vehículos registrados · {reporte.errores.length} filas con error</span>
              </div>
            )}
            {reporte && reporte.errores.length > 0 && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead><tr><th>Fila</th><th>Placa</th><th>Error</th></tr></thead>
                  <tbody>
                    {reporte.errores.map((e) => (
                      <tr key={e.fila}><td>{e.fila}</td><td>{e.placa ?? '—'}</td><td>{e.mensaje}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="card fade-up" style={{ marginTop: 16 }}>
        <div className="card-head">
          <div>
            <h2 className="card-title">Catálogo de modelos</h2>
            <div className="card-sub">
              {modelos.length} modelos. Las medidas son de referencia (fichas de fabricante, aproximadas): márquelas como
              verificadas cuando la UGLE las confirme.
            </div>
          </div>
          {esAdmin && !modeloEdit && (
            <button className="btn btn-outline btn-sm" onClick={() => setModeloEdit({ tipo: 'minibus', verificado: false })}>Agregar modelo</button>
          )}
        </div>
        <div className="card-body stack" style={{ paddingTop: 0 }}>
          {modeloEdit && (
            <div className="stack" style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 12 }}>
              <div className="form-grid">
                <Campo etiqueta="Marca" value={s(modeloEdit.marca)} onChange={(v) => setModeloEdit({ ...modeloEdit, marca: v })} />
                <Campo etiqueta="Modelo" value={s(modeloEdit.modelo)} onChange={(v) => setModeloEdit({ ...modeloEdit, modelo: v })} />
                <label className="field">
                  <span className="label">Tipo</span>
                  <select className="select" value={modeloEdit.tipo} onChange={(e) => setModeloEdit({ ...modeloEdit, tipo: e.target.value as Tipo })}>
                    {(Object.keys(TIPOS) as Tipo[]).map((t) => <option key={t} value={t}>{TIPOS[t]}</option>)}
                  </select>
                </label>
                <Campo etiqueta="Pasajeros" type="number" value={s(modeloEdit.asientos)} onChange={(v) => setModeloEdit({ ...modeloEdit, asientos: v as any })} />
                <Campo etiqueta="Carga (L)" type="number" value={s(modeloEdit.volumen_carga_l)} onChange={(v) => setModeloEdit({ ...modeloEdit, volumen_carga_l: v as any })} />
                <Campo etiqueta="Carga útil (kg)" type="number" value={s(modeloEdit.carga_max_kg)} onChange={(v) => setModeloEdit({ ...modeloEdit, carga_max_kg: v as any })} />
                <Campo etiqueta="Largo carga (cm)" type="number" value={s(modeloEdit.carga_largo_cm)} onChange={(v) => setModeloEdit({ ...modeloEdit, carga_largo_cm: v as any })} />
                <Campo etiqueta="Ancho carga (cm)" type="number" value={s(modeloEdit.carga_ancho_cm)} onChange={(v) => setModeloEdit({ ...modeloEdit, carga_ancho_cm: v as any })} />
                <Campo etiqueta="Alto carga (cm)" type="number" value={s(modeloEdit.carga_alto_cm)} onChange={(v) => setModeloEdit({ ...modeloEdit, carga_alto_cm: v as any })} />
              </div>
              <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <input type="checkbox" checked={!!modeloEdit.verificado} onChange={(e) => setModeloEdit({ ...modeloEdit, verificado: e.target.checked })} />
                Medidas verificadas por la UGLE
              </label>
              <div className="toolbar">
                <button className="btn btn-primary" onClick={() => void guardarModelo()}>Guardar modelo</button>
                <button className="btn btn-outline" onClick={() => setModeloEdit(null)}>Cancelar</button>
              </div>
            </div>
          )}
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr><th>Modelo</th><th>Tipo</th><th>Pasajeros</th><th>Carga</th><th>Maletas</th><th>Medidas</th><th>En uso</th>{esAdmin && <th />}</tr>
              </thead>
              <tbody>
                {modelos.map((m) => (
                  <tr key={m.id}>
                    <td><strong>{m.marca} {m.modelo}</strong>{m.anio_desde && <div style={{ fontSize: 12 }}>desde {m.anio_desde}</div>}</td>
                    <td>{TIPOS[m.tipo]}</td>
                    <td>{m.asientos}</td>
                    <td className="tabular">{m.volumen_carga_l} L{m.carga_max_kg ? ` · ${m.carga_max_kg} kg` : ''}</td>
                    <td>{m.capacidad.maletas}</td>
                    <td>{m.verificado ? <span className="badge badge-ok">Verificadas</span> : <span className="badge badge-warn">Por verificar</span>}</td>
                    <td>{m.vehiculos}</td>
                    {esAdmin && <td><button className="btn btn-outline btn-sm" onClick={() => setModeloEdit(m)}>Editar</button></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
