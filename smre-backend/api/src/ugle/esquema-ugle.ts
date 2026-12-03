/**
 * Fase 4 · UGLE: catálogo de modelos de vehículos y parque vehicular. Mismo
 * contenido que `postgres/init/13-ugle-vehiculos.sql` (que solo corre al
 * crear el volumen); la API lo aplica al arrancar. Mantener ambos iguales.
 *
 * MEDIDAS DEL CATÁLOGO: son valores de referencia aproximados tomados de
 * fichas técnicas de fabricantes y configuraciones habituales en Bolivia.
 * Quedan con `verificado = false` hasta que la UGLE los confirme; se editan
 * desde el panel. El espacio de carga es el lugar donde se acomodan las
 * maletas (maletero, bodega, pasillo/última fila en minibuses y micros).
 */
export const ESQUEMA_UGLE = `
CREATE TABLE IF NOT EXISTS vehiculo_modelos (
    id              BIGSERIAL PRIMARY KEY,
    marca           TEXT NOT NULL,
    modelo          TEXT NOT NULL,
    tipo            TEXT NOT NULL,
    anio_desde      INTEGER,
    anio_hasta      INTEGER,
    largo_mm        INTEGER,
    ancho_mm        INTEGER,
    alto_mm         INTEGER,
    carga_largo_cm  INTEGER,
    carga_ancho_cm  INTEGER,
    carga_alto_cm   INTEGER,
    volumen_carga_l INTEGER NOT NULL,
    asientos        INTEGER NOT NULL,
    carga_max_kg    INTEGER,
    verificado      BOOLEAN NOT NULL DEFAULT FALSE,
    fuente          TEXT,
    creado_en       TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (marca, modelo),
    CONSTRAINT vehiculo_modelos_tipo_valido CHECK (tipo IN (
        'auto', 'vagoneta', 'camioneta', 'minibus', 'micro', 'bus'
    ))
);

COMMENT ON COLUMN vehiculo_modelos.asientos IS 'Pasajeros, sin contar al chofer';
COMMENT ON COLUMN vehiculo_modelos.volumen_carga_l IS 'Espacio útil para maletas (litros)';
COMMENT ON COLUMN vehiculo_modelos.carga_max_kg IS 'Carga útil total: pasajeros + equipaje (kg)';

CREATE TABLE IF NOT EXISTS vehiculos (
    id                BIGSERIAL PRIMARY KEY,
    placa             TEXT NOT NULL UNIQUE,
    modelo_id         BIGINT REFERENCES vehiculo_modelos(id),
    tipo              TEXT NOT NULL,
    marca             TEXT NOT NULL,
    modelo            TEXT NOT NULL,
    anio              INTEGER,
    color             TEXT,
    propietario       TEXT,
    chofer_nombre     TEXT,
    chofer_ci         TEXT,
    chofer_telefono   TEXT,
    chofer_licencia   TEXT,
    asientos          INTEGER NOT NULL,
    volumen_carga_l   INTEGER NOT NULL,
    carga_max_kg      INTEGER,
    carga_largo_cm    INTEGER,
    carga_ancho_cm    INTEGER,
    carga_alto_cm     INTEGER,
    capacidad_maletas INTEGER,
    estado            TEXT NOT NULL DEFAULT 'disponible',
    cdl_id            BIGINT REFERENCES recintos(id),
    observaciones     TEXT,
    creado_por        TEXT,
    creado_en         TIMESTAMPTZ NOT NULL DEFAULT now(),
    actualizado_en    TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT vehiculos_tipo_valido CHECK (tipo IN (
        'auto', 'vagoneta', 'camioneta', 'minibus', 'micro', 'bus'
    )),
    CONSTRAINT vehiculos_estado_valido CHECK (estado IN (
        'disponible', 'asignado', 'en_ruta', 'finalizado', 'fuera_de_servicio'
    ))
);

CREATE INDEX IF NOT EXISTS idx_vehiculos_estado ON vehiculos (estado, tipo);

COMMENT ON COLUMN vehiculos.capacidad_maletas IS
    'Maletas que entran según la UGLE; NULL = se estima con el volumen de carga';

INSERT INTO config_logistica (clave, valor, descripcion) VALUES
    ('peso_persona_kg', 75, 'Peso promedio por pasajero para estimar la carga disponible')
ON CONFLICT (clave) DO NOTHING;

INSERT INTO vehiculo_modelos
    (marca, modelo, tipo, anio_desde, anio_hasta, largo_mm, ancho_mm, alto_mm,
     carga_largo_cm, carga_ancho_cm, carga_alto_cm, volumen_carga_l, asientos, carga_max_kg, fuente)
VALUES
    -- Autos (maletero)
    ('Toyota', 'Corolla', 'auto', 2014, NULL, 4630, 1780, 1455, 100, 95, 45, 470, 4, 420, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Yaris Sedán', 'auto', 2014, NULL, 4425, 1730, 1475, 95, 95, 45, 450, 4, 400, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Premio', 'auto', 2007, NULL, 4595, 1695, 1475, 95, 95, 45, 450, 4, 400, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Allion', 'auto', 2007, NULL, 4590, 1695, 1475, 95, 95, 45, 450, 4, 400, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Probox', 'auto', 2002, NULL, 4195, 1695, 1525, 100, 125, 75, 800, 4, 400, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Succeed', 'auto', 2002, NULL, 4195, 1695, 1525, 100, 125, 75, 800, 4, 400, 'Ficha de fabricante, aprox.'),
    ('Nissan', 'Sentra', 'auto', 2013, NULL, 4625, 1760, 1495, 95, 95, 45, 430, 4, 400, 'Ficha de fabricante, aprox.'),
    ('Nissan', 'Versa', 'auto', 2012, NULL, 4495, 1740, 1465, 95, 95, 45, 460, 4, 400, 'Ficha de fabricante, aprox.'),
    ('Suzuki', 'Swift', 'auto', 2011, NULL, 3840, 1735, 1495, 65, 95, 45, 265, 4, 380, 'Ficha de fabricante, aprox.'),
    ('Suzuki', 'Dzire', 'auto', 2017, NULL, 3995, 1735, 1515, 85, 95, 45, 378, 4, 380, 'Ficha de fabricante, aprox.'),
    ('Hyundai', 'Accent', 'auto', 2011, NULL, 4385, 1729, 1460, 90, 95, 45, 387, 4, 400, 'Ficha de fabricante, aprox.'),
    ('Kia', 'Rio Sedán', 'auto', 2011, NULL, 4385, 1720, 1460, 90, 95, 45, 389, 4, 400, 'Ficha de fabricante, aprox.'),
    ('Chevrolet', 'Sail', 'auto', 2010, NULL, 4249, 1690, 1503, 85, 95, 45, 370, 4, 400, 'Ficha de fabricante, aprox.'),
    -- Vagonetas (SUV y monovolumen)
    ('Toyota', 'Noah', 'vagoneta', 2001, NULL, 4595, 1695, 1850, 45, 120, 95, 300, 7, 500, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Voxy', 'vagoneta', 2001, NULL, 4595, 1695, 1850, 45, 120, 95, 300, 7, 500, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Ipsum', 'vagoneta', 2001, 2009, 4650, 1760, 1650, 40, 120, 70, 270, 6, 450, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'RAV4', 'vagoneta', 2013, NULL, 4570, 1845, 1670, 100, 110, 50, 547, 4, 450, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Land Cruiser Prado', 'vagoneta', 2010, NULL, 4840, 1885, 1845, 100, 120, 55, 620, 4, 600, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Land Cruiser 200', 'vagoneta', 2008, 2021, 4950, 1980, 1910, 105, 130, 55, 700, 4, 650, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Fortuner', 'vagoneta', 2016, NULL, 4795, 1855, 1835, 45, 120, 60, 300, 6, 600, 'Ficha de fabricante, aprox.'),
    ('Nissan', 'X-Trail', 'vagoneta', 2014, NULL, 4690, 1820, 1740, 100, 110, 50, 565, 4, 450, 'Ficha de fabricante, aprox.'),
    ('Suzuki', 'Grand Vitara', 'vagoneta', 2006, NULL, 4300, 1810, 1695, 80, 105, 50, 398, 4, 450, 'Ficha de fabricante, aprox.'),
    ('Mitsubishi', 'Montero', 'vagoneta', 2007, NULL, 4900, 1875, 1870, 45, 120, 60, 300, 6, 600, 'Ficha de fabricante, aprox.'),
    ('Hyundai', 'Tucson', 'vagoneta', 2016, NULL, 4475, 1850, 1660, 95, 105, 50, 513, 4, 450, 'Ficha de fabricante, aprox.'),
    ('Hyundai', 'Santa Fe', 'vagoneta', 2013, NULL, 4770, 1890, 1680, 45, 115, 60, 300, 6, 550, 'Ficha de fabricante, aprox.'),
    ('Kia', 'Sportage', 'vagoneta', 2016, NULL, 4485, 1855, 1645, 95, 105, 50, 491, 4, 450, 'Ficha de fabricante, aprox.'),
    ('Suzuki', 'APV', 'vagoneta', 2004, NULL, 4155, 1655, 1865, 45, 120, 80, 300, 7, 650, 'Ficha de fabricante, aprox.'),
    -- Camionetas doble cabina (carrocería; ancho entre pasos de rueda)
    ('Toyota', 'Hilux Doble Cabina', 'camioneta', 2005, NULL, 5330, 1855, 1815, 152, 111, 48, 1100, 4, 1000, 'Ficha de fabricante, aprox.'),
    ('Mitsubishi', 'L200 Doble Cabina', 'camioneta', 2006, NULL, 5305, 1815, 1780, 152, 108, 47, 1050, 4, 1000, 'Ficha de fabricante, aprox.'),
    ('Nissan', 'Frontier Doble Cabina', 'camioneta', 2008, NULL, 5255, 1850, 1840, 150, 113, 47, 1050, 4, 1000, 'Ficha de fabricante, aprox.'),
    ('Ford', 'Ranger Doble Cabina', 'camioneta', 2012, NULL, 5354, 1860, 1815, 155, 114, 51, 1150, 4, 1000, 'Ficha de fabricante, aprox.'),
    ('Isuzu', 'D-Max Doble Cabina', 'camioneta', 2012, NULL, 5265, 1860, 1785, 150, 110, 47, 1000, 4, 1000, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Land Cruiser 70 Cabina Simple', 'camioneta', 1999, NULL, 5180, 1790, 1955, 235, 145, 45, 1500, 2, 1100, 'Ficha de fabricante, aprox.'),
    -- Minibuses (espacio detrás de la última fila y pasillo)
    ('Toyota', 'Hiace Commuter (H200)', 'minibus', 2005, 2019, 5380, 1880, 2285, 60, 150, 110, 600, 14, 1100, 'Ficha de fabricante, aprox.'),
    ('Toyota', 'Hiace (H300)', 'minibus', 2019, NULL, 5915, 1950, 2280, 70, 160, 115, 750, 16, 1200, 'Ficha de fabricante, aprox.'),
    ('Nissan', 'Urvan NV350', 'minibus', 2012, NULL, 5230, 1880, 2285, 60, 150, 110, 600, 14, 1100, 'Ficha de fabricante, aprox.'),
    ('Nissan', 'Caravan (E25)', 'minibus', 2001, 2012, 4695, 1695, 1990, 55, 140, 100, 500, 9, 900, 'Ficha de fabricante, aprox.'),
    ('Hyundai', 'H-1 / Starex', 'minibus', 2008, NULL, 5125, 1920, 1925, 55, 145, 95, 500, 11, 900, 'Ficha de fabricante, aprox.'),
    ('Jinbei', 'Haise', 'minibus', 2010, NULL, 5265, 1880, 2285, 60, 150, 110, 600, 14, 1100, 'Ficha de fabricante, aprox.'),
    ('Foton', 'View C2', 'minibus', 2014, NULL, 5410, 1880, 2285, 60, 150, 110, 600, 14, 1100, 'Ficha de fabricante, aprox.'),
    -- Micros (pasillo, última fila y parrilla)
    ('Toyota', 'Coaster', 'micro', 1993, NULL, 6990, 2080, 2635, 120, 190, 110, 1500, 25, 2000, 'Ficha de fabricante, aprox.'),
    ('Nissan', 'Civilian', 'micro', 1999, NULL, 6990, 2065, 2660, 120, 190, 110, 1500, 25, 2000, 'Ficha de fabricante, aprox.'),
    ('Mitsubishi Fuso', 'Rosa', 'micro', 1997, NULL, 6990, 2010, 2635, 120, 185, 110, 1500, 25, 2000, 'Ficha de fabricante, aprox.'),
    ('Hyundai', 'County', 'micro', 2005, NULL, 7080, 2035, 2755, 120, 190, 110, 1500, 25, 2000, 'Ficha de fabricante, aprox.'),
    ('Mercedes-Benz', 'Sprinter 515 Bus', 'micro', 2014, NULL, 7345, 1993, 2725, 90, 170, 120, 1000, 19, 1500, 'Ficha de fabricante, aprox.'),
    -- Buses (bodega)
    ('Yutong', 'ZK6122H9', 'bus', 2012, NULL, 12000, 2550, 3780, 600, 220, 90, 9000, 49, 6000, 'Ficha de fabricante, aprox.'),
    ('King Long', 'XMQ6127', 'bus', 2012, NULL, 12000, 2550, 3700, 600, 220, 90, 9000, 49, 6000, 'Ficha de fabricante, aprox.'),
    ('Higer', 'KLQ6129', 'bus', 2012, NULL, 12000, 2550, 3750, 580, 220, 90, 8500, 49, 6000, 'Ficha de fabricante, aprox.'),
    ('Volvo / Marcopolo', 'Paradiso 1200', 'bus', 2010, NULL, 13200, 2600, 3700, 650, 220, 95, 10000, 46, 6500, 'Ficha de fabricante, aprox.'),
    ('Mercedes-Benz', 'OF-1721 Urbano', 'bus', 2005, NULL, 11000, 2500, 3100, 150, 200, 110, 2000, 40, 5500, 'Ficha de fabricante, aprox.')
ON CONFLICT (marca, modelo) DO NOTHING;
`;
