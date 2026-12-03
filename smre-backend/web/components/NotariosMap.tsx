import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { COLOR_ESTADO, type PuntoNotario } from '../lib/notarios';

const escapar = (t: string) =>
  t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Props = {
  puntos: PuntoNotario[];
  onSeleccionar?: (id: string) => void;
};

/**
 * Domicilios de los notarios. Con ~1 400 puntos se dibujan como círculos en
 * canvas (no como marcadores DOM), lo que mantiene el mapa fluido.
 */
export default function NotariosMap({ puntos, onSeleccionar }: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capaRef = useRef<L.LayerGroup | null>(null);
  const seleccionRef = useRef(onSeleccionar);
  seleccionRef.current = onSeleccionar;

  useEffect(() => {
    if (!contenedor.current) return;
    const mapa = L.map(contenedor.current, {
      center: [-17.4, -65.9],
      zoom: 8,
      zoomControl: false,
      preferCanvas: true,
      // La página es larga: la rueda debe desplazar la página, no el mapa.
      scrollWheelZoom: false,
    });
    mapaRef.current = mapa;
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
      className: 'map-tiles',
    }).addTo(mapa);
    L.control.zoom({ position: 'bottomright' }).addTo(mapa);
    capaRef.current = L.layerGroup().addTo(mapa);

    const ro = new ResizeObserver(() => mapa.invalidateSize());
    ro.observe(contenedor.current);
    return () => {
      ro.disconnect();
      mapa.remove();
      mapaRef.current = null;
    };
  }, []);

  useEffect(() => {
    const mapa = mapaRef.current;
    const capa = capaRef.current;
    if (!mapa || !capa) return;
    capa.clearLayers();
    const renderer = L.canvas({ padding: 0.5 });
    for (const p of puntos) {
      L.circleMarker([p.lat, p.lon], {
        renderer,
        radius: 6,
        weight: 1.5,
        color: '#ffffff',
        fillColor: COLOR_ESTADO[p.estado] ?? '#64748b',
        fillOpacity: 0.9,
      })
        .bindTooltip(
          `<strong>${escapar(p.nombre)}</strong><br/>CI ${escapar(p.ci)}` +
            (p.municipio ? `<br/>${escapar(p.municipio)}` : ''),
        )
        .on('click', () => seleccionRef.current?.(p.id))
        .addTo(capa);
    }
    if (puntos.length) {
      mapa.fitBounds(
        L.latLngBounds(puntos.map((p) => [p.lat, p.lon] as [number, number])),
        { padding: [30, 30], maxZoom: 13 },
      );
    }
  }, [puntos]);

  return (
    <div
      ref={contenedor}
      style={{ height: 420, borderRadius: 12, overflow: 'hidden' }}
      aria-label="Mapa de domicilios de notarios"
      role="region"
    />
  );
}
