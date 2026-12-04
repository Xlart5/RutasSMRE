import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import type { LineaMapa } from '../lib/mapa';

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Props = {
  lineas: LineaMapa[];
  seleccionado?: string | null;
  onSeleccionar?: (id: string) => void;
  alto?: number;
  etiqueta: string;
};

/**
 * Líneas origen → destino (domicilio del notario → recinto), dibujadas en
 * canvas para soportar ~1 400 a la vez. El color lo decide quien llama.
 */
export default function MapaLineas({ lineas, seleccionado, onSeleccionar, alto = 460, etiqueta }: Props) {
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
      mapa.remove();
      mapaRef.current = null;
    };
  }, []);

  useEffect(() => {
    const mapa = mapaRef.current;
    const capa = capaRef.current;
    if (!mapa || !capa) return;
    capa.clearLayers();
    const renderer = rendererRef.current!;
    const destinos = new Set<string>();
    for (const l of lineas) {
      const activo = l.id === seleccionado;
      L.polyline(l.trazo?.length ? l.trazo : [l.desde, ...(l.via ?? []), l.hasta], {
        renderer,
        color: l.color,
        weight: activo ? 4 : 1.5,
        opacity: seleccionado && !activo ? 0.25 : 0.75,
      })
        .bindTooltip(`<strong>${escapar(l.titulo)}</strong>${l.detalle ? `<br/>${escapar(l.detalle)}` : ''}`, { sticky: true })
        .on('click', () => seleccionRef.current?.(l.id))
        .addTo(capa);
      L.circleMarker(l.desde, { renderer, radius: activo ? 6 : 3, weight: 0, fillColor: l.color, fillOpacity: 0.9 })
        .on('click', () => seleccionRef.current?.(l.id))
        .addTo(capa);
      for (const p of l.via ?? []) {
        L.circleMarker(p, { renderer, radius: activo ? 6 : 3.5, weight: 1, color: '#ffffff', fillColor: l.color, fillOpacity: 1 })
          .on('click', () => seleccionRef.current?.(l.id))
          .addTo(capa);
      }
      const k = `${l.hasta[0]},${l.hasta[1]}`;
      if (!destinos.has(k)) {
        destinos.add(k);
        L.circleMarker(l.hasta, { renderer, radius: 4, weight: 1.5, color: '#0a1a33', fillColor: '#ffffff', fillOpacity: 1 }).addTo(capa);
      }
    }
    const elegida = lineas.find((l) => l.id === seleccionado);
    if (elegida) {
      mapa.fitBounds(L.latLngBounds([elegida.desde, ...(elegida.via ?? []), elegida.hasta]), { padding: [60, 60], maxZoom: 14 });
    } else if (lineas.length) {
      mapa.fitBounds(L.latLngBounds(lineas.flatMap((l) => [l.desde, ...(l.via ?? []), l.hasta])), { padding: [30, 30], maxZoom: 13 });
    }
  }, [lineas, seleccionado]);

  return <div ref={contenedor} style={{ height: alto, borderRadius: 12, overflow: 'hidden' }} aria-label={etiqueta} role="region" />;
}
