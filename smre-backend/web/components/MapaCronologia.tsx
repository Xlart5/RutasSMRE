import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { posicionEn, type PuntoRecorrido } from '../lib/cronologia';

type Props = {
  recorrido: PuntoRecorrido[];
  paradas: Array<{ indice: number; lat: number; lon: number; titulo: string }>;
  /** Tramo resaltado (por tiempo), por ejemplo el trayecto elegido. */
  resaltado?: { inicio: number; fin: number } | null;
  /** Momento de la reproducción; null = sin reproducción. */
  tiempo?: number | null;
  onSeleccionarParada?: (indice: number) => void;
  alto?: number;
};

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Mapa de la cronología: recorrido del día, paradas numeradas, tramo
 * resaltado y reproducción (la línea se dibuja a medida que avanza el
 * marcador). Las capas se crean una vez y solo se actualizan sus puntos,
 * para que la animación sea fluida.
 */
export default function MapaCronologia({ recorrido, paradas, resaltado, tiempo, onSeleccionarParada, alto = 520 }: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capas = useRef<{
    base: L.Polyline;
    tramo: L.Polyline;
    progreso: L.Polyline;
    marcador: L.CircleMarker;
    paradas: L.LayerGroup;
  } | null>(null);
  const seleccionRef = useRef(onSeleccionarParada);
  seleccionRef.current = onSeleccionarParada;

  useEffect(() => {
    if (!contenedor.current) return;
    const mapa = L.map(contenedor.current, { center: [-17.39, -66.16], zoom: 12, zoomControl: false, scrollWheelZoom: false });
    mapaRef.current = mapa;
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap',
      className: 'map-tiles',
    }).addTo(mapa);
    L.control.zoom({ position: 'bottomright' }).addTo(mapa);
    capas.current = {
      base: L.polyline([], { color: '#94a3b8', weight: 4, opacity: 0.7 }).addTo(mapa),
      tramo: L.polyline([], { color: '#c9a227', weight: 7, opacity: 0.95 }).addTo(mapa),
      progreso: L.polyline([], { color: '#1d4ed8', weight: 5, opacity: 0.95 }).addTo(mapa),
      paradas: L.layerGroup().addTo(mapa),
      marcador: L.circleMarker([0, 0], { radius: 9, weight: 3, color: '#ffffff', fillColor: '#1d4ed8', fillOpacity: 1 }),
    };
    const ro = new ResizeObserver(() => mapa.invalidateSize());
    ro.observe(contenedor.current);
    return () => {
      ro.disconnect();
      mapa.remove();
      mapaRef.current = null;
      capas.current = null;
    };
  }, []);

  // Recorrido y paradas (cambian al elegir otro día o celular).
  useEffect(() => {
    const mapa = mapaRef.current;
    const c = capas.current;
    if (!mapa || !c) return;
    c.base.setLatLngs(recorrido.map((p) => [p[0], p[1]] as [number, number]));
    c.paradas.clearLayers();
    for (const p of paradas) {
      L.marker([p.lat, p.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div style="width:26px;height:26px;border-radius:50%;background:#0a1a33;color:#fff;border:2px solid #c9a227;display:grid;place-items:center;font:700 12px system-ui">${p.indice}</div>`,
          iconSize: [26, 26],
          iconAnchor: [13, 13],
        }),
      })
        .bindTooltip(escapar(p.titulo))
        .on('click', () => seleccionRef.current?.(p.indice))
        .addTo(c.paradas);
    }
    if (recorrido.length) mapa.fitBounds(c.base.getBounds(), { padding: [30, 30], maxZoom: 16 });
  }, [recorrido, paradas]);

  // Tramo resaltado.
  useEffect(() => {
    const mapa = mapaRef.current;
    const c = capas.current;
    if (!mapa || !c) return;
    if (!resaltado) {
      c.tramo.setLatLngs([]);
      return;
    }
    const puntos = recorrido.filter((p) => p[2] >= resaltado.inicio && p[2] <= resaltado.fin);
    const ini = posicionEn(recorrido, resaltado.inicio);
    const fin = posicionEn(recorrido, resaltado.fin);
    const linea = [ini, ...puntos.map((p) => ({ lat: p[0], lon: p[1] })), fin].filter(Boolean) as Array<{ lat: number; lon: number }>;
    c.tramo.setLatLngs(linea.map((p) => [p.lat, p.lon] as [number, number]));
    if (linea.length > 1) mapa.fitBounds(c.tramo.getBounds(), { padding: [50, 50], maxZoom: 16 });
    else if (linea.length === 1) mapa.setView([linea[0].lat, linea[0].lon], 16);
  }, [resaltado, recorrido]);

  // Reproducción: la línea crece hasta el instante y el marcador lo sigue.
  useEffect(() => {
    const mapa = mapaRef.current;
    const c = capas.current;
    if (!mapa || !c) return;
    if (tiempo == null || !recorrido.length) {
      c.progreso.setLatLngs([]);
      c.marcador.remove();
      return;
    }
    const pos = posicionEn(recorrido, tiempo)!;
    const recorridoHasta = recorrido.slice(0, pos.hasta + 1).map((p) => [p[0], p[1]] as [number, number]);
    c.progreso.setLatLngs([...recorridoHasta, [pos.lat, pos.lon]]);
    c.marcador.setLatLng([pos.lat, pos.lon]);
    if (!mapa.hasLayer(c.marcador)) c.marcador.addTo(mapa);
    if (!mapa.getBounds().pad(-0.1).contains([pos.lat, pos.lon])) mapa.panTo([pos.lat, pos.lon], { animate: false });
  }, [tiempo, recorrido]);

  return <div ref={contenedor} style={{ height: alto, borderRadius: 12, overflow: 'hidden' }} aria-label="Mapa de la cronología" role="region" />;
}
