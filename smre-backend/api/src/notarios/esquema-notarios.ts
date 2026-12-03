/**
 * Esquema de notarios, mesas, verificación de recintos y parámetros de
 * logística. Es el mismo contenido que `postgres/init/10-notarios.sql`
 * (que solo corre al crear el volumen): la API lo aplica al arrancar para que
 * las bases existentes también lo tengan. Mantener ambos iguales.
 */
export const ESQUEMA_NOTARIOS = `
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

ALTER TABLE maletas ADD COLUMN IF NOT EXISTS notario_id UUID REFERENCES notarios(id);
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS mesa_id BIGINT REFERENCES mesas(id);
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS largo_cm DOUBLE PRECISION;
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS ancho_cm DOUBLE PRECISION;
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS alto_cm DOUBLE PRECISION;
ALTER TABLE maletas ADD COLUMN IF NOT EXISTS peso_kg DOUBLE PRECISION;

CREATE INDEX IF NOT EXISTS idx_maletas_notario ON maletas (notario_id);

CREATE TABLE IF NOT EXISTS config_logistica (
    clave          TEXT PRIMARY KEY,
    valor          DOUBLE PRECISION NOT NULL,
    descripcion    TEXT,
    actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO config_logistica (clave, valor, descripcion) VALUES
    ('maleta_largo_cm', 60, 'Largo estándar de la maleta electoral (cm) · por confirmar con el TED'),
    ('maleta_ancho_cm', 45, 'Ancho estándar de la maleta electoral (cm) · por confirmar con el TED'),
    ('maleta_alto_cm', 35, 'Alto estándar de la maleta electoral (cm) · por confirmar con el TED'),
    ('maleta_peso_kg', 10, 'Peso estándar de la maleta electoral (kg) · por confirmar con el TED'),
    ('maletas_min_por_notario', 3, 'Mínimo de maletas (mesas) por notario'),
    ('maletas_max_por_notario', 6, 'Máximo de maletas (mesas) por notario'),
    ('aprovechamiento_carga', 0.85, 'Fracción útil del espacio de carga del vehículo')
ON CONFLICT (clave) DO NOTHING;
`;
