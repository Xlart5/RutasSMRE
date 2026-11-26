# SMRE — Sistema de Monitoreo de Rutas Electorales

Monitoreo en tiempo real de las rutas de transporte de ánforas/maletas electorales
para el **Tribunal Electoral Departamental de Cochabamba (TED)**.

El sistema captura la posición GPS del vehículo cada **300 ms**, construye una
**línea continua y fluida** del recorrido y genera alertas automáticas para el
centro de monitoreo.

---

## Arquitectura

```
 App Flutter (chofer)                Panel web (monitoreo)
 ┌─────────────────────┐            ┌──────────────────────────┐
 │ GPS cada 0.3 s      │            │ Next.js + Leaflet        │
 │ Cola SQLite offline │            │ Línea en vivo + alertas  │
 │ Sync /gps/punto     │            │ Historial + reproducción │
 └──────────┬──────────┘            └────────────┬─────────────┘
            │ HTTP/WebSocket                     │ HTTP/WebSocket
            └──────────────┬─────────────────────┘
                           ▼
                 ┌───────────────────┐
                 │ API NestJS :3000  │
                 │ Validación JWT    │
                 │ Motor de alertas  │
                 └─────┬───────┬─────┘
                       │       │
             ┌─────────▼─┐   ┌─▼──────────────┐
             │PostgreSQL │   │ Redis          │
             │ + PostGIS │   │ caché/colas    │
             └───────────┘   └────────────────┘
                       │
             ┌─────────▼──────────┐
             │ Keycloak :8080     │
             │ OIDC + roles       │
             └────────────────────┘
```

---

## Servicios

| Servicio    | URL / puerto              | Descripción                          |
|-------------|---------------------------|--------------------------------------|
| Panel web   | http://localhost:3001     | Monitoreo en vivo, historial y maletas |
| API         | http://localhost:3000     | REST + WebSocket `/gps`              |
| Keycloak    | http://localhost:8080     | Autenticación OIDC (realm `smre`)    |
| Grafana     | http://localhost:3002     | Dashboards operativos y de regresión |
| PostgreSQL  | localhost:5432            | Base `smre_db` + PostGIS             |
| Redis       | localhost:6379            | Caché y colas                        |
| Nginx       | http://localhost (80/443) | Proxy inverso / TLS                  |

> MinIO es opcional (`docker compose --profile minio up -d`). Por defecto las
> actas se guardan en el volumen `actas_data` con `STORAGE_DRIVER=local`.

---

## Puesta en marcha

```powershell
# 1) Levantar el stack
docker compose up -d --build

# 2) Aprovisionar Keycloak (idempotente)
powershell -ExecutionPolicy Bypass -File scripts/keycloak-provision.ps1

# 3) Verificar
curl http://localhost:3000/health
```

> Para publicar el sistema con una URL fija y HTTPS real (servidor del TED o VPS),
> siga la guía [DESPLIEGUE.md](DESPLIEGUE.md).

