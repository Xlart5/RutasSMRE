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
`/health` y `/auth/config` son públicos.

Endpoints:

- `GET /auth/config` — configuración pública del cliente OIDC.
- `GET /auth/perfil` — valida el `Bearer` y devuelve usuario, roles y expiración.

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
| POST   | `/maletas`                    | `admin`        | Crea maleta + recinto destino                 |
| GET    | `/maletas`                    | autenticado    | Lista con filtros `estado`, `rutaId`, `q`     |
| GET    | `/maletas/estadisticas`       | autenticado    | KPIs por estado y actas                       |
| POST   | `/maletas/validar`            | autenticado    | Verifica firma HMAC y devuelve siguiente paso |
| GET    | `/maletas/:codigo`            | autenticado    | Detalle + bitácora de eventos                 |
| GET    | `/maletas/:codigo/qr`         | autenticado    | PNG del QR firmado (`SMRE1\|codigo\|firma`)    |
| POST   | `/maletas/:codigo/evento`     | `monitor`/`admin` | Multipart: entrega, recojo, verificación   |
| GET    | `/maletas/:codigo/acta`       | autenticado    | Acta de entrega o recojo (`?tipo=`)           |

Máquina de estados: `armada → entregada → recogida → verificada`. Cada evento
guarda actor, coordenadas, distancia al recinto (geocerca de 300 m), observaciones
y acta opcional (JPG/PNG/WEBP/PDF, máx. 12 MB). El QR se firma con
`QR_SECRET` (HMAC-SHA256); cualquier alteración devuelve HTTP 400.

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
| `/maletas`  | KPIs, alta de maletas, QR firmado, bitácora y carga de actas    |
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

## App del chofer (Flutter)

Ubicación: `C:\Users\rosme\Documentos\Grado\smre-chofer`

- Captura GPS cada **300 ms** con `distanceFilter: 0`.
- Servicio en primer plano (rastreo con pantalla apagada).
- Cola **SQLite** offline-first; sincronización automática cada 8 s.
- Login OIDC contra Keycloak (`smre-mobile`); tokens cifrados con `flutter_secure_storage`.
- Renovación automática del token y reintento único ante HTTP 401.
- Escaneo QR de maletas (`mobile_scanner`) con validación de firma, captura de
  ubicación y foto del acta (`image_picker`) para entrega/recojo/verificación.
- Servidor y Keycloak configurables (por defecto `http://10.0.2.2:3000` y `http://10.0.2.2:8080` para emulador).

```powershell
cd "C:\Users\rosme\Documentos\Grado\smre-chofer"
flutter analyze
flutter test
flutter build apk --debug
```

APK: `build\app\outputs\flutter-apk\app-debug.apk`

> En un teléfono físico usa la IP LAN de la PC (ej. `http://192.168.1.50:3000`)
> y permite el puerto 3000 en el firewall.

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
- [x] Grafana con dashboards operativo y predictivo
- [x] Regresión lineal (ETA, batería y velocidad) en SQL y API
- [x] Módulo de maletas electorales: QR firmado HMAC, geocerca, actas y bitácora
- [x] Escaneo QR y registro de hitos en la app móvil
- [x] Almacenamiento de actas desacoplado (`local` / MinIO opcional)
- [ ] MinIO para fotos de actas (imagen no accesible en la red actual)
- [ ] Respaldos automáticos de PostgreSQL
- [ ] Pruebas en dispositivo Android físico
