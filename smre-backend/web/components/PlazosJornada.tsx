import { useCallback, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';
import { TIPO_ALERTA } from '../lib/alertas';

type Plazos = {
  limiteLlegada: string | null;
  limiteRetorno: string | null;
  toleranciaSalidaMin: number;
  margenRiesgoMin: number;
  actualizadoPor: string | null;
  actualizadoEn: string | null;
  alertasAbiertas: Record<string, number>;
};

const TIPOS = ['salida_atrasada', 'llegada_en_riesgo', 'material_sin_llegar', 'retorno_atrasado'];

/** ISO → valor de <input type="datetime-local"> en la hora del navegador. */
function aLocal(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function fechaHora(iso: string | null): string {
  if (!iso) return 'sin definir';
  return new Date(iso).toLocaleString('es-BO', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
}

async function mensajeError(r: Response, porDefecto: string) {
  try {
    const j = await r.json();
    return Array.isArray(j?.message) ? j.message.join(' · ') : j?.message ?? porDefecto;
  } catch {
    return porDefecto;
  }
}

/**
 * Plazos de la jornada: hasta qué hora deben estar las maletas en su recinto y
 * de vuelta en el CDL. El servidor revisa cada minuto y abre alertas de salida
 * atrasada, llegada en riesgo, material sin llegar y retorno atrasado.
 */
export default function PlazosJornada({ esAdmin }: { esAdmin: boolean }) {
  const [datos, setDatos] = useState<Plazos | null>(null);
  const [llegada, setLlegada] = useState('');
  const [retorno, setRetorno] = useState('');
  const [tolerancia, setTolerancia] = useState('15');
  const [margen, setMargen] = useState('30');
  const [abierto, setAbierto] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);

  const aplicar = (p: Plazos) => {
    setDatos(p);
    setLlegada(aLocal(p.limiteLlegada));
    setRetorno(aLocal(p.limiteRetorno));
    setTolerancia(String(p.toleranciaSalidaMin));
    setMargen(String(p.margenRiesgoMin));
  };

  const cargar = useCallback(async () => {
    try {
      const r = await apiFetch('/despliegue/plazos');
      if (!r.ok) throw new Error(await mensajeError(r, 'No se pudieron leer los plazos'));
      aplicar(await r.json());
    } catch (e: any) {
      setError(e?.message ?? 'Error');
    }
  }, []);

  useEffect(() => {
    void cargar();
    const t = window.setInterval(() => void cargar(), 60_000);
    return () => window.clearInterval(t);
  }, [cargar]);

  const guardar = async () => {
    setGuardando(true);
    setError(null);
    setAviso(null);
    try {
      const r = await apiFetch('/despliegue/plazos', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          limiteLlegada: llegada ? new Date(llegada).toISOString() : null,
          limiteRetorno: retorno ? new Date(retorno).toISOString() : null,
          toleranciaSalidaMin: Number(tolerancia) || 0,
          margenRiesgoMin: Number(margen) || 0,
        }),
      });
      if (!r.ok) throw new Error(await mensajeError(r, 'No se pudieron guardar los plazos'));
      const j = await r.json();
      if (j?.demo) setAviso(j.mensaje);
      else {
        aplicar(j);
        setAviso('Plazos guardados. Las alertas se revisaron con los nuevos límites.');
        setAbierto(false);
      }
    } catch (e: any) {
      setError(e?.message ?? 'Error');
    } finally {
      setGuardando(false);
    }
  };

  const abiertas = datos?.alertasAbiertas ?? {};
  const totalAbiertas = TIPOS.reduce((s, t) => s + (abiertas[t] ?? 0), 0);

  return (
    <section className="card fade-up" style={{ marginTop: 16 }} aria-label="Plazos de la jornada">
      <div className="card-head">
        <div>
          <h2 className="card-title">Plazos de la jornada</h2>
          <div className="card-sub">
            Llegada a los recintos: <strong>{fechaHora(datos?.limiteLlegada ?? null)}</strong> · Retorno al CDL:{' '}
            <strong>{fechaHora(datos?.limiteRetorno ?? null)}</strong> · Tolerancia de salida {datos?.toleranciaSalidaMin ?? 15} min ·
            Margen de riesgo {datos?.margenRiesgoMin ?? 30} min
          </div>
        </div>
        {esAdmin && (
          <button className="btn btn-outline btn-sm" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}>
            {abierto ? 'Cancelar' : 'Editar plazos'}
          </button>
        )}
      </div>
      <div className="card-body stack">
        {error && <div className="alert alert-danger">{error}</div>}
        {aviso && <div className="alert alert-ok">{aviso}</div>}

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {TIPOS.map((t) => (
            <a key={t} href="/alertas" className={`badge ${(abiertas[t] ?? 0) > 0 ? 'badge-danger' : 'badge-ok'}`}>
              {TIPO_ALERTA[t] ?? t}: {abiertas[t] ?? 0}
            </a>
          ))}
        </div>
        {!datos?.limiteLlegada && (
          <p className="card-sub" style={{ margin: 0 }}>
            Sin límite de llegada cargado: solo se vigila la salida programada de cada ruta.
            {esAdmin ? ' Cargue la hora límite (antes de la apertura de mesas) para recibir las alertas de llegada.' : ''}
          </p>
        )}
        {datos?.limiteLlegada && totalAbiertas === 0 && (
          <p className="card-sub" style={{ margin: 0 }}>Todo dentro de los plazos.</p>
        )}

        {esAdmin && abierto && (
          <div className="form-grid" style={{ alignItems: 'end' }}>
            <label className="field">
              <span className="label">Límite de llegada a los recintos</span>
              <input className="input" type="datetime-local" value={llegada} onChange={(e) => setLlegada(e.target.value)} />
            </label>
            <label className="field">
              <span className="label">Límite de retorno al CDL</span>
              <input className="input" type="datetime-local" value={retorno} onChange={(e) => setRetorno(e.target.value)} />
            </label>
            <label className="field">
              <span className="label">Tolerancia de salida (min)</span>
              <input className="input" type="number" min={0} max={240} value={tolerancia} onChange={(e) => setTolerancia(e.target.value)} />
            </label>
            <label className="field">
              <span className="label">Margen de riesgo (min)</span>
              <input className="input" type="number" min={0} max={240} value={margen} onChange={(e) => setMargen(e.target.value)} />
            </label>
            <button className="btn btn-primary" onClick={() => void guardar()} disabled={guardando}>
              {guardando ? 'Guardando…' : 'Guardar plazos'}
            </button>
          </div>
        )}
        {datos?.actualizadoPor && (
          <p className="card-sub" style={{ margin: 0 }}>
            Última modificación: {datos.actualizadoPor}, {fechaHora(datos.actualizadoEn)}.
          </p>
        )}
      </div>
    </section>
  );
}