> Los scripts SQL de `postgres/init/` solo se ejecutan al crear el volumen por
> primera vez. Para aplicarlos manualmente:
>
> ```powershell
> docker compose exec -T postgres psql -U smre_admin -d smre_db `
>   -f /docker-entrypoint-initdb.d/03-alertas.sql
> ```

---

## Autenticación (Keycloak)

Realm **`smre`**, clientes:

| Cliente    | Tipo                | Uso                                   |
|------------|---------------------|---------------------------------------|
| `smre-web` | público + PKCE S256 | Login del panel web (OIDC)            |
| `smre-api` | bearer-only         | Audiencia válida de los tokens        |
| `smre-mobile` | público (Direct Access Grant) | Login de la app Flutter del chofer |

Roles: `monitor` (solo lectura), `admin` (administración).

Usuarios de prueba creados por el script:

| Usuario   | Contraseña      | Rol       |
|-----------|-----------------|-----------|
| `monitor` | `Monitor2026!`  | `monitor` |
| `admin`   | `Admin2026!`    | `admin`   |

Flujo implementado:

1. El panel redirige a Keycloak (`/realms/smre/protocol/openid-connect/auth`) con **Authorization Code + PKCE**.
2. Keycloak devuelve el código a `/callback`; el panel lo canjea por tokens.
3. La API valida la **firma RS256 contra el JWKS** de Keycloak, el emisor y la audiencia `smre-api` (`GET /auth/perfil`).
4. "Salir" ejecuta el **logout OIDC** (termina también la sesión SSO).
5. La app Flutter usa el cliente público `smre-mobile` (password/refresh grant) y guarda los tokens cifrados con `flutter_secure_storage`.

La autenticación es **obligatoria por defecto** (`AUTH_ENABLED=true`): todos los
endpoints HTTP y el handshake WebSocket exigen un Bearer válido. Solo
`/health`, `/auth/config` y el alta/acceso de dispositivos son públicos.

Endpoints:

- `GET /auth/config` — configuración pública del cliente OIDC.
- `GET /auth/perfil` — valida el `Bearer` y devuelve usuario, roles y expiración.

### Autenticación de la app nativa (registro único por IMEI)

La app Android no usa Keycloak: se identifica con el **IMEI del teléfono**. El
servidor emite un JWT **HS256** propio, firmado con `DEVICE_JWT_SECRET`, con
vigencia de 30 días. El guard global acepta indistintamente tokens de Keycloak
(panel web) o tokens de dispositivo (app del chofer).

| Método | Ruta                      | Público | Descripción                                      |
|--------|---------------------------|---------|--------------------------------------------------|
| POST   | `/dispositivos/registrar` | sí      | Alta única por IMEI + huella; devuelve token     |
| POST   | `/dispositivos/acceso`    | sí      | Renueva el token desde el mismo teléfono         |
| GET    | `/dispositivos`           | no      | Listado para administración (sin IMEI completo)  |

Reglas:

- El IMEI **no se guarda en claro**: se almacena `sha256(pepper + imei)` en
  `dispositivos.imei_hash` (único) y los últimos 4 dígitos para soporte.
- Cada responsable se registra con `nombre`, **`carnet` de identidad**, `cargo`
  (`Responsable de maletas`, `Coordinador electoral`, etc.) y su territorio.
  El `carnet` se guarda en `dispositivos.carnet` y aparece en los listados de
  administración y en el token del dispositivo.
- Si el IMEI ya existe y la huella (`fingerprint` = hash del `ANDROID_ID`)
  coincide, el alta es idempotente y renueva el token.
- Si la huella no coincide: **409** en el alta y **403** en el acceso ("el IMEI
  pertenece a otro teléfono").
- El token de dispositivo lleva `iss=smre-dispositivo`, `tipo=dispositivo`,
  `sub=choferId` y `realm_access.roles=["chofer"]`.
- `POST /gps/punto` y `/gps/batch` verifican que el `choferId` enviado coincida
  con el `sub` del token (**403** si no).

Variables de entorno:

| Variable             | Uso                                             |
|----------------------|-------------------------------------------------|
| `DEVICE_JWT_SECRET`  | Firma de los tokens de dispositivo (HS256)      |
| `DEVICE_HASH_PEPPER` | Sal del hash del IMEI en la base de datos       |

---

## API principal

| Método | Ruta                  | Descripción                                   |
|--------|-----------------------|-----------------------------------------------|
| POST   | `/gps/punto`          | Inserta un punto (idempotente por `eventId`)  |
| POST   | `/gps/batch`          | Inserta un lote (sincronización offline)      |
| GET    | `/gps/rutas`          | Rutas con actividad                           |
| GET    | `/gps/choferes`       | Choferes con actividad                        |
| GET    | `/gps/historial`      | Puntos de un recorrido (`rutaId`, fechas)     |
| GET    | `/gps/export.csv`    | Exportación CSV para auditoría                |
| GET    | `/gps/regresion`      | Regresión MCO: ETA, batería y tendencia       |
| GET    | `/analitica/regresion/:choferId` | Tendencia y predicción de posición |
| GET    | `/analitica/tendencias` | Ranking de pendientes por chofer            |
| GET    | `/alertas`            | Alertas (`?estado=abierta\|cerrada`)          |
| PATCH  | `/alertas/:id/cerrar` | Cierra una alerta                             |
| GET    | `/auth/config`        | Configuración OIDC                            |
| GET    | `/auth/perfil`        | Perfil validado desde el token                |

### Maletas electorales (trazabilidad QR)

| Método | Ruta                          | Rol            | Descripción                                   |
|--------|-------------------------------|----------------|-----------------------------------------------|
| POST   | `/maletas`                    | `admin`        | Alta administrativa de maleta                  |
| GET    | `/maletas`                    | autenticado    | Lista con filtros `estado`, `rutaId`, `q`     |
| GET    | `/maletas/estadisticas`       | autenticado    | KPIs por estado y actas                       |
| GET    | `/maletas/cdl`                | autenticado    | CDL activos con coordenadas                    |
| GET    | `/maletas/recintos`           | autenticado    | Catálogo (`q`, `circunscripcion`, `limit`)     |
| POST   | `/maletas/recintos`           | `admin`        | Alta/edición de recinto o CDL con GPS |
| POST   | `/maletas/validar`            | autenticado    | Verifica HMAC, distancia y siguiente paso      |
| POST   | `/maletas/registrar`          | `monitor`/`admin`/`chofer` | Primer escaneo en el CDL (registro) |
| GET    | `/maletas/:codigo`            | autenticado    | Detalle + bitácora de eventos                 |
| GET    | `/maletas/:codigo/qr`         | autenticado    | PNG del QR firmado (`SMRE1\|codigo\|firma`)    |
| POST   | `/maletas/:codigo/evento`     | `monitor`/`admin`/`chofer` | Multipart: transición de estado + acta |
| GET    | `/maletas/:codigo/acta`       | autenticado    | Acta de entrega o recojo (`?tipo=`)           |

Cadena de estados:
`registrada → en_custodia → en_camino → en_recinto → en_retorno → en_cdl`.

El primer escaneo en el CDL registra la maleta; el segundo la saca del CDL.
Cada transición es rechazada con HTTP 403 si el teléfono está a más de **300 m**
del CDL o del recinto correspondiente (o si no hay coordenadas). Cada evento
guarda actor, coordenadas, distancia, lugar, transporte, observaciones y acta
opcional (JPG/PNG/WEBP/PDF, máx. 12 MB). El QR se firma con `QR_SECRET`
(HMAC-SHA256); cualquier alteración devuelve HTTP 400.

Catálogo: `postgres/init/07-cadena-maletas.sql` (CDL y columnas nuevas) y
`postgres/init/08-recintos-cochabamba.sql` (837 recintos del OEP 2025 con
coordenadas; el CDL oficial es `CDL-CBB-01`, Hotel Regina, Tiquipaya).

### Predicción de maletas necesarias (regresión lineal)

Objetivo: estimar **cuántas maletas electorales se necesitan** en la siguiente
elección, por municipio y en total departamental. Una maleta equivale a una mesa
de sufragio, de modo que el conteo de mesas de las hojas oficiales del OEP es el
conteo de maletas.

- **Unidad de predicción:** maletas por municipio (agregable al total).
- **Variable dependiente:** maletas electorales del municipio en la elección.
- **Variable independiente:** año de la elección.
- **Modelo:** `maletas_m = a_m + b_m · año`, MCO por municipio, ventana ≥ 2021
  (2021, 2024, 2025 y 2026: 4 elecciones × 48 municipios = 192 observaciones
  de la muestra del modelo).
- **Panel histórico:** 48 municipios × 8 elecciones (2014–2026) = 384
  posiciones, con 382 registros con dato (Mizque y Raqaypampa no tienen 2014
  comparables). La serie de 2014 sí figura en los gráficos, selector y tabla
  con `-` en esas dos posiciones.

### series históricas ampliadas (2014–2026)

| Municipio | 2014 | 2017 | 2019 | 2020 | 2021 | 2024 | 2025 | 2026 |
|---|---|---|---|---|---|---|---|---|
| Aiquile | 61 | 66 | 69 | 69 | 71 | 70 | 69 | 66 |
| Alalay | 6 | 8 | 8 | 7 | 7 | 6 | 6 | 6 |
| Anzaldo | 17 | 19 | 19 | 19 | 19 | 17 | 17 | 16 |
| Arani | 30 | 33 | 36 | 35 | 37 | 34 | 34 | 33 |
| Arbieto | 29 | 40 | 42 | 43 | 45 | 45 | 45 | 46 |
| Arque | 23 | 22 | 23 | 23 | 24 | 21 | 22 | 21 |
| Ayopaya | 44 | 52 | 57 | 57 | 61 | 55 | 57 | 54 |
| Bolivar | 19 | 20 | 21 | 21 | 22 | 19 | 19 | 19 |
| Capinota | 51 | 58 | 62 | 65 | 65 | 63 | 64 | 62 |
| Chimore | 61 | 66 | 77 | 83 | 84 | 85 | 76 | 74 |
| Cliza | 60 | 66 | 75 | 75 | 75 | 71 | 72 | 67 |
| Cocapata | 33 | 38 | 42 | 45 | 49 | 47 | 48 | 51 |
| Cochabamba | 1979 | 2166 | 2364 | 2457 | 2460 | 2339 | 2314 | 2235 |
| Colcapirhua | 150 | 166 | 182 | 190 | 194 | 191 | 199 | 198 |
| Colomi | 52 | 57 | 63 | 66 | 67 | 67 | 65 | 65 |
| Entre Rios | 83 | 100 | 112 | 125 | 125 | 126 | 130 | 132 |
| Mizque | – | 51 | 56 | 56 | 60 | 56 | 56 | 53 |
| Morochata | 29 | 32 | 33 | 33 | 34 | 33 | 32 | 32 |
| Omereque | 14 | 16 | 15 | 16 | 17 | 16 | 15 | 15 |
| Pasorapa | 8 | 11 | 11 | 10 | 10 | 10 | 9 | 9 |
| Pocona | 25 | 31 | 34 | 34 | 35 | 33 | 33 | 30 |
| Pojo | 27 | 29 | 30 | 30 | 31 | 33 | 33 | 33 |
| Puerto Villarroel | 124 | 141 | 162 | 178 | 182 | 177 | 188 | 187 |
| Punata | 99 | 103 | 120 | 121 | 124 | 117 | 116 | 111 |
| Quillacollo | 430 | 472 | 534 | 551 | 562 | 538 | 545 | 533 |
| Raqaypampa | – | 18 | 18 | 19 | 18 | 16 | 16 | 15 |
| Sacaba | 486 | 549 | 629 | 664 | 669 | 648 | 650 | 649 |
| Sacabamba | 12 | 13 | 12 | 12 | 12 | 12 | 11 | 11 |
| San Benito | 39 | 44 | 45 | 46 | 48 | 45 | 35 | 33 |
| Santivanez | 22 | 23 | 25 | 26 | 26 | 26 | 26 | 26 |
| Shinahota | 55 | 69 | 75 | 80 | 82 | 84 | 84 | 85 |
| Sicaya | 7 | 8 | 9 | 10 | 10 | 8 | 9 | 8 |
| Sipesipe | 116 | 134 | 154 | 165 | 165 | 160 | 154 | 150 |
| Tacachi | 3 | 3 | 3 | 3 | 4 | 4 | 4 | 4 |
| Tacopaya | 23 | 25 | 25 | 25 | 25 | 22 | 21 | 21 |
| Tapacari | 55 | 59 | 61 | 60 | 62 | 60 | 59 | 58 |
| Tarata | 28 | 32 | 35 | 34 | 36 | 34 | 35 | 33 |
| Tiquipaya | 150 | 169 | 189 | 200 | 205 | 198 | 204 | 200 |
| Tiraque | 52 | 56 | 58 | 60 | 64 | 55 | 56 | 54 |
| Toco | 14 | 18 | 18 | 18 | 19 | 17 | 17 | 17 |
| Tolata | 20 | 23 | 22 | 24 | 23 | 24 | 24 | 23 |
| Totora | 36 | 38 | 40 | 40 | 44 | 43 | 43 | 41 |
| Vacas | 21 | 23 | 25 | 24 | 25 | 22 | 21 | 21 |
| Vila Vila | 8 | 9 | 9 | 10 | 10 | 10 | 10 | 10 |
| Villa Gualberto Villarroel | 5 | 5 | 5 | 5 | 5 | 4 | 4 | 4 |
| Villa Rivero | 25 | 26 | 25 | 25 | 26 | 24 | 24 | 22 |
| Villa Tunari | 180 | 196 | 223 | 238 | 245 | 248 | 252 | 254 |
| Vinto | 142 | 156 | 182 | 193 | 200 | 191 | 176 | 173 |
| TOTAL (municipios con dato) | 4953 | 5559 | 6134 | 6390 | 6483 | 6224 | 6199 | 6060 |

`–` en Mizque y Raqaypampa es 2014: sin dato comparable por territorio (Raqaypampa
aún no era municipio; Mizque incluía ese territorio). Total oficial nacional 2014:
5.015, con Mizque.


fuente directa: `habilitados_por_mesa.pdf` de las Elecciones Generales 2014
del OEP (cada fila es una mesa de sufragio; total departamental nacional
verificado: 27.403 mesas, incluyendo Cochabamba 5.015).

Años que se buscaron y NO se encontraron en el sitio oficial por mesa de
sufragio: 2015 subnacionales (el boletín da habilitados por municipio, pero
no el desglose de mesas), 2011 judiciales y 2009 generales (la activación solo
exhibe boletines de resultados). El panel se queda en lo verificado: 2014-2026.

### Panel

La ventana y la especificación no se eligen por R² aparente, sino por
**validación leave-one-election-out** sobre 2024, 2025 y 2026: cada modelo se
entrena sin la elección evaluada y predice sus 48 municipios. Se comparan
especificaciones por MCO por municipio (ventanas ≥2014, ≥2017, ≥2019, ≥2020,
≥2021) y panel con efectos fijos (≥2021 y 2014-2026). El criterio primario es el
MAPE promedio, porque la provisión se hace maleta por maleta y el error del
total puede ocultar compensaciones; el error del total solo desempata.

La ventana más larga, ≥2014, sigue apropiada: el aumento de error con las
elecciones anteriores refleja que 2014-2020 formaron una puja de padrón
automático cuya caída se consolida a partir del 2021.

| Especificación | 2024 | 2025 | 2026 | MAPE prom | Error prom | En 2030 | En 2031 |
|---|---|---|---|---|---|---|---|
| Regresión (≥2014) | +1,01 | +3,47 | +9,63 | 5,37 | 4,70 | 6.760 | 6.842 |
| Regresión (≥2017) | -0,04 | +1,26 | +6,35 | 3,72 | 2,55 | 6.411 | 6.443 |
| Regresión (≥2019) | -0,34 | -0,44 | +2,87 | 3,04 | 1,21 | 6.045 | 6.018 |
| Regresión (≥2020) | -0,01 | -0,85 | +1,41 | 2,79 | 0,76 | 5.864 | 5.804 |
| Regresión (≥2021) | +0,37 | -0,91 | +0,71 | 2,68 | 0,66 | **5.757** | **5.676** |
| Panel FE (≥2021) | +0,37 | -0,91 | +0,71 | 9,21 | 0,66 | 5.757 | 5.676 |
| Panel FE (2014-2026) | +1,04 | +3,54 | +9,77 | 43,50 | 4,78 | 6.772 | 6.855 |
| Cuadrático (≥2014) | +1,65 | +0,08 | -0,12 | 3,02 | 0,62 | 5.035 | 4.670 |

(las columnas 2024/2025/2026 son el error del total, %, al predecir esa elección)

La ventana ≥2021, elegida por MAPE, queda justificada: el aumento del error
con las elecciones anteriores refleja que 2014-2020 formaron una puja de
padrón cuya caída se consolida a partir del 2021. El cuadrático, aunque
gana a los ojos del error del total, pierde en MAPE por municipio y su
proyección al 2030 no tiene precedentes: el modelo elegido sigue siendo el
más estable para la provisión de maletas.

La muestra del modelo sigue siendo la ventana ≥2021, 192 observaciones; la
ampliación a 382 posiciones con dato los incluye a los otros candidatos y a
la robustez.

| Métrica | Valor |
|---|---|
| R² global (192 observaciones de la ventana) | 0,99995 |
| R² medio por municipio | 0,7100 |
| RMSE global | 2,43 maletas |
| MAPE de validación (leave-one-out) | 2,68 % |
| Error del total en validación | 0,67 % |

El R² global incorpora las diferencias de nivel entre municipios; el R² medio por
municipio mide el ajuste de la tendencia temporal dentro de cada uno. Los
intervalos al 95 % son analíticos: t de Student por municipio y suma de varianzas
para el total (z = 1,96). La cifra operativa redondea hacia arriba cada municipio,
porque no existen fracciones de maleta.

| Escenario | Valor del modelo | IC 95 % | Cifra operativa |
|---|---|---|---|
| Generales 2030 | 5.757,2 | 5.666 – 5.848 | **5.781** |
| Subnacionales 2031 | 5.676,5 | 5.575 – 5.778 | **5.694** |

Fuentes: `web.oep.org.bo` (boletín de resultados 2014, hojas `ESTADISTICAS_*` por
mesa de 2017, 2019, 2020, 2021 y 2024), separatas de recintos y mesas de Cochabamba
2025 y 2026, totales nacionales publicados para contraste y
`habilitados_por_mesa.pdf` de 2014, verificado contra el total de mesas oficiales
(27.403). El panel vive en `api/src/prediccion/datos-maletas.ts` para que el
predictor no dependa de migraciones ni del estado de la base.

### Tiempo real

WebSocket namespace `/gps` (Socket.IO):

- evento `punto` — nuevo punto GPS.
- evento `alerta` — alerta generada.
- mensaje `suscribir` — `{ rutaId }` para filtrar por ruta.

---

## Panel web

| Página      | Contenido                                                        |
|-------------|------------------------------------------------------------------|
| `/`         | Mapa en vivo (línea fluida), estado de conexión, feed de alertas |
| `/historial`| Filtros por ruta/fecha, estadísticas, reproducción y CSV         |
| `/maletas`  | KPIs, alta de maletas, QR firmado, bitácora, actas y administración de CDL/recintos con selector de mapa (buscar + pin) |
| `/prediccion` | Maletas necesarias por municipio, gráfico, validación y CSV    |
| `/login`    | Inicio de sesión con Keycloak                                    |
| `/callback` | Canje del código OIDC                                            |

### Diseño UI/UX

El panel usa un design system propio en `web/styles/globals.css` (tokens de color,
tipografía fluida, radios, sombras y movimiento) y un shell institucional en
`web/components/AppShell.tsx`. Incluye tema claro/oscuro persistido en
`localStorage` (`smre_theme`), escena 3D en el login, tarjetas de vidrio,
marcadores por chofer y auditoría responsiva de 320 a 1440 px sin desbordes
horizontales. Las animaciones se ejecutan sobre `transform`/`opacity` y respetan
`prefers-reduced-motion`.

---

## Grafana (observabilidad y regresión)

Acceso: http://localhost:3002 (`GRAFANA_ADMIN_USER` / `GRAFANA_ADMIN_PASSWORD`).

Datasource aprovisionado: **SMRE PostGIS** (`uid: smre-pg`).

| Dashboard        | Contenido                                                        |
|------------------|------------------------------------------------------------------|
| `smre-operacion` | KPIs, puntos/min, velocidad + tendencia, alertas, precisión GNSS |
| `smre-predictivo`| ETA vs recta MCO, batería vs proyección, tabla de predicciones   |

Vistas SQL (`postgres/init/04-regresion-grafana.sql`):

- `v_recorrido_metricas` — distancia acumulada y minutos por chofer/ruta.
- `v_regresion_lineal_smre` — β0, β1 y R² para ETA, batería y velocidad.
- `v_prediccion_chofer` — ETA a 30 km y minuto crítico de batería.

La regresión usa `regr_slope`, `regr_intercept` y `regr_r2` de PostgreSQL
(mínimos cuadrados ordinarios) y también se expone vía API.

---

## Reglas de alerta

| Tipo                 | Severidad | Condición                                                     |
|----------------------|-----------|---------------------------------------------------------------|
| `parada_prolongada`  | media     | ≥5 puntos en 5 min, velocidad < 2 km/h y lapso ≥ 4 min        |
| `sin_conexion`       | alta      | Sin puntos por más de 5 min (chequeo cada 60 s)               |
| `exceso_velocidad`   | alta      | Velocidad > 80 km/h                                           |
| `bateria_baja`       | media     | Batería del dispositivo ≤ 15 %                                |
| `gps_impreciso`      | baja      | Precisión > 60 m en 3 de los últimos 5 puntos                 |

Las alertas se deduplican: no se crea otra abierta del mismo tipo para el mismo
chofer.

---

## Panel web: rutas por responsable y conexión móvil

- **`/rutas`** — vista centralizada por circunscripción. Trae `/dispositivos`
  (nombre, cargo, carnet, circunscripción) y `/gps/historial`, dibuja **una
  traza por celular** en Leaflet y permite filtrar por circunscripción (20–28)
  o por nombre/carnet. Al hacer clic en una persona se aísla **su** ruta; hay
  un botón para volver a «Todas» (vista general de todos los responsables).
  El `chofer_id` de cada traza es el `sub` del token del dispositivo, así que
  nunca se mezclan rutas entre teléfonos.
- **`/conexion`** — apartado «Conexión móvil» del menú: muestra la URL/IP que
  el celular debe usar (`GET /auth/movil`, variable `MOBILE_API_URL`), con
  botón de copiar. Si se entra al panel por IP en vez de `localhost`, también
  sugiere `http://<ip>:3001` → `http://<ip>:3000`. El endpoint informa
  `modo: lan|remoto`: una URL `192.168.x.x` solo funciona dentro de la Wi‑Fi
  del CDL.

