/**
 * Panel historico de maletas electorales del departamento de Cochabamba.
 *
 * Una maleta electoral equivale a una mesa de sufragio, por lo que el
 * conteo de mesas de las hojas oficiales del OEP es el conteo de maletas.
 * Cada fila de esas hojas corresponde a una mesa; el numero de filas por
 * municipio es, por tanto, el numero de maletas de ese municipio.
 *
 * Fuente primaria: Organo Electoral Plurinacional (datos publicos).
 * Panel: 48 municipios x 8 elecciones = 384 posiciones, 382 con dato.
 *
 * Dos posiciones de 2014 se dejan en null por comparabilidad territorial:
 *   - Raqaypampa no existia como municipio (se creo en 2017 a partir de
 *     territorio de Mizque).
 *   - Mizque 2014 incluye ese territorio, por lo que no es comparable con la
 *     serie posterior del municipio.
 */

export type TipoEleccion = 'general' | 'subnacional' | 'judicial';

export interface Eleccion {
  anio: number;
  tipo: TipoEleccion;
  nombre: string;
  fuente: string;
}

export const ELECCIONES: Eleccion[] = [
  {
    anio: 2014,
    tipo: 'general',
    nombre: 'Generales 2014',
    fuente: 'OEP - habilitados_por_mesa.pdf (una fila por mesa)',
  },
  {
    anio: 2017,
    tipo: 'judicial',
    nombre: 'Judiciales 2017',
    fuente: 'OEP - estadisticas_elecciones_judiciales_2017.xlsx (hoja por mesa)',
  },
  {
    anio: 2019,
    tipo: 'general',
    nombre: 'Generales 2019 (anuladas)',
    fuente: 'OEP - Estadisticas_Nacional_EG_2019.xlsx (hoja por mesa)',
  },
  {
    anio: 2020,
    tipo: 'general',
    nombre: 'Generales 2020',
    fuente: 'OEP - ESTADISTICAS_NACIONAL_EG_2020.xlsx (hoja por mesa)',
  },
  {
    anio: 2021,
    tipo: 'subnacional',
    nombre: 'Subnacionales 2021',
    fuente: 'OEP - ESTADISTICAS_EDRM_2021.xlsx (hoja por mesa)',
  },
  {
    anio: 2024,
    tipo: 'judicial',
    nombre: 'Judiciales 2024',
    fuente: 'OEP - ESTADISTICAS_NACIONAL_EAJ_2024_OFICIAL_ACTUALIZADO.xlsx (hoja por mesa)',
  },
  {
    anio: 2025,
    tipo: 'general',
    nombre: 'Generales 2025',
    fuente: 'OEP - Separata de recintos y mesas de Cochabamba 2025 (PDF)',
  },
  {
    anio: 2026,
    tipo: 'subnacional',
    nombre: 'Subnacionales 2026',
    fuente: 'OEP - Mesas de sufragio 2026 Cochabamba (PDF)',
  },
];

/** Total departamental verificado en cada eleccion. */
export const TOTALES_DEPARTAMENTO: number[] = [
  5015, 5559, 6134, 6390, 6483, 6224, 6199, 6060,
];

/** null = posicion sin dato comparable (ver nota de cabecera). */
export type ValorMaletas = number | null;

/** Serie por municipio, en el mismo orden que ELECCIONES. */
export const SERIES: Record<string, ValorMaletas[]> = {
  'Aiquile': [61, 66, 69, 69, 71, 70, 69, 66],
  'Alalay': [6, 8, 8, 7, 7, 6, 6, 6],
  'Anzaldo': [17, 19, 19, 19, 19, 17, 17, 16],
  'Arani': [30, 33, 36, 35, 37, 34, 34, 33],
  'Arbieto': [29, 40, 42, 43, 45, 45, 45, 46],
  'Arque': [23, 22, 23, 23, 24, 21, 22, 21],
  'Ayopaya': [44, 52, 57, 57, 61, 55, 57, 54],
  'Bolivar': [19, 20, 21, 21, 22, 19, 19, 19],
  'Capinota': [51, 58, 62, 65, 65, 63, 64, 62],
  'Chimore': [61, 66, 77, 83, 84, 85, 76, 74],
  'Cliza': [60, 66, 75, 75, 75, 71, 72, 67],
  'Cocapata': [33, 38, 42, 45, 49, 47, 48, 51],
  'Cochabamba': [1979, 2166, 2364, 2457, 2460, 2339, 2314, 2235],
  'Colcapirhua': [150, 166, 182, 190, 194, 191, 199, 198],
  'Colomi': [52, 57, 63, 66, 67, 67, 65, 65],
  'Entre Rios': [83, 100, 112, 125, 125, 126, 130, 132],
  'Mizque': [null, 51, 56, 56, 60, 56, 56, 53],
  'Morochata': [29, 32, 33, 33, 34, 33, 32, 32],
  'Omereque': [14, 16, 15, 16, 17, 16, 15, 15],
  'Pasorapa': [8, 11, 11, 10, 10, 10, 9, 9],
  'Pocona': [25, 31, 34, 34, 35, 33, 33, 30],
  'Pojo': [27, 29, 30, 30, 31, 33, 33, 33],
  'Puerto Villarroel': [124, 141, 162, 178, 182, 177, 188, 187],
  'Punata': [99, 103, 120, 121, 124, 117, 116, 111],
  'Quillacollo': [430, 472, 534, 551, 562, 538, 545, 533],
  'Raqaypampa': [null, 18, 18, 19, 18, 16, 16, 15],
  'Sacaba': [486, 549, 629, 664, 669, 648, 650, 649],
  'Sacabamba': [12, 13, 12, 12, 12, 12, 11, 11],
  'San Benito': [39, 44, 45, 46, 48, 45, 35, 33],
  'Santivanez': [22, 23, 25, 26, 26, 26, 26, 26],
  'Shinahota': [55, 69, 75, 80, 82, 84, 84, 85],
  'Sicaya': [7, 8, 9, 10, 10, 8, 9, 8],
  'Sipesipe': [116, 134, 154, 165, 165, 160, 154, 150],
  'Tacachi': [3, 3, 3, 3, 4, 4, 4, 4],
  'Tacopaya': [23, 25, 25, 25, 25, 22, 21, 21],
  'Tapacari': [55, 59, 61, 60, 62, 60, 59, 58],
  'Tarata': [28, 32, 35, 34, 36, 34, 35, 33],
  'Tiquipaya': [150, 169, 189, 200, 205, 198, 204, 200],
  'Tiraque': [52, 56, 58, 60, 64, 55, 56, 54],
  'Toco': [14, 18, 18, 18, 19, 17, 17, 17],
  'Tolata': [20, 23, 22, 24, 23, 24, 24, 23],
  'Totora': [36, 38, 40, 40, 44, 43, 43, 41],
  'Vacas': [21, 23, 25, 24, 25, 22, 21, 21],
  'Vila Vila': [8, 9, 9, 10, 10, 10, 10, 10],
  'Villa Gualberto Villarroel': [5, 5, 5, 5, 5, 4, 4, 4],
  'Villa Rivero': [25, 26, 25, 25, 26, 24, 24, 22],
  'Villa Tunari': [180, 196, 223, 238, 245, 248, 252, 254],
  'Vinto': [142, 156, 182, 193, 200, 191, 176, 173],
};

export const MUNICIPIOS: string[] = Object.keys(SERIES);
