import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { apiFetch } from '../lib/api';
import type { RutaPlan } from './PlanRutaPanel';

export type Recinto = {
  id: number;
  codigo: string;
  nombre: string;
  direccion?: string | null;
  latitud: number;
  longitud: number;
};

type Props = {
  recintos: Recinto[];
  choferId?: string | null;
  origen?: { lat: number; lon: number } | null;
  onClose: () => void;
  onCreada: (ruta: RutaPlan) => void;
};

export default function PlanificarRutaModal({
  recintos,
  choferId,
  origen,
  onClose,
  onCreada,
}: Props) {
  const [seleccion, setSeleccion] = useState<number[]>([]);
  const [nombre, setNombre] = useState('');
  const [optimizar, setOptimizar] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const primero = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    primero.current?.focus();
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return recintos;
    return recintos.filter(
      (r) =>
        r.nombre.toLowerCase().includes(q) ||
        r.codigo.toLowerCase().includes(q) ||
        (r.direccion || '').toLowerCase().includes(q),
    );
  }, [recintos, busqueda]);

  const alternar = (id: number) => {
    setSeleccion((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
  };

  const enviar = async () => {
    if (seleccion.length === 0 || enviando) return;
    setEnviando(true);
    setError(null);
    try {
      const body: Record<string, unknown> = {
        recintoIds: seleccion,
        optimizar,
      };
      if (nombre.trim()) body.nombre = nombre.trim();
      if (choferId) body.choferId = choferId;
      if (origen) {
        body.origenLat = origen.lat;
        body.origenLon = origen.lon;
      }

      const resp = await apiFetch('/rutas/planificar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (!resp.ok) {
        if (resp.status === 403) {
          throw new Error('Solo un administrador puede planificar rutas.');
        }
        const texto = await resp.text();
        let detalle = texto;
        try {
          const j = JSON.parse(texto);
          detalle = Array.isArray(j.message)
            ? j.message.join(' · ')
            : j.message || texto;
        } catch {
          /* texto plano */
        }
        throw new Error(detalle || `Error ${resp.status}`);
      }

      const ruta = (await resp.json()) as RutaPlan;
      onCreada(ruta);
    } catch (e: any) {
      setError(e?.message || 'No se pudo crear la ruta');
    } finally {
      setEnviando(false);
    }
  };

  const contenido = (
    <div
      className="plan-modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="plan-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="plan-modal-title"
      >
        <div className="plan-modal__head">
          <div>
            <div className="plan-modal__kicker">Planificación</div>
            <h2 id="plan-modal-title">Nueva ruta por recintos</h2>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
            aria-label="Cerrar"
          >
            ×
          </button>
        </div>

        <div className="plan-modal__body">
          <label className="field">
            <span className="label">Nombre de la ruta (opcional)</span>
            <input
              ref={primero}
              className="input"
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
              placeholder="Ej. Ruta Punata · jornada electoral"
              maxLength={120}
            />
          </label>

          <label className="plan-switch">
            <input
              type="checkbox"
              checked={optimizar}
              onChange={(e) => setOptimizar(e.target.checked)}
            />
            <span className="plan-switch__ui" aria-hidden="true" />
            <span>
              <b>Optimizar el orden de visita</b>
              <small>
                Calcula el recorrido más corto desde la posición actual
                (vecino más cercano + 2-opt).
              </small>
            </span>
          </label>

          <div className="plan-modal__meta">
            <span>
              {origen
                ? `Origen: ${origen.lat.toFixed(5)}, ${origen.lon.toFixed(5)}`
                : 'Origen: último GPS del chofer o centro de Cochabamba'}
            </span>
            {choferId && <span className="mono">Chofer {choferId.slice(0, 8)}…</span>}
          </div>

          <input
            className="input"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar recinto por nombre, código o dirección"
            aria-label="Buscar recinto"
          />

          <div className="plan-recintos" role="group" aria-label="Recintos electorales">
            {filtrados.length === 0 && (
              <div className="empty" style={{ padding: '18px 12px' }}>
                No se encontraron recintos.
              </div>
            )}
            {filtrados.map((r) => {
              const activo = seleccion.includes(r.id);
              return (
                <label
                  key={r.id}
                  className={`plan-recinto ${activo ? 'is-sel' : ''}`}
                >
                  <input
                    type="checkbox"
                    checked={activo}
                    onChange={() => alternar(r.id)}
                  />
                  <span className="plan-recinto__check" aria-hidden="true">
                    {activo ? '✓' : ''}
                  </span>
                  <span className="plan-recinto__text">
                    <b>{r.nombre}</b>
                    <small>
                      {r.codigo}
                      {r.direccion ? ` · ${r.direccion}` : ''}
                    </small>
                  </span>
                </label>
              );
            })}
          </div>

          {error && <div className="plan-error">{error}</div>}
        </div>

        <div className="plan-modal__foot">
          <span className="plan-modal__count">
            {seleccion.length} recinto{seleccion.length === 1 ? '' : 's'}{' '}
            seleccionado{seleccion.length === 1 ? '' : 's'}
          </span>
          <div className="row">
            <button type="button" className="btn btn-outline" onClick={onClose}>
              Cancelar
            </button>
            <button
              type="button"
              className="btn btn-gold"
              onClick={enviar}
              disabled={seleccion.length === 0 || enviando}
            >
              {enviando ? 'Calculando…' : 'Optimizar y crear ruta'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  if (typeof document === 'undefined') return null;
  return createPortal(contenido, document.body);
}