**Trabajo fuera de la red local (otro municipio):** la IP privada deja de
responder. Publica el API con VPN institucional o con dominio/IP pública detrás
de HTTPS y configura `MOBILE_API_URL=https://tu-dominio` en `.env`; luego
`docker compose up -d --build api web`. No abras el puerto 3000 sin HTTPS: la
app envía el token JWT del dispositivo.

Para una **prueba inmediata sin dominio** se puede usar un túnel HTTPS temporal:
`cloudflared tunnel --url http://localhost:3000` entrega una URL
`https://<nombre>.trycloudflare.com`; pégala en `MOBILE_API_URL`, reinicia la API
y actualiza la URL en la app (Perfil → Servidor del TED). Esa URL cambia al
reiniciar el túnel: no sirve como producción permanente. En la sesión actual
está activo `https://dom-any-brown-handhelds.trycloudflare.com` y
`/auth/movil` responde `modo: "remoto"`.

Cuando cambies de red ejecuta:
```powershell
powershell -ExecutionPolicy Bypass -File scripts\actualizar-ip.ps1
```
Detecta la IP Wi‑Fi, actualiza `.env` y reinicia la API. Para fijarla:
`scripts\ip-fija.ps1` (ejecutar como Administrador; para fijar `192.168.1.11/24`,
gateway `192.168.1.1`). En la sesión actual la Wi‑Fi tiene `192.168.0.129/24`,
por eso el APK y el `.env` usan esa IP.

