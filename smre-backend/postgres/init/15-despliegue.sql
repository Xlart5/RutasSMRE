-- =============================================================================
-- 15 · Día de despliegue: posición actual por celular y viaje del notario (fase 6).
-- La API aplica el mismo esquema al arrancar (DespliegueService). Mantener iguales.
-- =============================================================================
CREATE TABLE IF NOT EXISTS posiciones_actuales (
    chofer_id      UUID PRIMARY KEY,
    notario_id     UUID REFERENCES notarios(id) ON DELETE SET NULL,
    ruta_id        UUID REFERENCES rutas(id) ON DELETE SET NULL,
    latitud        DOUBLE PRECISION NOT NULL,
    longitud       DOUBLE PRECISION NOT NULL,
    velocidad_kmh  DOUBLE PRECISION,
    precision_m    DOUBLE PRECISION,
    bateria_pct    SMALLINT,
    ts_evento      TIMESTAMPTZ NOT NULL,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_posiciones_actuales_ruta ON posiciones_actuales (ruta_id);

ALTER TABLE notarios ADD COLUMN IF NOT EXISTS viaje_iniciado_en TIMESTAMPTZ;
ALTER TABLE notarios ADD COLUMN IF NOT EXISTS viaje_finalizado_en TIMESTAMPTZ;

-- Índice compacto por tiempo: el historial filtra por fechas y la tabla crece
-- con millones de puntos el día de la elección.
CREATE INDEX IF NOT EXISTS idx_puntos_gps_ts_brin ON puntos_gps USING BRIN (timestamp_evento);

INSERT INTO config_logistica (clave, valor, descripcion) VALUES
    ('separacion_max_km', 3, 'Distancia (km) a partir de la cual un notario se considera separado de su vehículo'),
    ('fuera_de_ruta_km', 5, 'Distancia (km) al recorrido a partir de la cual un notario está fuera de ruta'),
    ('sin_senal_min', 5, 'Minutos sin posición para considerar que un notario no tiene señal')
ON CONFLICT (clave) DO NOTHING;
