/**
 * Fase 3 · asignación de mesas (maletas) a notarios. Mismo contenido que
 * `postgres/init/12-asignacion.sql` (que solo corre al crear el volumen); la
 * API lo aplica al arrancar. Mantener ambos iguales.
 *
 * Cada propuesta es un "lote": se genera como borrador, se puede ajustar a
 * mano y al confirmarla se copia a notarios/mesas/maletas. Al confirmar se
 * guarda una foto del estado anterior para poder revertir.
 */
export const ESQUEMA_ASIGNACION = `
CREATE TABLE IF NOT EXISTS asignacion_lotes (
    id             BIGSERIAL PRIMARY KEY,
    estado         TEXT NOT NULL DEFAULT 'borrador',
    parametros     JSONB NOT NULL DEFAULT '{}'::jsonb,
    metricas       JSONB NOT NULL DEFAULT '{}'::jsonb,
    advertencias   JSONB NOT NULL DEFAULT '[]'::jsonb,
    snapshot       JSONB,
    creado_por     TEXT,
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    confirmado_por TEXT,
    confirmado_en  TIMESTAMPTZ,
    revertido_en   TIMESTAMPTZ,
    CONSTRAINT asignacion_lotes_estado_valido CHECK (estado IN (
        'borrador', 'confirmado', 'descartado', 'revertido'
    ))
);

CREATE TABLE IF NOT EXISTS asignacion_detalle (
    lote_id      BIGINT NOT NULL REFERENCES asignacion_lotes(id) ON DELETE CASCADE,
    mesa_id      BIGINT NOT NULL REFERENCES mesas(id) ON DELETE CASCADE,
    notario_id   UUID NOT NULL REFERENCES notarios(id),
    recinto_id   BIGINT NOT NULL REFERENCES recintos(id),
    distancia_km DOUBLE PRECISION,
    PRIMARY KEY (lote_id, mesa_id)
);

CREATE INDEX IF NOT EXISTS idx_asignacion_detalle_notario
    ON asignacion_detalle (lote_id, notario_id);

CREATE INDEX IF NOT EXISTS idx_mesas_recinto ON mesas (recinto_id, numero);
`;