## App del chofer (Android nativo)

Ubicación: `C:\Users\rosme\Documentos\Grado\smre-chofer-kotlin`

App **Kotlin + Jetpack Compose** (reemplaza la versión Flutter, que se conserva
en `smre-chofer` como referencia):

- Registro único: lee el IMEI en Android ≤ 9; en Android 10+ captura el
  **Android ID** como identificador único del teléfono. El chofer no lo ve ni
  puede editarlo: solo completa responsable y territorio. Sin Keycloak.
- Captura GPS cada **500 ms** en movimiento y **3 s** detenido, con
  `PRIORITY_HIGH_ACCURACY` y sin distancia mínima.
- Servicio en primer plano con `PARTIAL_WAKE_LOCK`; sobrevive a la pantalla
  apagada y al cierre de la actividad.
- Cola **SQLite** offline-first; sincronización cada 10 s + `WorkManager` cada
  15 min.
- Escaneo continuo de maletas (CameraX + ML Kit barcode) con validación HMAC,
  geocerca de 300 m y cola de eventos.
- Territorio precargado: circunscripción (20–28) → municipio (48) → provincia
  (16).
- Servidor configurable (por defecto `http://192.168.0.129:3000`; en campo se
  cambia a la URL pública desde Perfil → Servidor del TED). El túnel de
  Cloudflare usado en las pruebas fue temporal y ya no está activo: para trabajar
  fuera de la LAN hace falta una URL definitiva (VPN institucional o dominio
  HTTPS).

