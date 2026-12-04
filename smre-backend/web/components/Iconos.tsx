import type { ReactElement } from 'react';
import type { IconoNav } from '../lib/navegacion';

/** Iconos de trazo de 24×24 que heredan el color del texto. */
type P = { size?: number };
const svg = (size: number, children: ReactElement | ReactElement[]) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" focusable="false">
    {children}
  </svg>
);
const t = { stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };

export const IconPersonas = ({ size = 18 }: P) =>
  svg(size, [
    <circle key="a" cx="9" cy="8" r="3.2" {...t} />,
    <path key="b" d="M3.5 19c.6-3.2 2.8-5 5.5-5s4.9 1.8 5.5 5" {...t} />,
    <path key="c" d="M15.5 5.2a3 3 0 0 1 0 5.6M17.5 14.3c1.7.6 2.7 2.2 3 4.7" {...t} opacity=".7" />,
  ]);
export const IconRecinto = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M4 20V9l8-5 8 5v11" {...t} />,
    <path key="b" d="M9 20v-5h6v5M3 20h18" {...t} />,
    <path key="c" d="m9.5 10.5 1.8 1.8 3.4-3.6" {...t} />,
  ]);
export const IconCaja = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M12 3 4 7.2v9.6L12 21l8-4.2V7.2L12 3Z" {...t} />,
    <path key="b" d="M4.3 7.3 12 11.5l7.7-4.2M12 11.5V21" {...t} />,
  ]);
export const IconBus = ({ size = 18 }: P) =>
  svg(size, [
    <rect key="a" x="4" y="4" width="16" height="13" rx="2.5" {...t} />,
    <path key="b" d="M4 11h16M8 17v2.5M16 17v2.5" {...t} />,
    <circle key="c" cx="8" cy="14" r="1" fill="currentColor" />,
    <circle key="d" cx="16" cy="14" r="1" fill="currentColor" />,
  ]);
export const IconRuta = ({ size = 18 }: P) =>
  svg(size, [
    <circle key="a" cx="5.5" cy="18.5" r="2.2" {...t} />,
    <circle key="b" cx="18.5" cy="5.5" r="2.2" {...t} />,
    <path key="c" d="M7.7 18.5h5.1a3 3 0 0 0 0-6h-1.6a3 3 0 0 1 0-6h5.1" {...t} />,
  ]);
export const IconMapa = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M9 4.5 3.5 6.6v13l5.5-2.1 6 2.1 5.5-2.1v-13L15 6.6l-6-2.1Z" {...t} />,
    <path key="b" d="M9 4.5v13M15 6.6v13" {...t} opacity=".6" />,
  ]);
export const IconVivo = ({ size = 18 }: P) =>
  svg(size, [
    <circle key="a" cx="12" cy="12" r="2.6" fill="currentColor" />,
    <path key="b" d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" {...t} />,
    <path key="c" d="M8.6 8.6a4.8 4.8 0 0 0 0 6.8M15.4 8.6a4.8 4.8 0 0 1 0 6.8" {...t} opacity=".65" />,
  ]);
export const IconMaleta = ({ size = 18 }: P) =>
  svg(size, [
    <rect key="a" x="3.5" y="7.5" width="17" height="12" rx="2.2" {...t} />,
    <path key="b" d="M9 7.5V5.8A1.3 1.3 0 0 1 10.3 4.5h3.4A1.3 1.3 0 0 1 15 5.8v1.7M3.5 12.5h17" {...t} />,
    <path key="c" d="M10.5 12.5v2h3v-2" {...t} />,
  ]);
export const IconAlmacen = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M3.5 20V8.8L12 4l8.5 4.8V20" {...t} />,
    <path key="b" d="M7 20v-7.5h10V20M7 15.5h10M3 20h18" {...t} />,
  ]);
export const IconHistoria = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M3.5 12a8.5 8.5 0 1 0 2.6-6.1" {...t} />,
    <path key="b" d="M3 4.5V9h4.5" {...t} />,
    <path key="c" d="M12 7.5V12l3 2" {...t} />,
  ]);
export const IconReloj = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M4 6.5h4M4 12h7M4 17.5h4" {...t} />,
    <circle key="b" cx="16" cy="12" r="4.5" {...t} />,
    <path key="c" d="M16 9.8V12l1.5 1" {...t} />,
  ]);
export const IconTendencia = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M3.5 17.5 9 11.8l3.4 3.1 7.6-8.4" {...t} />,
    <path key="b" d="M15.5 6.5H20v4.5" {...t} />,
  ]);
export const IconGrafico = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M4 19.5h16" {...t} />,
    <path key="b" d="M7 16v-4M12 16V7M17 16v-6" {...t} strokeWidth={2.4} />,
  ]);
export const IconSenal = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M2.5 8.5a14 14 0 0 1 19 0M5.5 12a9.5 9.5 0 0 1 13 0M8.5 15.5a5 5 0 0 1 7 0" {...t} />,
    <circle key="b" cx="12" cy="19" r="1.4" fill="currentColor" />,
  ]);

export const IconAlerta = ({ size = 18 }: P) =>
  svg(size, [
    <path key="a" d="M18 9.5a6 6 0 1 0-12 0c0 5-2 6.5-2 6.5h16s-2-1.5-2-6.5Z" {...t} />,
    <path key="b" d="M10 19.5a2.2 2.2 0 0 0 4 0" {...t} />,
  ]);

// Interfaz
export const IconBuscar = ({ size = 17 }: P) =>
  svg(size, [<circle key="a" cx="11" cy="11" r="6.5" {...t} />, <path key="b" d="m16 16 4.5 4.5" {...t} />]);
export const IconPanel = ({ size = 18 }: P) =>
  svg(size, [
    <rect key="a" x="3.5" y="4.5" width="17" height="15" rx="2.5" {...t} />,
    <path key="b" d="M9.5 4.5v15" {...t} />,
  ]);
export const IconMenu = ({ size = 19 }: P) => svg(size, <path d="M4 7h16M4 12h16M4 17h16" {...t} strokeWidth={1.9} />);
export const IconCerrar = ({ size = 18 }: P) => svg(size, <path d="m6 6 12 12M18 6 6 18" {...t} strokeWidth={1.9} />);
export const IconSol = ({ size = 17 }: P) =>
  svg(size, [
    <circle key="a" cx="12" cy="12" r="4" {...t} />,
    <path key="b" d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" {...t} />,
  ]);
export const IconLuna = ({ size = 17 }: P) =>
  svg(size, <path d="M20 14.2A8.2 8.2 0 0 1 9.8 4a8.4 8.4 0 1 0 10.2 10.2Z" {...t} />);
export const IconEnter = ({ size = 14 }: P) => svg(size, <path d="M19 5v7a3 3 0 0 1-3 3H6m3.5-3.5L6 15l3.5 3.5" {...t} />);

const POR_NOMBRE: Record<IconoNav, (p: P) => ReactElement> = {
  personas: IconPersonas,
  recinto: IconRecinto,
  caja: IconCaja,
  bus: IconBus,
  ruta: IconRuta,
  mapa: IconMapa,
  vivo: IconVivo,
  maleta: IconMaleta,
  almacen: IconAlmacen,
  historia: IconHistoria,
  reloj: IconReloj,
  tendencia: IconTendencia,
  grafico: IconGrafico,
  senal: IconSenal,
  alerta: IconAlerta,
};

export function IconoModulo({ nombre, size }: { nombre: IconoNav; size?: number }) {
  const C = POR_NOMBRE[nombre];
  return <C size={size} />;
}
