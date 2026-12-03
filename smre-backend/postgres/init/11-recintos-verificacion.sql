-- =============================================================================
-- 11 · Verificación y depuración de recintos (fase 2).
-- La API aplica el mismo esquema al arrancar (RecintosService). Mantener iguales.
--   pendiente | habilitado | observado (no cumple, espera al admin) | depurado
-- =============================================================================
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'recintos_estado_verificacion_valido'
          AND pg_get_constraintdef(oid) LIKE '%observado%'
    ) THEN
        ALTER TABLE recintos DROP CONSTRAINT IF EXISTS recintos_estado_verificacion_valido;
        ALTER TABLE recintos ADD CONSTRAINT recintos_estado_verificacion_valido
            CHECK (estado_verificacion IN ('pendiente', 'habilitado', 'observado', 'depurado'));
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_recintos_estado_verificacion
    ON recintos (estado_verificacion) WHERE tipo = 'recinto';

CREATE TABLE IF NOT EXISTS recinto_eventos (
    id             BIGSERIAL PRIMARY KEY,
    recinto_id     BIGINT NOT NULL REFERENCES recintos(id),
    tipo           TEXT NOT NULL,
    estado_anterior TEXT,
    estado_nuevo   TEXT,
    actor          TEXT,
    detalle        JSONB NOT NULL DEFAULT '{}'::jsonb,
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recinto_eventos_recinto
    ON recinto_eventos (recinto_id, creado_en DESC);

COMMENT ON TABLE recinto_eventos IS
    'Bitácora inmutable: verificacion | habilitado | depurado | rehabilitado | reasignacion_salida | reasignacion_entrada';

INSERT INTO config_logistica (clave, valor, descripcion) VALUES
    ('verificacion_radio_m', 300, 'Distancia máxima (m) entre el notario y el recinto al verificarlo')
ON CONFLICT (clave) DO NOTHING;
