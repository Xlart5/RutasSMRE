/**
 * Escapa texto para insertarlo en HTML crudo (tooltips y popups de Leaflet
 * usan innerHTML). Todo dato que venga de la API o de un usuario pasa por aquí.
 */
export function escaparHtml(valor: unknown): string {
  return String(valor ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
