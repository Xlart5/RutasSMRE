-- =============================================================================
-- 10 · Notarios electorales, mesas, verificación de recintos y parámetros de
-- logística.
--
-- El usuario de la app móvil es el NOTARIO ELECTORAL (no el chofer). Para no
-- romper datos históricos, `puntos_gps.chofer_id`, `maletas.chofer_id` y
-- `dispositivos.chofer_id` siguen existiendo: su valor es el identificador que
-- la app deriva del dispositivo y se guarda en `notarios.chofer_id`. Es decir,
-- chofer_id (histórico) == notarios.chofer_id == id del móvil del notario.
--
-- Idempotente: se puede aplicar sobre una base existente. La API ejecuta el
-- mismo esquema al arrancar (NotariosService.onModuleInit); mantener ambos
-- iguales.
-- =============================================================================

CREATE TABLE IF NOT EXISTS notarios (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ci                  TEXT NOT NULL UNIQUE,
    nombres             TEXT NOT NULL,
    apellidos           TEXT NOT NULL DEFAULT '',
    telefono            TEXT,
    correo              TEXT,
    domicilio_direccion TEXT,
    domicilio_lat       DOUBLE PRECISION,
    domicilio_lon       DOUBLE PRECISION,
    domicilio           geography(Point, 4326),
    provincia           TEXT,
    municipio           TEXT,
    circunscripcion     INTEGER,
    recinto_id          BIGINT REFERENCES recintos(id),
    chofer_id           UUID UNIQUE,
    dispositivo_id      UUID,
    estado              TEXT NOT NULL DEFAULT 'registrado',
    observaciones       TEXT,
    creado_por          TEXT,
    creado_en           TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT notarios_estado_valido CHECK (estado IN (
        'registrado', 'app_vinculada', 'asignado', 'activo', 'finalizado', 'baja'
    ))
);

CREATE INDEX IF NOT EXISTS idx_notarios_domicilio ON notarios USING GIST (domicilio);
CREATE INDEX IF NOT EXISTS idx_notarios_estado ON notarios (estado);
CREATE INDEX IF NOT EXISTS idx_notarios_territorio ON notarios (provincia, municipio);
CREATE INDEX IF NOT EXISTS idx_notarios_recinto ON notarios (recinto_id);

COMMENT ON TABLE notarios IS
    'Notarios electorales: usuarios de la app móvil, viajan con sus maletas';
COMMENT ON COLUMN notarios.chofer_id IS
    'Identificador del móvil (igual a dispositivos.chofer_id y puntos_gps.chofer_id)';
COMMENT ON COLUMN notarios.estado IS
    'registrado | app_vinculada | asignado | activo | finalizado | baja';

-- Recintos: verificación previa y depuración ----------------------------------
ALTER TABLE recintos ADD COLUMN IF NOT EXISTS num_mesas INTEGER;
ALTER TABLE recintos ADD COLUMN IF NOT EXISTS estado_verificacion TEXT NOT NULL DEFAULT 'pendiente';
ALTER TABLE recintos ADD COLUMN IF NOT EXISTS motivo_depuracion TEXT;
ALTER TABLE recintos ADD COLUMN IF NOT EXISTS verificado_por TEXT;
ALTER TABLE recintos ADD COLUMN IF NOT EXISTS verificado_en TIMESTAMPTZ;
ALTER TABLE recintos ADD COLUMN IF NOT EXISTS recinto_reemplazo_id BIGINT REFERENCES recintos(id);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'recintos_estado_verificacion_valido'
    ) THEN
        ALTER TABLE recintos ADD CONSTRAINT recintos_estado_verificacion_valido
            CHECK (estado_verificacion IN ('pendiente', 'habilitado', 'depurado'));
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS recinto_verificaciones (
    id            BIGSERIAL PRIMARY KEY,
    recinto_id    BIGINT NOT NULL REFERENCES recintos(id),
    notario_id    UUID REFERENCES notarios(id),
    checklist     JSONB NOT NULL DEFAULT '{}'::jsonb,
    cumple        BOOLEAN NOT NULL,
    observaciones TEXT,
    fotos         JSONB NOT NULL DEFAULT '[]'::jsonb,
    latitud       DOUBLE PRECISION,
    longitud      DOUBLE PRECISION,
    distancia_m   DOUBLE PRECISION,
    actor         TEXT,
    creado_en     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recinto_verificaciones_recinto
    ON recinto_verificaciones (recinto_id, creado_en DESC);

-- Mesas: una mesa = una maleta electoral -------------------------------------
CREATE TABLE IF NOT EXISTS mesas (
    id          BIGSERIAL PRIMARY KEY,
    recinto_id  BIGINT NOT NULL REFERENCES recintos(id),
    numero      INTEGER NOT NULL,
    maleta_id   UUID UNIQUE REFERENCES maletas(id),
    notario_id  UUID REFERENCES notarios(id),
    creado_en   TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (recinto_id, numero)
);

CREATE INDEX IF NOT EXISTS idx_mesas_notario ON mesas (notario_id);

-- Maletas: notario responsable, mesa y dimensiones ---------------------------
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS notario_id UUID REFERENCES notarios(id);
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS mesa_id BIGINT REFERENCES mesas(id);
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS largo_cm DOUBLE PRECISION;
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS ancho_cm DOUBLE PRECISION;
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS alto_cm DOUBLE PRECISION;
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS peso_kg DOUBLE PRECISION;

CREATE INDEX IF NOT EXISTS idx_maletas_notario ON maletas (notario_id);

COMMENT ON COLUMN maletas.largo_cm IS
    'NULL = usar el tamaño estándar de config_logistica';

-- Parámetros de logística ----------------------------------------------------
CREATE TABLE IF NOT EXISTS config_logistica (
    clave          TEXT PRIMARY KEY,
    valor          DOUBLE PRECISION NOT NULL,
    descripcion    TEXT,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- SUPOSICIÓN: medidas de referencia de la maleta electoral. Deben confirmarse
-- con el TED y ajustarse aquí (o desde el panel en fases posteriores).
INSERT INTO config_logistica (clave, valor, descripcion) VALUES
    ('maleta_largo_cm', 60, 'Largo estándar de la maleta electoral (cm) · por confirmar con el TED'),
    ('maleta_ancho_cm', 45, 'Ancho estándar de la maleta electoral (cm) · por confirmar con el TED'),
    ('maleta_alto_cm', 35, 'Alto estándar de la maleta electoral (cm) · por confirmar con el TED'),
    ('maleta_peso_kg', 10, 'Peso estándar de la maleta electoral (kg) · por confirmar con el TED'),
    ('maletas_min_por_notario', 3, 'Mínimo de maletas (mesas) por notario'),
    ('maletas_max_por_notario', 6, 'Máximo de maletas (mesas) por notario'),
    ('aprovechamiento_carga', 0.85, 'Fracción útil del espacio de carga del vehículo')
ON CONFLICT (clave) DO NOTHING;
