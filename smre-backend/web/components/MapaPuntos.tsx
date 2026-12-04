import L from 'leaflet';
import { quitarMapa } from './quitarMapa';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import type { PuntoMapa } from '../lib/mapa';

const escapar = (t: string) =>
  t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Props = {
  puntos: PuntoMapa[];
  onSeleccionar?: (id: string) => void;
  /** Punto resaltado (se centra el mapa en él). */
  seleccionado?: string | null;
  alto?: number;
  etiqueta: string;
};

/**
 * Mapa de muchos puntos (notarios, recintos). Se dibujan como círculos en
 * canvas, no como marcadores DOM, para que ~1 400 puntos sigan fluidos.
 */
export default function MapaPuntos({ puntos, onSeleccionar, seleccionado, alto = 420, etiqueta }: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capaRef = useRef<L.LayerGroup | null>(null);
  // Un solo lienzo reutilizado: uno nuevo por redibujo se apila y roba los clics.
  const rendererRef = useRef<L.Canvas | null>(null);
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
    rendererRef.current = L.canvas({ padding: 0.5 });

    const ro = new ResizeObserver(() => mapa.invalidateSize());
    ro.observe(contenedor.current);
    return () => {
      ro.disconnect();
      quitarMapa(mapa);
      mapaRef.current = null;
    };
  }, []);

  useEffect(() => {
    const mapa = mapaRef.current;
    const capa = capaRef.current;
    if (!mapa || !capa) return;
    capa.clearLayers();
    const renderer = rendererRef.current!;
    for (const p of puntos) {
      const activo = p.id === seleccionado;
      L.circleMarker([p.lat, p.lon], {
        renderer,
        radius: activo ? 10 : 6,
        weight: activo ? 3 : 1.5,
        color: activo ? '#0a1a33' : '#ffffff',
        fillColor: p.color,
        fillOpacity: 0.9,
      })
        .bindTooltip(
          `<strong>${escapar(p.titulo)}</strong>` + (p.detalle ? `<br/>${escapar(p.detalle)}` : ''),
        )
        .on('click', () => seleccionRef.current?.(p.id))
        .addTo(capa);
    }
    const elegido = puntos.find((p) => p.id === seleccionado);
    if (elegido) {
      mapa.setView([elegido.lat, elegido.lon], Math.max(mapa.getZoom(), 15));
    } else if (puntos.length) {
      mapa.fitBounds(
        L.latLngBounds(puntos.map((p) => [p.lat, p.lon] as [number, number])),
        { padding: [30, 30], maxZoom: 13 },
      );
    }
  }, [puntos, seleccionado]);

  return (
    <div
      ref={contenedor}
      style={{ height: alto, borderRadius: 12, overflow: 'hidden' }}
      aria-label={etiqueta}
      role="region"
    />
  );
}
