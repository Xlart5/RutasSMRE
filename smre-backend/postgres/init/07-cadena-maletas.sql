-- ============================================================
-- Cadena completa de estados de la maleta electoral + CDL
--
--   registrada -> en_custodia -> en_camino -> en_recinto
--              -> en_retorno -> en_cdl
--   (observacion se puede registrar en cualquier estado)
--
-- El CDL se modela como un recinto de tipo 'cdl' para reutilizar la
-- geocerca de 300 m. El destino de la maleta sigue siendo un recinto
-- de tipo 'recinto'.
-- ============================================================

-- 1) Catálogo de lugares: recintos electorales y CDL
ALTER TABLE recintos
    ADD COLUMN IF NOT EXISTS tipo TEXT NOT NULL DEFAULT 'recinto';
ALTER TABLE recintos
    ADD COLUMN IF NOT EXISTS circunscripcion INT;
ALTER TABLE recintos
    ADD COLUMN IF NOT EXISTS municipio TEXT;
ALTER TABLE recintos
    ADD COLUMN IF NOT EXISTS provincia TEXT;
ALTER TABLE recintos
    ADD COLUMN IF NOT EXISTS activo BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE recintos
    ADD COLUMN IF NOT EXISTS actualizado_en TIMESTAMPTZ NOT NULL DEFAULT now();

COMMENT ON COLUMN recintos.tipo IS 'recinto | cdl';
COMMENT ON COLUMN recintos.circunscripcion IS 'Circunscripción uninominal (20–28 en Cochabamba)';

CREATE INDEX IF NOT EXISTS idx_recintos_tipo ON recintos (tipo, activo);
CREATE INDEX IF NOT EXISTS idx_recintos_circunscripcion
    ON recintos (circunscripcion, nombre);

-- 2) Maleta: CDL de origen y medio de transporte
ALTER TABLE maletas
    ADD COLUMN IF NOT EXISTS cdl_id BIGINT REFERENCES recintos(id);
ALTER TABLE maletas
    ADD COLUMN IF NOT EXISTS transporte TEXT;

CREATE INDEX IF NOT EXISTS idx_maletas_cdl ON maletas (cdl_id);

COMMENT ON COLUMN maletas.cdl_id IS
    'CDL donde se registró y desde el que sale la maleta';
COMMENT ON COLUMN maletas.transporte IS
    'Medio declarado al salir del CDL: bus | vehiculo | a_pie | otro';

-- 3) Migración de la cadena anterior a la nueva
UPDATE maletas SET estado = CASE estado
    WHEN 'armada'     THEN 'registrada'
    WHEN 'entregada'  THEN 'en_recinto'
    WHEN 'recogida'   THEN 'en_retorno'
    WHEN 'verificada' THEN 'en_cdl'
    ELSE estado
END
WHERE estado IN ('armada', 'entregada', 'recogida', 'verificada');

ALTER TABLE maletas ALTER COLUMN estado SET DEFAULT 'registrada';

-- Restricción de estados válidos (idempotente)
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'maletas_estado_valido'
    ) THEN
        ALTER TABLE maletas
            ADD CONSTRAINT maletas_estado_valido CHECK (estado IN (
                'registrada', 'en_custodia', 'en_camino',
                'en_recinto', 'en_retorno', 'en_cdl'
            ));
    END IF;
END $$;

COMMENT ON COLUMN maletas.estado IS
    'registrada | en_custodia | en_camino | en_recinto | en_retorno | en_cdl';

COMMENT ON COLUMN maleta_eventos.tipo IS
    'registro | salida_cdl | en_camino | llegada_recinto | salida_recinto | llegada_cdl | observacion';

-- 4) CDL oficial de Cochabamba (Hotel Regina, Tiquipaya)
--    Fuente: TED Cochabamba, 2026.
INSERT INTO recintos
    (codigo, nombre, direccion, latitud, longitud, posicion,
     tipo, circunscripcion, municipio, provincia, activo)
VALUES
  ('CDL-CBB-01', 'CDL Cochabamba · Hotel Regina',
   'Av. Cochabamba, camino a Apote, Tiquipaya',
   -17.3340774, -66.2307009,
   ST_SetSRID(ST_MakePoint(-66.2307009, -17.3340774), 4326)::geography,
   'cdl', 28, 'Tiquipaya', 'Quillacollo', TRUE)
ON CONFLICT (codigo) DO UPDATE SET
    tipo = 'cdl',
    circunscripcion = EXCLUDED.circunscripcion,
    municipio = EXCLUDED.municipio,
    provincia = EXCLUDED.provincia,
    latitud = COALESCE(recintos.latitud, EXCLUDED.latitud),
    longitud = COALESCE(recintos.longitud, EXCLUDED.longitud),
    posicion = COALESCE(recintos.posicion, EXCLUDED.posicion),
    actualizado_en = now();

-- 5) Los recintos de demostración quedan como recintos, no como CDL
UPDATE recintos SET tipo = 'recinto'
WHERE tipo IS NULL OR tipo = '';
