import { ValidationOptions, registerDecorator } from 'class-validator';

/** Inicio de una etiqueta o comentario HTML: `<a`, `</`, `<!`, `<?`. */
const ETIQUETA_HTML = /<\s*[a-zA-Z/!?]/;

/**
 * Rechaza textos con etiquetas HTML. Los nombres y mensajes que llegan de los
 * celulares se muestran en el panel (mapas de Leaflet incluidos): aunque el
 * panel escapa, el servidor no debe guardar marcado ejecutable.
 * Permite "<" y ">" sueltos ("velocidad > 80 km/h").
 */
export function SinHtml(opciones?: ValidationOptions) {
  return (objeto: object, propiedad: string) =>
    registerDecorator({
      name: 'sinHtml',
      target: objeto.constructor,
      propertyName: propiedad,
      options: { message: `${propiedad} no puede contener etiquetas HTML`, ...opciones },
      validator: {
        validate: (valor: unknown) => valor == null || typeof valor !== 'string' || !ETIQUETA_HTML.test(valor),
      },
    });
}
