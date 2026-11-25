import L, { Map as LeafletMap, Marker } from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useCallback, useEffect, useRef, useState } from 'react';

type Punto = { lat: number; lng: number };

type Resultado = {
  lat: string;
  lon: string;
  display_name: string;
  type?: string;
};

type Props = {
  lat?: number | null;
  lng?: number | null;
  onClose: () => void;
  onSeleccionar: (lat: number, lng: number, direccion: string) => void;
};

const iconoPin = L.divIcon({
  className: 'smre-pin',
  html:
    '<div style="width:32px;height:32px;border-radius:50% 50% 50% 0;' +
    'background:#c9a227;border:3px solid #0a1a33;transform:rotate(-45deg);' +
    'box-shadow:0 4px 12px rgba(0,0,0,.4)">' +
    '<div style="width:10px;height:10px;margin:8px;border-radius:50%;background:#0a1a33"></div>' +
    '</div>',
  iconSize: [32, 32],
  iconAnchor: [16, 32],
});

/**
 * Selector de ubicación con mapa: el administrador busca el lugar, hace clic
 * para colocar el pin (o arrastra el pin) y guarda las coordenadas. No tiene
 * que escribir latitud/longitud a mano.
 */
export default function UbicacionPicker({ lat, lng, onClose, onSeleccionar }: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapa = useRef<LeafletMap | null>(null);
  const marcador = useRef<Marker | null>(null);

  const [punto, setPunto] = useState<Punto | null>(
    lat != null && lng != null ? { lat, lng } : null,
  );
  const [direccion, setDireccion] = useState('');
  const [consulta, setConsulta] = useState('');
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [error, setError] = useState('');

  const fijar = useCallback((nuevo: Punto, nombre?: string) => {
    setPunto(nuevo);
    if (nombre) setDireccion(nombre);
    if (marcador.current) {
      marcador.current.setLatLng([nuevo.lat, nuevo.lng]);
    } else if (mapa.current) {
      marcador.current = L.marker([nuevo.lat, nuevo.lng], {
        icon: iconoPin,
        draggable: true,
      }).addTo(mapa.current);
      marcador.current.on('dragend', () => {
        const p = marcador.current?.getLatLng();
        if (p) setPunto({ lat: p.lat, lng: p.lng });
      });
    }
  }, []);

  useEffect(() => {
    if (!contenedor.current || mapa.current) return;
    const centro: [number, number] =
      lat != null && lng != null ? [lat, lng] : [-17.39, -66.23];
    const m = L.map(contenedor.current, { zoomControl: true }).setView(
      centro,
      lat != null && lng != null ? 16 : 11,
    );
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap',
      maxZoom: 19,
    }).addTo(m);
    m.on('click', (e: L.LeafletMouseEvent) => {
      fijar({ lat: e.latlng.lat, lng: e.latlng.lng });
    });
    mapa.current = m;
    if (lat != null && lng != null) fijar({ lat, lng });

    const timer = window.setTimeout(() => m.invalidateSize(), 120);
    return () => {
      window.clearTimeout(timer);
      m.remove();
      mapa.current = null;
      marcador.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const buscar = async () => {
    if (consulta.trim().length < 3) {
      setError('Escriba al menos 3 caracteres para buscar.');
      return;
    }
    setBuscando(true);
    setError('');
    try {
      const url =
        'https://nominatim.openstreetmap.org/search?format=jsonv2' +
        '&accept-language=es&limit=6&q=' +
        encodeURIComponent(consulta.trim());
      const r = await fetch(url);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const data: Resultado[] = await r.json();
      setResultados(data);
      if (data.length === 0) setError('Sin resultados. Pruebe con otro nombre.');
    } catch (e: any) {
      setError(e?.message || 'No se pudo consultar el buscador de mapas.');
    } finally {
      setBuscando(false);
    }
  };

  const usarMiUbicacion = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setError('El navegador no expone geolocalización.');
      return;
    }
    setError('');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        fijar(p, 'Ubicación actual del dispositivo');
        mapa.current?.flyTo([p.lat, p.lng], 17);
      },
      () => setError('No se pudo obtener la ubicación del dispositivo.'),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 },
    );
  };

  const confirmar = () => {
    if (!punto) {
      setError('Haga clic en el mapa para colocar el pin del lugar.');
      return;
    }
    onSeleccionar(punto.lat, punto.lng, direccion);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Elegir ubicación en el mapa"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        background: 'rgba(4,10,22,.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 14,
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: 'min(940px, 98vw)',
          height: 'min(760px, 94vh)',
          background: 'var(--surface, #101b2d)',
          border: '1px solid var(--border, #23324a)',
          borderRadius: 18,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 80px rgba(0,0,0,.5)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          style={{
            padding: '14px 18px',
            borderBottom: '1px solid var(--border, #23324a)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <div style={{ flex: 1 }}>
            <div style={{ fontWeight: 800, color: 'var(--text, #fff)' }}>
              Elegir ubicación en el mapa
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-3, #94a3b8)' }}>
              Busque el recinto o el CDL y haga clic para colocar el pin.
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-outline" onClick={onClose}>
            Cerrar
          </button>
        </div>

        <div style={{ padding: '12px 18px', borderBottom: '1px solid var(--border, #23324a)' }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <input
              className="input"
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  buscar();
                }
              }}
              placeholder="Buscar: Escuela Gualberto Villarroel, Tiquipaya…"
              aria-label="Buscar lugar en el mapa"
              style={{ flex: '1 1 340px' }}
            />
            <button type="button" className="btn btn-primary" onClick={buscar} disabled={buscando}>
              {buscando ? 'Buscando…' : 'Buscar'}
            </button>
            <button type="button" className="btn btn-outline" onClick={usarMiUbicacion}>
              Usar mi ubicación
            </button>
          </div>

          {resultados.length > 0 && (
            <div style={{ marginTop: 10, maxHeight: 132, overflowY: 'auto' }}>
              {resultados.map((r, i) => (
                <button
                  type="button"
                  key={`${r.lat}-${r.lon}-${i}`}
                  onClick={() => {
                    const p = { lat: Number(r.lat), lng: Number(r.lon) };
                    fijar(p, r.display_name);
                    mapa.current?.flyTo([p.lat, p.lng], 17);
                  }}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    padding: '8px 10px',
                    border: '1px solid var(--border, #23324a)',
                    borderRadius: 10,
                    marginBottom: 6,
                    background: 'var(--surface-2, #16243b)',
                    color: 'var(--text, #fff)',
                    fontSize: 12,
                    cursor: 'pointer',
                  }}
                >
                  {r.display_name}
                </button>
              ))}
            </div>
          )}
          {error && (
            <div className="alert alert-info" style={{ marginTop: 8, marginBottom: 0 }}>
              {error}
            </div>
          )}
        </div>

        <div ref={contenedor} style={{ flex: 1, minHeight: 260, width: '100%' }} />

        <div
          style={{
            padding: '12px 18px',
            borderTop: '1px solid var(--border, #23324a)',
            display: 'flex',
            alignItems: 'center',
            gap: 14,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ flex: 1, minWidth: 220, fontSize: 13 }}>
            <div style={{ color: 'var(--text-3, #94a3b8)', fontSize: 11 }}>
              Coordenadas del pin
            </div>
            <div className="mono tabular" style={{ color: 'var(--text, #fff)', fontWeight: 700 }}>
              {punto
                ? `${punto.lat.toFixed(6)}, ${punto.lng.toFixed(6)}`
                : 'Sin seleccionar'}
            </div>
            {direccion && (
              <div style={{ color: 'var(--text-3, #94a3b8)', fontSize: 11, marginTop: 2 }}>
                {direccion.slice(0, 110)}
              </div>
            )}
          </div>
          <button type="button" className="btn btn-primary" onClick={confirmar}>
            Usar esta ubicación
          </button>
        </div>
      </div>
    </div>
  );
}
