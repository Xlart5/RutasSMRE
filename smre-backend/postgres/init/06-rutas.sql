-- ============================================================
-- Planificación de rutas por recintos electorales
-- Orden óptimo de visita + geometría para seguimiento y proyección
-- ============================================================

-- 1) Rutas planificadas (una por recorrido de un chofer)
CREATE TABLE IF NOT EXISTS rutas (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo          TEXT NOT NULL UNIQUE,
    nombre          TEXT NOT NULL,
    chofer_id       UUID,
    estado          TEXT NOT NULL DEFAULT 'planificada',
                    -- planificada | en_curso | completada | cancelada
    origen_lat      DOUBLE PRECISION,
    origen_lon      DOUBLE PRECISION,
    origen          geography(Point, 4326),
    geometria       geography(LineString, 4326),
    distancia_km    DOUBLE PRECISION,
    duracion_min    DOUBLE PRECISION,
    optimizada      BOOLEAN NOT NULL DEFAULT TRUE,
    creada_por      TEXT,
    creada_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizada_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rutas_chofer ON rutas (chofer_id, creada_en DESC);
CREATE INDEX IF NOT EXISTS idx_rutas_estado ON rutas (estado, creada_en DESC);

COMMENT ON TABLE rutas IS
    'Rutas planificadas: orden de visita a recintos y geometría de seguimiento';

-- 2) Paradas ordenadas de cada ruta
CREATE TABLE IF NOT EXISTS ruta_paradas (
    id                          BIGSERIAL PRIMARY KEY,
    ruta_id                     UUID NOT NULL REFERENCES rutas(id) ON DELETE CASCADE,
    recinto_id                  BIGINT NOT NULL REFERENCES recintos(id),
    orden                       INT NOT NULL,
    estado                      TEXT NOT NULL DEFAULT 'pendiente',
                                -- pendiente | llegado | omitido
    distancia_desde_anterior_km DOUBLE PRECISION,
    eta_minutos                 DOUBLE PRECISION,
    llegada_en                  TIMESTAMPTZ,
    UNIQUE (ruta_id, orden),
    UNIQUE (ruta_id, recinto_id)
);

CREATE INDEX IF NOT EXISTS idx_ruta_paradas_ruta
    ON ruta_paradas (ruta_id, orden);

COMMENT ON TABLE ruta_paradas IS
    'Secuencia ordenada de recintos que debe visitar una ruta';

-- 3) Recintos de demostración en Punata (idempotente)
--    Coordenadas aproximadas para el escenario de prueba.
INSERT INTO recintos (codigo, nombre, direccion, latitud, longitud, posicion)
VALUES
  ('REC-PUN-01', 'Unidad Educativa Punata', 'Punata, Cochabamba',
   -17.54620, -65.83460, ST_SetSRID(ST_MakePoint(-65.83460, -17.54620), 4326)::geography),
  ('REC-PUN-02', 'Colegio Nacional Punata', 'Punata, Cochabamba',
   -17.54910, -65.83120, ST_SetSRID(ST_MakePoint(-65.83120, -17.54910), 4326)::geography),
  ('REC-PUN-03', 'Unidad Educativa San José', 'Punata, Cochabamba',
   -17.54380, -65.82990, ST_SetSRID(ST_MakePoint(-65.82990, -17.54380), 4326)::geography),
  ('REC-PUN-04', 'Recinto Electoral Punata Centro', 'Punata, Cochabamba',
   -17.54800, -65.83680, ST_SetSRID(ST_MakePoint(-65.83680, -17.54800), 4326)::geography)
ON CONFLICT (codigo) DO NOTHING;
