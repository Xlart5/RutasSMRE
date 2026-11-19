-- ============================================================
-- Tabla de puntos GPS con PostGIS (trazado fluido en tiempo real)
-- ============================================================

CREATE TABLE IF NOT EXISTS puntos_gps (
    id               BIGSERIAL PRIMARY KEY,
    event_id         UUID NOT NULL UNIQUE,          -- idempotencia para offline
    chofer_id        UUID NOT NULL,
    ruta_id          UUID,
    dispositivo_id   TEXT,
    posicion         geography(Point, 4326) NOT NULL,
    latitud          DOUBLE PRECISION NOT NULL,
    longitud         DOUBLE PRECISION NOT NULL,
    velocidad_kmh    DOUBLE PRECISION DEFAULT 0,
    precision_metros DOUBLE PRECISION,
    bateria_pct      SMALLINT,
    conectado        BOOLEAN DEFAULT TRUE,
    timestamp_evento TIMESTAMPTZ NOT NULL,
    fecha_creacion   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Índices para consultas rápidas de historial y tiempo real
CREATE INDEX IF NOT EXISTS idx_puntos_gps_chofer_ts
    ON puntos_gps (chofer_id, timestamp_evento DESC);

CREATE INDEX IF NOT EXISTS idx_puntos_gps_ruta_ts
    ON puntos_gps (ruta_id, timestamp_evento DESC);

-- Índice geoespacial (búsquedas por cercanía / bounding box)
CREATE INDEX IF NOT EXISTS idx_puntos_gps_pos
    ON puntos_gps USING GIST (posicion);

COMMENT ON TABLE puntos_gps IS 'Puntos GPS capturados cada ~0.3s por la app del chofer';
COMMENT ON COLUMN puntos_gps.event_id IS 'UUID generado en el cliente; evita duplicados al sincronizar offline';
COMMENT ON COLUMN puntos_gps.posicion IS 'Geografía PostGIS (lon/lat, SRID 4326)';