```powershell
$env:JAVA_HOME="C:\Users\rosme\.jdks\jbr-21.0.11"
cd "C:\Users\rosme\Documentos\Grado\smre-chofer-kotlin"
.\gradlew.bat :app:assembleDebug
```

APK: `app\build\outputs\apk\debug\app-debug.apk`

> En un teléfono físico usa la IP LAN de la PC (ej. `http://192.168.1.50:3000`)
> y permite el puerto 3000 en el firewall.

---

## Operadores de CDL (app separada + panel web)

El CDL tiene su propio rol `cdl`, independiente de `chofer` (responsable de
maleta). El responsable **no** puede registrar ni sacar maletas del CDL.

- **Panel web `/cdl`**: resumen por línea de despacho (últimas 24 h), bitácora
  de todos los escaneos con filtros por línea, circunscripción y resultado, y
  administración de operadores (solo `admin`). La credencial se muestra una
  sola vez al crear el operador.
- **App `smre-cdl-kotlin`** (APK `bo.gob.ted.smre_cdl.debug`): ingreso con la
  credencial, dos fases separadas — **Registro** (armado, días antes) y
  **Despacho** (salida del CDL + en camino) —, escáner continuo, entrada manual
  de código, GPS obligatorio con geocerca de 300 m y resultados en pantalla.
