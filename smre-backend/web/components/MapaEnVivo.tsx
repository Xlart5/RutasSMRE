import L from 'leaflet';
import { quitarMapa } from './quitarMapa';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';

export type PuntoEnVivo = {
  id: string;
  lat: number;
  lon: number;
  color: string;
  titulo: string;
  detalle?: string;
  alerta?: boolean;
};

type Props = {
  puntos: PuntoEnVivo[];
  seleccionado?: string | null;
  onSeleccionar?: (id: string) => void;
  alto?: number;
};

const escapar = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Por debajo de este zoom los puntos se agrupan por cuadrícula. */
const ZOOM_AGRUPAR = 12;
const CELDA_PX = 48;

/**
 * Mapa del despliegue: ~1 400 notarios (o ~350 vehículos) en canvas. Con poco
 * zoom se agrupan en burbujas con la cantidad (roja si alguno tiene alerta);
 * al acercarse se ven uno por uno. Se redibuja al mover el mapa y cuando
 * llegan posiciones nuevas, sin recrear el mapa.
 */
export default function MapaEnVivo({ puntos, seleccionado, onSeleccionar, alto = 520 }: Props) {
  const contenedor = useRef<HTMLDivElement>(null);
  const mapaRef = useRef<L.Map | null>(null);
  const capaRef = useRef<L.LayerGroup | null>(null);
  // Un solo lienzo para todo: crear uno por redibujo apila canvases y el de
  // arriba (vacío) se queda con los clics y los tooltips.
  const rendererRef = useRef<L.Canvas | null>(null);
  const datos = useRef({ puntos, seleccionado });
  datos.current = { puntos, seleccionado };
  const seleccionRef = useRef(onSeleccionar);
  seleccionRef.current = onSeleccionar;
  const encuadrado = useRef(false);

  const dibujar = () => {
    const mapa = mapaRef.current;
    const capa = capaRef.current;
    if (!mapa || !capa) return;
    capa.clearLayers();
    const { puntos: lista, seleccionado: sel } = datos.current;
    const renderer = rendererRef.current!;
    const visibles = mapa.getBounds().pad(0.2);

    if (mapa.getZoom() < ZOOM_AGRUPAR) {
      const celdas = new Map<string, PuntoEnVivo[]>();
      for (const p of lista) {
        if (!visibles.contains([p.lat, p.lon])) continue;
        const px = mapa.latLngToLayerPoint([p.lat, p.lon]);
        const k = `${Math.floor(px.x / CELDA_PX)}:${Math.floor(px.y / CELDA_PX)}`;
        celdas.set(k, [...(celdas.get(k) ?? []), p]);
      }
      for (const grupo of Array.from(celdas.values())) {
        if (grupo.length === 1 && grupo[0].id !== sel) {
          punto(grupo[0], false);
          continue;
        }
        const lat = grupo.reduce((t, p) => t + p.lat, 0) / grupo.length;
        const lon = grupo.reduce((t, p) => t + p.lon, 0) / grupo.length;
        const alertas = grupo.filter((p) => p.alerta).length;
        L.circleMarker([lat, lon], {
          renderer,
          radius: Math.min(26, 9 + Math.sqrt(grupo.length) * 2.2),
          weight: 2,
          color: '#ffffff',
          fillColor: alertas ? '#b91c1c' : '#1d3f7a',
          fillOpacity: 0.85,
        })
          .bindTooltip(
            `<strong>${grupo.length}</strong> en esta zona${alertas ? `<br/>${alertas} con alerta` : ''}<br/><small>Acerque para ver cada uno</small>`,
          )
          .on('click', () => mapa.setView([lat, lon], Math.min(mapa.getZoom() + 2, 16)))
          .addTo(capa);
      }
    } else {
      for (const p of lista) if (visibles.contains([p.lat, p.lon])) punto(p, p.id === sel);
    }

    function punto(p: PuntoEnVivo, activo: boolean) {
      L.circleMarker([p.lat, p.lon], {
        renderer,
        radius: activo ? 10 : p.alerta ? 8 : 6,
        weight: activo || p.alerta ? 3 : 1.5,
        color: p.alerta ? '#b91c1c' : activo ? '#0a1a33' : '#ffffff',
        fillColor: p.color,
        fillOpacity: 0.95,
      })
        .bindTooltip(`<strong>${escapar(p.titulo)}</strong>${p.detalle ? `<br/>${escapar(p.detalle)}` : ''}`)
        .on('click', () => seleccionRef.current?.(p.id))
        .addTo(capa!);
    }
  };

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
    rendererRef.current = L.canvas({ padding: 0.3 });
    mapa.on('moveend zoomend', dibujar);
    const ro = new ResizeObserver(() => mapa.invalidateSize());
    ro.observe(contenedor.current);
    return () => {
      ro.disconnect();
      quitarMapa(mapa);
      mapaRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const mapa = mapaRef.current;
    if (!mapa) return;
    // Encuadre inicial una sola vez: luego el operador decide dónde mirar.
    if (!encuadrado.current && puntos.length) {
      encuadrado.current = true;
      mapa.fitBounds(L.latLngBounds(puntos.map((p) => [p.lat, p.lon] as [number, number])), { padding: [30, 30], maxZoom: 13 });
    }
    const elegido = puntos.find((p) => p.id === seleccionado);
    if (elegido && !mapa.getBounds().contains([elegido.lat, elegido.lon])) {
      mapa.setView([elegido.lat, elegido.lon], Math.max(mapa.getZoom(), 13));
    }
    dibujar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [puntos, seleccionado]);

  return <div ref={contenedor} style={{ height: alto, borderRadius: 12, overflow: 'hidden' }} aria-label="Mapa del despliegue en vivo" role="region" />;
}
