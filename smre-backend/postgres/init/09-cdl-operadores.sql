-- ============================================================
-- Operadores de CDL y bitácora de escaneos por línea de despacho
--
-- El responsable de maleta (rol chofer) NO puede registrar ni sacar
-- maletas del CDL: esas acciones son exclusivas del rol cdl.
-- Cada celular de línea queda vinculado de forma única a un operador.
-- ============================================================

CREATE TABLE IF NOT EXISTS cdl_operadores (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    nombre           TEXT NOT NULL,
    carnet           TEXT NOT NULL,
    linea            INTEGER NOT NULL,
    circunscripcion  INTEGER NOT NULL,
    cdl_id           BIGINT NOT NULL REFERENCES recintos(id),
    codigo_hash      TEXT NOT NULL UNIQUE,
    dispositivo_hash TEXT UNIQUE,
    fingerprint      TEXT,
    modelo           TEXT,
    activo           BOOLEAN NOT NULL DEFAULT TRUE,
    creado_en        TIMESTAMPTZ NOT NULL DEFAULT now(),
    ultimo_acceso    TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS cdl_escaneos (
    id              BIGSERIAL PRIMARY KEY,
    operador_id     UUID NOT NULL REFERENCES cdl_operadores(id),
    operador_nombre TEXT NOT NULL,
    linea           INTEGER NOT NULL,
    circunscripcion INTEGER NOT NULL,
    cdl_id          BIGINT,
    cdl_codigo      TEXT,
    codigo          TEXT NOT NULL,
    modo            TEXT NOT NULL,
    tipo            TEXT NOT NULL,
    estado_anterior TEXT,
    estado_nuevo    TEXT,
    exitoso         BOOLEAN NOT NULL,
    mensaje         TEXT NOT NULL,
    distancia_m     DOUBLE PRECISION,
    latitud         DOUBLE PRECISION,
    longitud        DOUBLE PRECISION,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cdl_escaneos_linea
    ON cdl_escaneos (linea, creado_en DESC);
CREATE INDEX IF NOT EXISTS idx_cdl_escaneos_codigo ON cdl_escaneos (codigo);
CREATE INDEX IF NOT EXISTS idx_cdl_escaneos_operador
    ON cdl_escaneos (operador_id, creado_en DESC);