- Endpoints: `POST /cdl/registrar`, `/cdl/acceso`, `/cdl/escanear`,
  `GET /cdl/sesion`, `/cdl/escaneos`, `/cdl/resumen` y `/cdl/operadores`.
- Tablas: `cdl_operadores` y `cdl_escaneos` (migración
  `postgres/init/09-cdl-operadores.sql`; la API las crea si faltan).
- Conexión: en la pantalla de acceso de la app se coloca la **URL HTTPS de la
  VPN** institucional. Sin esa infraestructura solo funciona dentro de la LAN.

```powershell
$env:JAVA_HOME="C:\Users\rosme\.jdks\jbr-21.0.11"
cd "C:\Users\rosme\Documentos\Grado\smre-cdl-kotlin"
.\gradlew.bat :app:assembleDebug
```

---

## Estado y pendientes

- [x] Stack Docker (PostgreSQL/PostGIS, Redis, API, Keycloak, Nginx, Web)
- [x] API GPS idempotente + WebSocket en tiempo real
- [x] Panel con línea fluida y feed de alertas
- [x] Motor de alertas (5 reglas)
- [x] Historial por ruta/fecha + reproducción + exportación CSV
- [x] Realm/clientes/roles/usuarios Keycloak + login OIDC PKCE
- [x] Validación real de JWT en la API
- [x] Exigir token en todos los endpoints de datos y WebSocket
- [x] Autenticación en la app móvil (Keycloak + almacenamiento seguro)
- [x] Registro único de dispositivos por IMEI + tokens JWT de dispositivo
- [x] App Android nativa (Kotlin/Compose) con GPS adaptativo y cola offline
- [x] Grafana con dashboards operativo y predictivo
- [x] Regresión lineal (ETA, batería y velocidad) en SQL y API
- [x] Módulo de maletas electorales: QR firmado HMAC, geocerca, actas y bitácora
- [x] Escaneo QR y registro de hitos en la app móvil
- [x] Rol `cdl` separado: registro y despacho de maletas por línea
- [x] App CDL independiente + panel web `/cdl` con bitácora de escaneos
- [x] Almacenamiento de actas desacoplado (`local` / MinIO opcional)
- [x] Predictor de maletas necesarias: panel 48×7 del OEP, MCO por municipio,
      validación leave-one-election-out, intervalos al 95 % y exportación CSV
- [ ] MinIO para fotos de actas (imagen no accesible en la red actual)
- [ ] Respaldos automáticos de PostgreSQL
- [ ] Pruebas en dispositivo Android físico
