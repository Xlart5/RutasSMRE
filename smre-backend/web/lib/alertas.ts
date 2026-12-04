/** Nombre legible de cada tipo de alerta. */
export const TIPO_ALERTA: Record<string, string> = {
  parada_prolongada: 'Parada prolongada',
  sin_conexion: 'Sin señal GPS',
  exceso_velocidad: 'Exceso de velocidad',
  bateria_baja: 'Batería baja',
  gps_impreciso: 'GPS impreciso',
  maleta_no_asignada: 'Maleta no asignada',
  ruta_desviada: 'Desvío de ruta',
  maleta_fuera_del_recinto: 'Maleta fuera del recinto',
  maleta_otro_vehiculo: 'Maleta de otro vehículo',
  separado_del_vehiculo: 'Separado del vehículo',
  fuera_de_ruta: 'Fuera de ruta',
  sos: 'SOS',
};

/** Color de cada severidad. */
export const SEVERIDAD: Record<string, string> = {
  alta: 'var(--danger-500)',
  media: 'var(--warn-500)',
  baja: 'var(--ok-500)',
};
