import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { escaparHtml } from '../lib/html';
import { useEffect, useMemo, useRef } from 'react';

export type PuntoRuta = {
  latitud: number;
  longitud: number;
  timestamp_evento: string;
  velocidad_kmh?: number | null;
};

export type PersonaRuta = {
  chofer_id: string;
  nombre: string;
  cargo?: string | null;
  carnet?: string | null;
  circunscripcion?: number | null;
  municipio?: string | null;
  color: string;
  puntos: PuntoRuta[];
};

type Props = {
  personas: PersonaRuta[];
  seleccionado: string;
  onSeleccionar: (choferId: string) => void;
};

/** Mapa de rutas por responsable: una línea por celular, con nombre y click. */
export default function RutasMap({ personas, seleccionado, onSeleccionar }: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capasRef = useRef<L.LayerGroup | null>(null);
  const seleccionRef = useRef(onSeleccionar);
  seleccionRef.current = onSeleccionar;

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
    const capas = L.layerGroup().addTo(mapa);
    capasRef.current = capas;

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
      capasRef.current = null;
    };
  }, []);

  const visibles = useMemo(
    () =>
      seleccionado
        ? personas.filter((p) => p.chofer_id === seleccionado)
        : personas,
    [personas, seleccionado],
  );

  useEffect(() => {
    const mapa = mapaRef.current;
    const capas = capasRef.current;
    if (!mapa || !capas) return;
    capas.clearLayers();

    const limites: L.LatLngExpression[] = [];

    visibles.forEach((persona) => {
      const latlngs = persona.puntos
        .filter((p) => Number.isFinite(p.latitud) && Number.isFinite(p.longitud))
        .map((p) => [p.latitud, p.longitud] as L.LatLngTuple);
      if (latlngs.length === 0) return;
      limites.push(...latlngs);

      const activo = persona.chofer_id === seleccionado;
      // Leaflet interpreta el tooltip como HTML: el nombre llega del registro del celular.
      const etiqueta = escaparHtml(`${persona.nombre}${persona.municipio ? ' · ' + persona.municipio : ''}`);

      if (latlngs.length > 1) {
        L.polyline(latlngs, {
          color: '#ffffff',
          weight: activo ? 9 : 7,
          opacity: activo ? 0.9 : 0.65,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(capas);
      }

      const linea = L.polyline(latlngs, {
        color: persona.color,
        weight: activo ? 5 : 3,
        opacity: activo ? 1 : 0.86,
        lineCap: 'round',
        lineJoin: 'round',
      })
        .bindTooltip(etiqueta, { sticky: true, direction: 'top', offset: [0, -8] })
        .addTo(capas);
      linea.on('click', () => seleccionRef.current(persona.chofer_id));
      if (activo) linea.bringToFront();

      const ultimo = latlngs[latlngs.length - 1];
      L.circleMarker(ultimo, {
        radius: activo ? 8 : 6,
        color: '#ffffff',
        weight: 2,
        fillColor: persona.color,
        fillOpacity: 1,
      })
        .bindTooltip(etiqueta, { direction: 'top', offset: [0, -8] })
        .on('click', () => seleccionRef.current(persona.chofer_id))
        .addTo(capas);
    });

    const t = window.setTimeout(() => {
      if (limites.length > 1) {
        mapa.fitBounds(L.latLngBounds(limites), { padding: [36, 36] });
      } else if (limites.length === 1) {
        mapa.setView(limites[0], 15);
      }
      mapa.invalidateSize();
    }, 60);
    return () => window.clearTimeout(t);
  }, [visibles, seleccionado]);

  return <div ref={contenedor} style={{ width: '100%', height: '100%', minHeight: 520 }} />;
}
