-- ============================================================================
-- Archivo: postgres/init/04-regresion-grafana.sql
-- Vistas analíticas de Regresión Lineal (MCO) para ETA, Batería y Velocidad
-- ============================================================================

-- 1) Vista de serie temporal con distancia incremental PostGIS por chofer y ruta
CREATE OR REPLACE VIEW v_recorrido_metricas AS
WITH pasos AS (
    SELECT
        id, chofer_id, ruta_id, latitud, longitud,
        velocidad_kmh, precision_metros, bateria_pct, timestamp_evento,
        MIN(timestamp_evento) OVER (
            PARTITION BY chofer_id, COALESCE(ruta_id, chofer_id)
        ) AS t_inicio,
        COALESCE(
            ST_Distance(
                posicion,
                LAG(posicion) OVER (
                    PARTITION BY chofer_id, COALESCE(ruta_id, chofer_id)
                    ORDER BY timestamp_evento
                )
            ) / 1000.0,
            0.0
        ) AS delta_km
    FROM puntos_gps
)
SELECT
    id, chofer_id, ruta_id, latitud, longitud,
    velocidad_kmh, precision_metros, bateria_pct, timestamp_evento,
    EXTRACT(EPOCH FROM (timestamp_evento - t_inicio)) / 60.0 AS t_minutos,
    SUM(delta_km) OVER (
        PARTITION BY chofer_id, COALESCE(ruta_id, chofer_id)
        ORDER BY timestamp_evento
        ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
    ) AS distancia_acum_km
FROM pasos;

COMMENT ON VIEW v_recorrido_metricas IS
    'Serie temporal por chofer/ruta con distancia acumulada (km) y minutos transcurridos para regresión lineal';

-- 2) Vista de parámetros de Regresión Lineal por chofer/ruta (ventana reciente)
CREATE OR REPLACE VIEW v_regresion_lineal_smre AS
SELECT
    chofer_id,
    ruta_id,
    COUNT(*)::int AS muestras,
    MAX(distancia_acum_km) AS distancia_actual_km,

    -- Regresión Lineal 1: Distancia acumulada (km) vs Tiempo (min) -> Proyección ETA
    regr_slope(distancia_acum_km, t_minutos)     AS eta_beta1_km_min,
    regr_intercept(distancia_acum_km, t_minutos) AS eta_beta0_km,
    regr_r2(distancia_acum_km, t_minutos)        AS eta_r2,

    -- Regresión Lineal 2: Batería (%) vs Tiempo (min) -> Predicción de descarga
    regr_slope(bateria_pct::float8, t_minutos)     AS bat_beta1_pct_min,
    regr_intercept(bateria_pct::float8, t_minutos) AS bat_beta0_pct,
    regr_r2(bateria_pct::float8, t_minutos)        AS bat_r2,

    -- Minuto estimado en que la batería llegará al umbral crítico de 15%
    CASE
        WHEN regr_slope(bateria_pct::float8, t_minutos) < -0.001 THEN
            (15.0 - regr_intercept(bateria_pct::float8, t_minutos))
            / regr_slope(bateria_pct::float8, t_minutos)
        ELSE NULL
    END AS min_estimado_bateria_15pct,

    -- Regresión Lineal 3: Tendencia de Velocidad (km/h) vs Tiempo (min)
    regr_slope(velocidad_kmh, t_minutos)     AS vel_beta1_aceleracion,
    regr_intercept(velocidad_kmh, t_minutos) AS vel_beta0_kmh,
    regr_r2(velocidad_kmh, t_minutos)        AS vel_r2,

    MAX(timestamp_evento) AS ultima_lectura
FROM v_recorrido_metricas r
WHERE r.timestamp_evento >= (
    -- Última ventana de 60 minutos CON DATOS de ese chofer. Si el equipo
    -- estuvo sin señal, el tablero muestra su última sesión en vez de quedar
    -- vacío por comparar contra now(). `ultima_lectura` revela la antigüedad.
    SELECT MAX(p2.timestamp_evento) - interval '60 minutes'
    FROM puntos_gps p2
    WHERE p2.chofer_id = r.chofer_id
)
GROUP BY r.chofer_id, r.ruta_id;

COMMENT ON VIEW v_regresion_lineal_smre IS
    'Parámetros MCO (beta0, beta1, R²) por chofer/ruta para ETA, batería y tendencia de velocidad';

-- 3) Vista de predicción consolidada por chofer (una fila por chofer activo)
CREATE OR REPLACE VIEW v_prediccion_chofer AS
WITH ultima AS (
    SELECT DISTINCT ON (chofer_id)
        chofer_id, ruta_id, distancia_actual_km, muestras,
        eta_beta0_km, eta_beta1_km_min, eta_r2,
        bat_beta0_pct, bat_beta1_pct_min, bat_r2,
        min_estimado_bateria_15pct,
        vel_beta0_kmh, vel_beta1_aceleracion, vel_r2,
        ultima_lectura
    FROM v_regresion_lineal_smre
    ORDER BY chofer_id, ultima_lectura DESC
)
SELECT
    chofer_id,
    ruta_id,
    muestras,
    distancia_actual_km,
    eta_r2,
    CASE
        WHEN eta_beta1_km_min IS NOT NULL AND eta_beta1_km_min > 0 THEN
            (30.0 - eta_beta0_km) / eta_beta1_km_min
        ELSE NULL
    END AS eta_minutos_a_30km,
    bat_r2,
    min_estimado_bateria_15pct,
    vel_beta1_aceleracion AS vel_pendiente_kmh_min,
    vel_r2,
    ultima_lectura
FROM ultima;

COMMENT ON VIEW v_prediccion_chofer IS
    'Predicción consolidada por chofer: ETA a 30 km, minuto crítico de batería y tendencia de velocidad';
