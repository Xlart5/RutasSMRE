/**
 * Código de activación del notario. Es el mismo contenido que
 * `postgres/init/17-activacion.sql`: la API lo aplica al arrancar para que las
 * bases existentes también lo tengan. Mantener ambos iguales.
 */
export const ESQUEMA_ACTIVACION = `
-- El TED entrega a cada notario un código de un solo uso. Sin él, el celular no
-- puede vincularse a su CI: así nadie se apropia de un notario con solo su CI.
-- Se guarda solo el HMAC del código, nunca el código en claro.
ALTER TABLE notarios ADD COLUMN IF NOT EXISTS activacion_hash TEXT;
ALTER TABLE notarios ADD COLUMN IF NOT EXISTS activacion_emitida_en TIMESTAMPTZ;
ALTER TABLE notarios ADD COLUMN IF NOT EXISTS activacion_intentos INTEGER NOT NULL DEFAULT 0;

COMMENT ON COLUMN notarios.activacion_hash IS
    'HMAC-SHA256 del código de activación vigente (NULL si no hay código o ya se usó)';
COMMENT ON COLUMN notarios.activacion_intentos IS
    'Intentos fallidos con el código vigente; al llegar al máximo hay que emitir otro';
`;
