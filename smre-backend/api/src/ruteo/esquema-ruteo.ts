/**
 * Fase 5 · generación de rutas. Mismo contenido que
 * `postgres/init/14-ruteo.sql` (que solo corre al crear el volumen); la API
 * lo aplica al arrancar. Mantener ambos iguales.
 *
 * Una planificación es un "lote": borrador (plan en JSON, editable) →
 * confirmado (se crean rutas y paradas) → revertido / descartado.
 */
export const ESQUEMA_RUTEO = `
CREATE TABLE IF NOT EXISTS ruteo_lotes (
    id             BIGSERIAL PRIMARY KEY,
    estado         TEXT NOT NULL DEFAULT 'borrador',
    cdl_id         BIGINT NOT NULL REFERENCES recintos(id),
    parametros     JSONB NOT NULL DEFAULT '{}'::jsonb,
    plan           JSONB NOT NULL DEFAULT '{}'::jsonb,
    metricas       JSONB NOT NULL DEFAULT '{}'::jsonb,
    advertencias   JSONB NOT NULL DEFAULT '[]'::jsonb,
    creado_por     TEXT,
    creado_en      TIMESTAMPTZ NOT NULL DEFAULT now(),
    confirmado_por TEXT,
    confirmado_en  TIMESTAMPTZ,
    revertido_en   TIMESTAMPTZ,
    CONSTRAINT ruteo_lotes_estado_valido CHECK (estado IN (
        'borrador', 'confirmado', 'descartado', 'revertido'
    ))
);

ALTER TABLE rutas ADD COLUMN IF NOT EXISTS vehiculo_id BIGINT REFERENCES vehiculos(id);
ALTER TABLE rutas ADD COLUMN IF NOT EXISTS cdl_id BIGINT REFERENCES recintos(id);
ALTER TABLE rutas ADD COLUMN IF NOT EXISTS lote_ruteo_id BIGINT REFERENCES ruteo_lotes(id);
ALTER TABLE rutas ADD COLUMN IF NOT EXISTS salida_programada TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_rutas_lote_ruteo ON rutas (lote_ruteo_id);

ALTER TABLE ruta_paradas ADD COLUMN IF NOT EXISTS notarios INTEGER;
ALTER TABLE ruta_paradas ADD COLUMN IF NOT EXISTS maletas INTEGER;

ALTER TABLE notarios ADD COLUMN IF NOT EXISTS ruta_id UUID REFERENCES rutas(id) ON DELETE SET NULL;
ALTER TABLE vehiculos ADD COLUMN IF NOT EXISTS ruta_id UUID REFERENCES rutas(id) ON DELETE SET NULL;

INSERT INTO config_logistica (clave, valor, descripcion) VALUES
    ('maletas_por_asiento_libre', 1, 'Maletas que se acomodan en cada asiento que no ocupa un notario'),
    ('factor_vial', 1.35, 'Distancia por carretera ≈ línea recta × factor (sin OSRM)'),
    ('velocidad_promedio_kmh', 40, 'Velocidad promedio para estimar la duración de las rutas'),
    ('radio_demanda_km', 15, 'Radio para estimar la demanda alrededor del recinto semilla'),
    ('desvio_max_km', 40, 'Desvío máximo (km) para sumar un recinto a una ruta')
ON CONFLICT (clave) DO NOTHING;
`;
