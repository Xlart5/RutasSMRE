import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';

export type PuntoHist = {
  id: number;
  chofer_id: string;
  ruta_id?: string | null;
  latitud: number;
  longitud: number;
  velocidad_kmh?: number | null;
  timestamp_evento: string;
};

type Props = {
  puntos: PuntoHist[];
};

function fmtFecha(iso: string): string {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('es-BO', { hour12: false });
}

export default function HistorialMap({ puntos }: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const completaRef = useRef<L.Polyline | null>(null);
  const avanceRef = useRef<L.Polyline | null>(null);
  const marcadorRef = useRef<L.CircleMarker | null>(null);

  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [velocidad, setVelocidad] = useState(10);

  useEffect(() => {
    if (!contenedor.current) return;
    const mapa = L.map(contenedor.current, {
      center: [-17.3895, -66.1568],
      zoom: 13,
      zoomControl: false,
      preferCanvas: true,
    });
    mapaRef.current = mapa;

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
      className: 'map-tiles',
    }).addTo(mapa);
    L.control.zoom({ position: 'bottomright' }).addTo(mapa);

    const invalidar = () => mapa.invalidateSize();
    const t1 = window.setTimeout(invalidar, 250);
    const t2 = window.setTimeout(invalidar, 1000);
    const ro = new ResizeObserver(invalidar);
    ro.observe(contenedor.current);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      ro.disconnect();
      mapa.remove();
      mapaRef.current = null;
    };
  }, []);

  // Dibuja el recorrido
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!mapa) return;

    [completaRef, avanceRef].forEach((ref) => {
      if (ref.current) {
        mapa.removeLayer(ref.current);
        ref.current = null;
      }
    });
    if (marcadorRef.current) {
      mapa.removeLayer(marcadorRef.current);
      marcadorRef.current = null;
    }

    if (!puntos.length) {
      setIdx(0);
      setPlaying(false);
      return;
    }

    const latlngs = puntos.map((p) => [p.latitud, p.longitud] as [number, number]);

    completaRef.current = L.polyline(latlngs, {
      color: '#64748b',
      weight: 3,
      opacity: 0.35,
      lineJoin: 'round',
      lineCap: 'round',
      interactive: false,
    }).addTo(mapa);

    avanceRef.current = L.polyline(latlngs, {
      color: '#2563eb',
      weight: 4.5,
      opacity: 0.95,
      lineJoin: 'round',
      lineCap: 'round',
      interactive: false,
    }).addTo(mapa);

    L.circleMarker(latlngs[0], {
      radius: 7,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#16a34a',
      fillOpacity: 1,
    })
      .addTo(mapa)
      .bindTooltip('Inicio de ruta');

    L.circleMarker(latlngs[latlngs.length - 1], {
      radius: 7,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#dc2626',
      fillOpacity: 1,
    })
      .addTo(mapa)
      .bindTooltip('Fin de ruta');

    marcadorRef.current = L.circleMarker(latlngs[0], {
      radius: 9,
      color: '#ffffff',
      weight: 2.5,
      fillColor: '#0a1633',
      fillOpacity: 1,
    }).addTo(mapa);

    mapa.fitBounds(L.latLngBounds(latlngs), { padding: [50, 50], maxZoom: 16 });
    setIdx(puntos.length - 1);
    setPlaying(false);
  }, [puntos]);

  // Progreso y marcador
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!mapa || !puntos.length) return;

    const hasta = Math.min(idx, puntos.length - 1);
    const tramo = puntos
      .slice(0, hasta + 1)
      .map((p) => [p.latitud, p.longitud] as [number, number]);

    if (avanceRef.current) avanceRef.current.setLatLngs(tramo);

    const actual = puntos[hasta];
    if (marcadorRef.current && actual) {
      marcadorRef.current.setLatLng([actual.latitud, actual.longitud]);
      marcadorRef.current.bindTooltip(
        `${fmtFecha(actual.timestamp_evento)} · ${(actual.velocidad_kmh ?? 0).toFixed(1)} km/h`,
        { direction: 'top', offset: [0, -10] },
      );
    }
  }, [idx, puntos]);

  useEffect(() => {
    if (!playing || puntos.length === 0) return;
    const ms = Math.max(16, 1000 / Math.max(1, velocidad));
    const t = window.setInterval(() => {
      setIdx((prev) => {
        if (prev >= puntos.length - 1) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, ms);
    return () => window.clearInterval(t);
  }, [playing, velocidad, puntos.length]);

  const actual = puntos[Math.min(idx, puntos.length - 1)];

  const alternarPlay = () => {
    if (!puntos.length) return;
    if (!playing && idx >= puntos.length - 1) setIdx(0);
    setPlaying((p) => !p);
  };

  return (
    <div className="map-view">
      <div ref={contenedor} className="map-canvas" />

      {puntos.length === 0 && (
        <div className="map-empty">
          <div className="map-empty__card glass">
            <div className="map-empty__icon" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none">
                <path d="M12 21s7-5.3 7-11a7 7 0 1 0-14 0c0 5.7 7 11 7 11Z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
                <circle cx="12" cy="10" r="2.6" stroke="currentColor" strokeWidth="1.7" />
              </svg>
            </div>
            <div>
              <div className="map-empty__title">Sin recorrido seleccionado</div>
              <div className="map-empty__sub">
                Elige una ruta registrada o un rango de fechas para reproducir el trayecto.
              </div>
            </div>
          </div>
        </div>
      )}

      {puntos.length > 0 && (
        <div className="player glass">
          <div className="player__row">
            <button
              type="button"
              className="player__play"
              onClick={alternarPlay}
              title={playing ? 'Pausar' : 'Reproducir'}
              aria-label={playing ? 'Pausar' : 'Reproducir'}
            >
              {playing ? '❚❚' : '▶'}
            </button>
            <div className="player__info">
              <div className="player__point tabular">
                Punto {idx + 1} / {puntos.length}
              </div>
              <div className="player__meta tabular">
                {actual
                  ? `${fmtFecha(actual.timestamp_evento)} · ${(actual.velocidad_kmh ?? 0).toFixed(1)} km/h`
                  : ''}
              </div>
            </div>
            <label className="player__speed">
              <span className="muted" style={{ fontSize: 12 }}>Velocidad</span>
              <select
                className="select"
                value={velocidad}
                onChange={(e) => setVelocidad(Number(e.target.value))}
                aria-label="Velocidad de reproducción"
              >
                <option value={2}>0.5×</option>
                <option value={5}>1×</option>
                <option value={10}>2×</option>
                <option value={25}>5×</option>
                <option value={60}>12×</option>
              </select>
            </label>
          </div>
          <input
            className="range"
            type="range"
            min={0}
            max={Math.max(0, puntos.length - 1)}
            value={Math.min(idx, puntos.length - 1)}
            onChange={(e) => {
              setPlaying(false);
              setIdx(Number(e.target.value));
            }}
            aria-label="Posición del recorrido"
          />
        </div>
      )}
    </div>
  );
}
