/**
 * Mapa de navegación del panel, en el orden del flujo electoral.
 * Lo usan la barra lateral, la ruta de migas del encabezado y el buscador
 * rápido (Ctrl+K): un solo lugar para agregar, quitar o renombrar módulos.
 */

export type IconoNav =
  | 'personas'
  | 'recinto'
  | 'caja'
  | 'bus'
  | 'ruta'
  | 'mapa'
  | 'vivo'
  | 'maleta'
  | 'almacen'
  | 'historia'
  | 'reloj'
  | 'tendencia'
  | 'grafico'
  | 'senal'
  | 'alerta';

export type ItemNav = {
  href: string;
  titulo: string;
  /** Una línea que dice qué se hace en la página (buscador y ayuda). */
  descripcion: string;
  icono: IconoNav;
  /** Palabras extra para encontrarla en el buscador. */
  claves?: string;
};

export type GrupoNav = {
  id: string;
  titulo: string;
  /** true: los módulos son pasos que se siguen en orden (se numeran). */
  secuencia?: boolean;
  items: ItemNav[];
};

export const NAVEGACION: GrupoNav[] = [
  {
    id: 'preparacion',
    titulo: 'Preparación',
    secuencia: true,
    items: [
      { href: '/notarios', titulo: 'Notarios', descripcion: 'Registro, domicilio y vínculo con la app', icono: 'personas', claves: 'personal ci domicilio importar' },
      { href: '/recintos', titulo: 'Recintos', descripcion: 'Verificación, habilitación y depuración', icono: 'recinto', claves: 'verificar depurar checklist' },
      { href: '/asignacion', titulo: 'Notarios responsables', descripcion: 'Quién lleva las maletas de cada recinto', icono: 'caja', claves: 'asignacion maletas lotes cercania' },
      { href: '/ugle', titulo: 'Vehículos UGLE', descripcion: 'Parque vehicular y capacidad de carga', icono: 'bus', claves: 'flota placa modelo chofer' },
      { href: '/ruteo', titulo: 'Generación de rutas', descripcion: 'Rutas con cada notario y todas sus maletas', icono: 'ruta', claves: 'ruteo vehiculos plan' },
    ],
  },
  {
    id: 'operacion',
    titulo: 'Operación',
    items: [
      { href: '/', titulo: 'Mapa en vivo', descripcion: 'Posición actual de los dispositivos', icono: 'mapa', claves: 'gps tiempo real inicio' },
      { href: '/alertas', titulo: 'Alertas', descripcion: 'Alertas por zona y por dispositivo', icono: 'alerta', claves: 'avisos sos incidentes' },
      { href: '/despliegue', titulo: 'Despliegue', descripcion: 'Notarios en ruta, separaciones y alertas', icono: 'vivo', claves: 'dia eleccion alertas separados' },
      { href: '/maletas', titulo: 'Maletas', descripcion: 'Estado y cadena de custodia', icono: 'maleta', claves: 'qr custodia acta' },
      { href: '/cdl', titulo: 'Despacho en CDL', descripcion: 'Entrega y recepción de maletas en el CDL', icono: 'almacen', claves: 'cdl escaneo despacho' },
    ],
  },
  {
    id: 'seguimiento',
    titulo: 'Seguimiento y análisis',
    items: [
      { href: '/cronologia', titulo: 'Cronología', descripcion: 'El día de un notario, con reproducción', icono: 'reloj', claves: 'timeline paradas recorrido' },
      { href: '/historial', titulo: 'Historial', descripcion: 'Recorridos registrados y exportación', icono: 'historia', claves: 'auditoria exportar' },
      { href: '/rutas', titulo: 'Rutas por responsable', descripcion: 'Ruta planificada de cada celular a su recinto', icono: 'ruta', claves: 'responsable celular' },
      { href: '/prediccion', titulo: 'Predicción', descripcion: 'Maletas necesarias por recinto', icono: 'tendencia', claves: 'modelo estimacion' },
      { href: '/grafana', titulo: 'Analítica', descripcion: 'Tableros de Grafana', icono: 'grafico', claves: 'grafana tableros metricas' },
    ],
  },
  {
    id: 'sistema',
    titulo: 'Sistema',
    items: [
      { href: '/conexion', titulo: 'Conexión móvil', descripcion: 'Enlace de las apps con el servidor', icono: 'senal', claves: 'apk qr servidor soporte' },
    ],
  },
];

export const TODOS = NAVEGACION.flatMap((g) => g.items.map((item) => ({ ...item, grupo: g })));

/** Módulo activo para una ruta ("/" solo coincide consigo misma). */
export function moduloActivo(pathname: string) {
  return (
    TODOS.find((m) => m.href !== '/' && (pathname === m.href || pathname.startsWith(`${m.href}/`))) ??
    TODOS.find((m) => m.href === pathname) ??
    null
  );
}

/** Búsqueda sin acentos ni mayúsculas, por título, descripción, grupo y claves. */
const normalizar = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function buscarModulos(texto: string) {
  const q = normalizar(texto.trim());
  if (!q) return TODOS;
  const palabras = q.split(/\s+/);
  return TODOS.map((m) => {
    const titulo = normalizar(m.titulo);
    const resto = normalizar(`${m.descripcion} ${m.grupo.titulo} ${m.claves ?? ''}`);
    if (!palabras.every((p) => titulo.includes(p) || resto.includes(p))) return null;
    // Primero los que empiezan igual, luego los que lo tienen en el título.
    const puntaje = titulo.startsWith(q) ? 0 : palabras.every((p) => titulo.includes(p)) ? 1 : 2;
    return { m, puntaje };
  })
    .filter((x): x is { m: (typeof TODOS)[number]; puntaje: number } => x !== null)
    .sort((a, b) => a.puntaje - b.puntaje)
    .map((x) => x.m);
}
