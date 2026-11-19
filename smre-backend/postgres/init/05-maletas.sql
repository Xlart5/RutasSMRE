-- ============================================================
-- Módulo de maletas electorales: recintos, maletas y eventos
-- Trazabilidad QR + actas + geocerca por recinto
-- ============================================================

-- 1) Recintos electorales (destino de cada maleta)
CREATE TABLE IF NOT EXISTS recintos (
    id          BIGSERIAL PRIMARY KEY,
    codigo      TEXT NOT NULL UNIQUE,
    nombre      TEXT NOT NULL,
    direccion   TEXT,
    latitud     DOUBLE PRECISION,
    longitud    DOUBLE PRECISION,
    posicion    geography(Point, 4326),
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recintos_posicion ON recintos USING GIST (posicion);

COMMENT ON TABLE recintos IS 'Recintos electorales destino de las maletas';

-- 2) Maletas electorales (una por acta/ánfora)
CREATE TABLE IF NOT EXISTS maletas (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    codigo_qr       TEXT NOT NULL UNIQUE,
    recinto_id      BIGINT REFERENCES recintos(id),
    ruta_id         UUID,
    chofer_id       UUID,
    estado          TEXT NOT NULL DEFAULT 'armada',
                    -- armada | entregada | recogida | verificada
    descripcion     TEXT,
    acta_key        TEXT,             -- clave del objeto (acta de entrega)
    acta_mime       TEXT,
    acta_recojo_key TEXT,             -- clave del objeto (acta de recojo)
    acta_recojo_mime TEXT,
    creada_por      TEXT,
    creada_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizada_en  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_maletas_estado ON maletas (estado);
CREATE INDEX IF NOT EXISTS idx_maletas_ruta ON maletas (ruta_id);
CREATE INDEX IF NOT EXISTS idx_maletas_chofer ON maletas (chofer_id);
CREATE INDEX IF NOT EXISTS idx_maletas_recinto ON maletas (recinto_id);

COMMENT ON TABLE maletas IS 'Maletas electorales trazadas por código QR';

-- 3) Eventos inmutables de trazabilidad (entrega, recojo, verificación)
CREATE TABLE IF NOT EXISTS maleta_eventos (
    id              BIGSERIAL PRIMARY KEY,
    maleta_id       UUID NOT NULL REFERENCES maletas(id) ON DELETE CASCADE,
    tipo            TEXT NOT NULL,
                    -- entrega | recojo | verificacion | observacion
    estado_anterior TEXT,
    estado_nuevo    TEXT,
    latitud         DOUBLE PRECISION,
    longitud        DOUBLE PRECISION,
    posicion        geography(Point, 4326),
    actor           TEXT,
    foto_key        TEXT,
    foto_mime       TEXT,
    observaciones   TEXT,
    metadata        JSONB,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_maleta_eventos_maleta
    ON maleta_eventos (maleta_id, creado_en DESC);

COMMENT ON TABLE maleta_eventos IS 'Bitácora inmutable de eventos de cada maleta electoral';

-- 4) Recintos de demostración (idempotente)
INSERT INTO recintos (codigo, nombre, direccion, latitud, longitud, posicion)
VALUES
  ('REC-001', 'Colegio Nacional Sucre', 'Calle Sucre esq. Bolívar, Cochabamba',
   -17.3935, -66.1568, ST_SetSRID(ST_MakePoint(-66.1568, -17.3935), 4326)::geography),
  ('REC-002', 'Unidad Educativa Bolivia', 'Av. América Este, Cochabamba',
   -17.3812, -66.1489, ST_SetSRID(ST_MakePoint(-66.1489, -17.3812), 4326)::geography),
  ('REC-003', 'Colegio San Agustín', 'Calle 25 de Mayo, Cochabamba',
   -17.3971, -66.1620, ST_SetSRID(ST_MakePoint(-66.1620, -17.3971), 4326)::geography)
ON CONFLICT (codigo) DO NOTHING;
