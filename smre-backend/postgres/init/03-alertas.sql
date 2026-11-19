-- ============================================================
-- Tabla de alertas automáticas (motor de alertas)
-- ============================================================

CREATE TABLE IF NOT EXISTS alertas (
    id          BIGSERIAL PRIMARY KEY,
    tipo        TEXT NOT NULL,        -- parada_prolongada | sin_conexion | ...
    severidad   TEXT NOT NULL DEFAULT 'media',  -- baja | media | alta
    estado      TEXT NOT NULL DEFAULT 'abierta', -- abierta | cerrada
    chofer_id   UUID,
    ruta_id     UUID,
    mensaje     TEXT,
    metadata    JSONB,
    creada_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    resuelta_en TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_alertas_estado
    ON alertas (estado, creada_en DESC);

CREATE INDEX IF NOT EXISTS idx_alertas_chofer
    ON alertas (chofer_id, creada_en DESC);

COMMENT ON TABLE alertas IS 'Alertas generadas por el motor de reglas (paradas, pérdida de señal, etc.)';
