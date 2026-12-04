import L from 'leaflet';
import { quitarMapa } from './quitarMapa';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef, useState } from 'react';
import type { LineaMapa } from '../lib/mapa';

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Props = {
  lineas: LineaMapa[];
  seleccionado?: string | null;
  onSeleccionar?: (id: string) => void;
  alto?: number;
  etiqueta: string;
  /** Grosor de la línea en píxeles (la seleccionada va más gruesa). */
  grosor?: number;
  /** Dibuja flechas a lo largo de cada línea con el sentido del recorrido. */
  flechas?: boolean;
};

const trazado = (l: LineaMapa): [number, number][] => (l.trazo?.length ? l.trazo : [l.desde, ...(l.via ?? []), l.hasta]);

/** Separación entre flechas, en píxeles de pantalla. */
const PASO_FLECHA = 90;

/**
 * Flechas (">") cada PASO_FLECHA píxeles sobre el trazado, orientadas en el
 * sentido de avance. Se calculan en píxeles, así que se rehacen al hacer zoom.
 */
function dibujarFlechas(mapa: L.Map, capa: L.LayerGroup, l: LineaMapa, activo: boolean) {
  const pts = trazado(l).map((p) => mapa.latLngToLayerPoint(p));
  const tam = activo ? 7 : 5.5;
  let falta = PASO_FLECHA / 2;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const largo = a.distanceTo(b);
    if (largo === 0) continue;
    const dx = (b.x - a.x) / largo;
    const dy = (b.y - a.y) / largo;
    let recorrido = 0;
    while (largo - recorrido >= falta) {
      recorrido += falta;
      falta = PASO_FLECHA;
      const x = a.x + dx * recorrido;
      const y = a.y + dy * recorrido;
      const punta = L.point(x + dx * tam, y + dy * tam);
      const ala1 = L.point(x - dx * tam - dy * tam, y - dy * tam + dx * tam);
      const ala2 = L.point(x - dx * tam + dy * tam, y - dy * tam - dx * tam);
      L.polyline([ala1, punta, ala2].map((p) => mapa.layerPointToLatLng(p)), {
        color: '#ffffff',
        weight: activo ? 3 : 2.5,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round',
        interactive: false,
      }).addTo(capa);
    }
    falta -= largo - recorrido;
  }
}

/**
 * Líneas origen → destino (domicilio del notario → recinto), dibujadas en
 * canvas para soportar ~1 400 a la vez. El color lo decide quien llama.
 */
export default function MapaLineas({ lineas, seleccionado, onSeleccionar, alto = 460, etiqueta, grosor = 1.5, flechas = false }: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capaRef = useRef<L.LayerGroup | null>(null);
  const capaFlechasRef = useRef<L.LayerGroup | null>(null);
  const [zoom, setZoom] = useState(0);
  const seleccionRef = useRef(onSeleccionar);
  seleccionRef.current = onSeleccionar;

  useEffect(() => {
    if (!contenedor.current) return;
    const mapa = L.map(contenedor.current, {
      center: [-17.4, -65.9],
      zoom: 8,
      zoomControl: false,
      preferCanvas: true,
      // Un solo lienzo por mapa (uno por redibujo se apila y roba los clics).
      // Va en el mapa y no compartido: así se destruye con él y no queda un
      // redibujo pendiente sobre un lienzo ya borrado.
      renderer: L.canvas({ padding: 0.5 }),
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
    capaFlechasRef.current = L.layerGroup().addTo(mapa);
    mapa.on('zoomend', () => setZoom(mapa.getZoom()));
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
    const destinos = new Set<string>();
    for (const l of lineas) {
      const activo = l.id === seleccionado;
      L.polyline(trazado(l), {
        color: l.color,
        weight: activo ? grosor * 1.7 + 1 : grosor,
        lineCap: 'round',
        lineJoin: 'round',
        opacity: seleccionado && !activo ? 0.25 : 0.75,
      })
        .bindTooltip(`<strong>${escapar(l.titulo)}</strong>${l.detalle ? `<br/>${escapar(l.detalle)}` : ''}`, { sticky: true })
        .on('click', () => seleccionRef.current?.(l.id))
        .addTo(capa);
      L.circleMarker(l.desde, { radius: activo ? 6 : 3, weight: 0, fillColor: l.color, fillOpacity: 0.9 })
        .on('click', () => seleccionRef.current?.(l.id))
        .addTo(capa);
      for (const p of l.via ?? []) {
        L.circleMarker(p, { radius: activo ? 6 : 3.5, weight: 1, color: '#ffffff', fillColor: l.color, fillOpacity: 1 })
          .on('click', () => seleccionRef.current?.(l.id))
          .addTo(capa);
      }
      const k = `${l.hasta[0]},${l.hasta[1]}`;
      if (!destinos.has(k)) {
        destinos.add(k);
        L.circleMarker(l.hasta, { radius: 4, weight: 1.5, color: '#0a1a33', fillColor: '#ffffff', fillOpacity: 1 }).addTo(capa);
      }
    }
    const elegida = lineas.find((l) => l.id === seleccionado);
    if (elegida) {
      mapa.fitBounds(L.latLngBounds([elegida.desde, ...(elegida.via ?? []), elegida.hasta]), { padding: [60, 60], maxZoom: 14 });
    } else if (lineas.length) {
      mapa.fitBounds(L.latLngBounds(lineas.flatMap((l) => [l.desde, ...(l.via ?? []), l.hasta])), { padding: [30, 30], maxZoom: 13 });
    }
  }, [lineas, seleccionado, grosor]);

  // Flechas de sentido: dependen del zoom (se espacian en píxeles).
  useEffect(() => {
    const mapa = mapaRef.current;
    const capa = capaFlechasRef.current;
    if (!mapa || !capa) return;
    capa.clearLayers();
    if (!flechas) return;
    for (const l of lineas) {
      if (seleccionado && l.id !== seleccionado) continue;
      dibujarFlechas(mapa, capa, l, l.id === seleccionado);
    }
  }, [lineas, seleccionado, flechas, zoom]);

  return <div ref={contenedor} style={{ height: alto, borderRadius: 12, overflow: 'hidden' }} aria-label={etiqueta} role="region" />;
}
