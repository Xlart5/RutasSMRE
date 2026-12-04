import L from 'leaflet';

// Leaflet puede dejar un redibujo del lienzo pendiente (por ejemplo una
// animación de zoom en curso) que se ejecuta cuando el mapa ya se destruyó y
// el lienzo no tiene contexto: "Cannot read properties of undefined
// (reading 'clearRect')". Si el lienzo ya no existe, no hay nada que pintar.
type LienzoInterno = { _ctx?: CanvasRenderingContext2D; _redraw: () => void };
const proto = L.Canvas.prototype as unknown as LienzoInterno;
const redibujarOriginal = proto._redraw;
proto._redraw = function (this: LienzoInterno) {
  if (!this._ctx) return;
  redibujarOriginal.call(this);
};

/**
 * Destruye un mapa quitando primero sus capas, para que ninguna pida un
 * redibujo sobre el lienzo después de que el mapa lo haya borrado.
 */
export function quitarMapa(mapa: L.Map): void {
  mapa.stop();
  const capas: L.Layer[] = [];
  mapa.eachLayer((c) => {
    if (!(c instanceof L.Renderer)) capas.push(c);
  });
  for (const c of capas) mapa.removeLayer(c);
  mapa.remove();
}
