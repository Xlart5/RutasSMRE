-- =============================================================================
-- 16 · Plazos de la jornada y hora real de los datos de los celulares.
-- La API aplica el mismo esquema al arrancar (PlazosService). Mantener iguales.
-- =============================================================================
-- Desfase del reloj del celular (s) con que se corrigió la hora del punto.
ALTER TABLE puntos_gps ADD COLUMN IF NOT EXISTS desfase_reloj_s INTEGER;

-- creado_en es la hora real del escaneo (la del celular, corregida); recibido_en,
-- la hora en que llegó al servidor. Difieren cuando se escaneó sin señal.
ALTER TABLE maleta_eventos ADD COLUMN IF NOT EXISTS recibido_en TIMESTAMPTZ;
ALTER TABLE maleta_eventos ALTER COLUMN recibido_en SET DEFAULT now();

-- Plazos de la jornada (una sola fila). Sin límites cargados, solo se vigila
-- la salida programada de cada ruta.
CREATE TABLE IF NOT EXISTS plazos_jornada (
    id                    SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    limite_llegada        TIMESTAMPTZ,
    limite_retorno        TIMESTAMPTZ,
    tolerancia_salida_min INTEGER NOT NULL DEFAULT 15,
    margen_riesgo_min     INTEGER NOT NULL DEFAULT 30,
    actualizado_por       TEXT,
    actualizado_en        TIMESTAMPTZ NOT NULL DEFAULT now()
);

COMMENT ON COLUMN plazos_jornada.limite_llegada IS 'Hora límite para que las maletas estén en su recinto (antes de la apertura de mesas)';
COMMENT ON COLUMN plazos_jornada.limite_retorno IS 'Hora límite para que las maletas vuelvan al CDL';
COMMENT ON COLUMN plazos_jornada.tolerancia_salida_min IS 'Minutos de tolerancia sobre la salida programada de cada ruta';
COMMENT ON COLUMN plazos_jornada.margen_riesgo_min IS 'Margen (min) con que la llegada estimada se considera en riesgo';

INSERT INTO plazos_jornada (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
