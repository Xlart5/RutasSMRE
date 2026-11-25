# SMRE Chofer · Android nativo (Kotlin + Jetpack Compose)

Aplicación del **Sistema de Monitoreo de Recursos Electorales (SMRE)** para el
Tribunal Electoral Departamental de Cochabamba. Reemplaza la app Flutter por una
app Android nativa, optimizada para **máxima precisión GPS** y **bajo consumo de
batería**, con registro único por identificador del dispositivo y funcionamiento offline.

---

## 1. Resumen funcional

| Función | Implementación |
|---|---|
| Registro único por dispositivo | Onboarding de 2 pasos + bloqueo local y en servidor |
| Rastreo GPS de alta precisión | `FusedLocationProviderClient`, 500 ms en movimiento |
| Ahorro de batería | 3 s cuando el vehículo está detenido + servicio en primer plano |
| Cola offline | SQLite (`SQLiteOpenHelper`), envío por lotes |
| Sincronización | Inmediata cada 10 s + `WorkManager` cada 15 min |
| Maletas electorales | Escaneo continuo CameraX + ML Kit, cadena de estados y geocerca de 300 m |
| Trazabilidad | Entrega, recojo, verificación y observaciones |
| Alertas | Motor local (parada, velocidad, batería, señal, sin red, SOS) |
| Territorio | Circunscripción → municipio → provincia (48 municipios) |
| Exportación | CSV del recorrido compartido con FileProvider |
| Identidad del dispositivo | Token JWT propio emitido por la API (30 días) |

## 2. Requisitos

- JDK 21 (`C:\Users\rosme\.jdks\jbr-21.0.11`)
- Android SDK con `platforms/android-37.0` y `build-tools/36.0.0`
- Gradle 9.3.1 (wrapper incluido), AGP 9.1.0, Kotlin 2.4.0
- `minSdk 26`, `targetSdk 36`, `compileSdk 37`

`local.properties` debe apuntar al SDK:

```properties
sdk.dir=C\:\\Users\\rosme\\AppData\\Local\\Android\\Sdk
```

## 3. Compilar

```powershell
$env:JAVA_HOME="C:\Users\rosme\.jdks\jbr-21.0.11"
$env:Path="$env:JAVA_HOME\bin;$env:Path"
cd C:\Users\rosme\Documentos\Grado\smre-chofer-kotlin
.\gradlew.bat :app:assembleDebug
```

APK resultante:

```
app\build\outputs\apk\debug\app-debug.apk
```

Para instalarlo en un teléfono conectado por USB:

```powershell
adb install -r app\build\outputs\apk\debug\app-debug.apk
```

## 4. Arquitectura

```
smre.chofer
├── MainActivity / SmreApp          Arranque, tema y contenedor de dependencias
├── di/ServiceLocator               Instancias únicas (DB, DataStore, API, repositorio)
├── data
│   ├── Models.kt                   Registro, Punto, AlertaLocal, EventoMaleta, Stats
│   ├── geo/CochabambaGeo.kt        División político-electoral precargada
│   ├── local/DbHelper.kt           SQLite: puntos, alertas, cola de maletas
│   ├── prefs/RegistroStore.kt      DataStore: registro único, token, servidor
│   ├── remote/SmreApi.kt           Cliente OkHttp + JSON
│   └── repo/SmreRepository.kt      Reglas de negocio y reconciliación
├── security/DeviceIdentity.kt      IMEI / ANDROID_ID, huella, UUID deterministas
├── location/GpsTracker.kt          Fused Location Provider adaptativo
├── location/LocationUtils.kt       Posición puntual para hitos de maletas
├── service/TrackingService.kt      Servicio en primer plano + motor de alertas
├── sync/SyncWorker.kt              WorkManager (periódico y bajo demanda)
├── util/GeoUtils.kt                Haversine
└── ui
    ├── theme/Theme.kt              Paleta institucional (azul/dorado)
    ├── components/Ui.kt            Componentes reutilizables y formateadores
    ├── onboarding/                 Registro en 2 pasos (responsable + territorio)
    ├── home/                       Panel del recorrido
    ├── track/                      Traza GPS en canvas + exportación CSV
    ├── maletas/                    Escaneo QR y eventos
    ├── alertas/                    Historial de alertas
    ├── perfil/                     Datos, servidor y diagnóstico
    └── RootScreen.kt               Navegación inferior y permisos
```

Sin Hilt, Room ni KSP: solo `SQLiteOpenHelper`, `DataStore` y un
`ServiceLocator`. Menos dependencias, compilación más rápida y sin procesadores
de anotaciones.

## 5. Estrategia GPS

`GpsTracker` solicita actualizaciones con:

```kotlin
LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, intervaloMs)
    .setMinUpdateIntervalMillis(intervaloMs)
    .setMinUpdateDistanceMeters(0f)     // no descartar puntos por distancia
    .setMaxUpdateDelayMillis(intervaloMs * 2)
    .setWaitForAccurateLocation(false)
```

- **Movimiento:** 500 ms (2 Hz), igual que el tracker Flutter original.
- **Detenido más de 60 s:** 3 s, para no gastar batería sin perder el hilo.
- Cada muestra se guarda **primero en SQLite**; el envío ocurre después.
- El servicio es `foregroundServiceType="location"` con `PARTIAL_WAKE_LOCK`
  acotado a 12 h, por lo que el rastreo continúa con la pantalla apagada.
- La alerta de precisión se dispara si el GPS entrega más de ±50 m.

## 6. Identidad única del dispositivo (registro único)

El chofer **nunca ve ni puede editar** este dato: se lee del sistema en segundo
plano y se usa directamente al registrar.

1. Android ≤ 9: se intenta leer el **IMEI** real con `READ_PHONE_STATE`.
2. Android 10+: el sistema lo bloquea, así que se usa el **ANDROID_ID** (64 bits,
   único por dispositivo, usuario y clave de firma). Si falla, se genera un
   UUID guardado en almacenamiento privado.
3. El administrador puede, si el TED lo exige, pedir al chofer el IMEI de
   `*#06#` fuera de la app; el registro queda atado al identificador leído.
4. De él se derivan:
   - `choferId` = UUID v3 determinista (`UUID.nameUUIDFromBytes`).
   - `dispositivoId` = SHA-256 del identificador (nunca se envía en claro al GPS).
   - `fingerprint` = SHA-256 que mezcla ANDROID_ID + número de serie + IMEI.
5. El registro se escribe en `DataStore` **una sola vez**. Si la huella no
   coincide al abrir la app, se bloquea el acceso (`PantallaBloqueo`).
6. En el servidor, la tabla `dispositivos` tiene `imei_hash` y `chofer_id`
   únicos: un dispositivo no puede registrarse dos veces ni desde otro teléfono.

### Flujo de registro (offline-first)

```
Onboarding (2 pasos: responsable + territorio)
        └─► POST /dispositivos/registrar
              ├─ 201/200 → token guardado, servidorOk = true
              ├─ 409 (huella distinta) → POST /dispositivos/acceso
              │        ├─ 200 → token
              │        └─ 403 → bloqueo "dispositivo vinculado a otro teléfono"
              └─ 0/404/5xx → registro local, reintento con WorkManager
```

## 7. Contrato con la API

### Registro

`POST /dispositivos/registrar` (público)

```json
{
  "imei": "356938035643809",
  "imeiFuente": "IMEI",
  "nombre": "Juan Carlos Mamani Quispe",
  "cargo": "Responsable de maletas",
  "carnet": "1234567",
  "circunscripcion": 26,
  "municipio": "Cliza",
  "provincia": "Germán Jordán",
  "choferId": "0b5f4c1e-...",
  "fingerprint": "9d2c..."
}
```

Respuesta:

```json
{
  "token": "<jwt HS256>",
  "expiraEn": 1789000000000,
  "dispositivo": { "choferId": "...", "municipio": "Cliza", "...": "..." }
}
```

### Acceso desde el mismo teléfono

`POST /dispositivos/acceso` → `{ "imei": "...", "fingerprint": "..." }`

### Token de dispositivo

- Emisor `smre-dispositivo`, audiencia `smre-api`, algoritmo HS256.
- Vigencia 30 días (`DEVICE_JWT_SECRET`).
- Claims: `sub` (choferId), `rol: "chofer"`, `realm_access.roles = ["chofer"]`,
  datos del responsable y últimos 4 dígitos del IMEI.
- El guard global acepta tokens de Keycloak **o** de dispositivo.
- `POST /gps/punto` y `/gps/batch` verifican que `choferId` coincida con el
  `sub` del token.

### Sincronización GPS

`POST /gps/batch`

```json
{
  "puntos": [{
    "eventId": "uuid",
    "choferId": "uuid",
    "rutaId": "uuid",
    "dispositivoId": "hash",
    "latitud": -17.4123,
    "longitud": -66.1234,
    "velocidadKmh": 42.5,
    "precisionMetros": 3.2,
    "bateriaPct": 88,
    "conectado": true,
    "timestampEvento": "2026-11-20T14:03:21.000Z"
  }]
}
```

### Maletas (v2.1.0)

Escáner continuo con **CameraX + ML Kit barcode** (QR, Data Matrix, Aztec,
PDF417, Code 128/39/93, Codabar, EAN-13/8, UPC-A/E e ITF), con linterna y
lectura automática sin capturas: funciona como un escáner de supermercado.

- **Aviso automático de geocerca**: cada 5 s la app compara el GPS con los
  recintos de la circunscripción. Al entrar a **≤ 300 m** de un recinto aparece,
  en cualquier pestaña, un diálogo: *«Estás dentro de la geocerca del recinto
  electoral <nombre>»* con el botón **«Escanear maleta electoral»**. Ese botón
  fija el recinto como destino y abre el escáner, de modo que la maleta queda
  asignada automáticamente al recinto donde se está descargando. El aviso no se
  repite hasta salir más de 350 m y volver a entrar.

- `GET /maletas/cdl` y `GET /maletas/recintos?circunscripcion=N&q=` → catálogo
  geocercado; la app precarga los recintos de la circunscripción del responsable.
- `POST /maletas/validar` → valida la firma HMAC del QR (acepta también el
  código impreso sin firma) y devuelve el siguiente paso, el lugar requerido,
  la distancia y si se puede avanzar.
- `POST /maletas/registrar` → **primer escaneo en el CDL**: registra la maleta
  en estado `registrada` (exige estar a ≤ 300 m del CDL).
- `POST /maletas/:codigo/evento` → cadena completa:
  `salida_cdl` → `en_custodia` → `en_camino` → `en_recinto` → `en_retorno` → `en_cdl`.
  El servidor rechaza (403) cualquier transición fuera de los 300 m del CDL o
  del recinto; el botón de la app se habilita solo cuando la geocerca pasa.
- El alta de recintos y la ubicación del CDL los gestiona el **super admin**
  desde el panel web `/maletas → CDL y recintos (admin)`.
- Si no hay red al confirmar, el evento queda en SQLite y se envía al
  reconectar; los rechazos del servidor (geocerca/estado) se descartan.

### Mapa, ruta y alertas

- La campanita con el número de alertas sin leer va junto a «Hola, <nombre>»
  (sin app bar azul): al tocarla abre «Alertas». La navegación inferior ya no
  incluye Alertas; en su lugar está **Ruta**.
- «Ruta» muestra **solo el mapa**: los recintos asignados al municipio y
  provincia del registro del responsable (el catálogo OEP lleva ahora esos
  campos, calculados con los límites municipales del CPV-2024) y la **ruta
  óptima** que visita hasta 3 recintos en orden de vecino más cercano, con
  traza por carretera vía OSRM. La ruta se dibuja en **azul con borde blanco,
  halo suave y brillo interior**, con destellos animados recorriendo la línea;
  los recintos son **pines con sombra, degradado y aro blanco** numerados 1, 2 y
  3 (oro, azul y azul marino) y el punto de partida es un punto azul con anillos.
  Incluye tarjeta de zona + minutos estimados y una pastilla inferior con
  recintos, distancia y municipio. Si no hay GPS o no se puede consultar el
  catálogo, muestra un aviso con **Reintentar** en vez de una ruta vacía.
  El mapa base es el OSM claro habitual.
- «Recorrido» muestra un **mapa real OpenStreetMap (osmdroid)** con la traza GPS
  azul del dispositivo con borde blanco y la **ruta al recinto destino** con el
  mismo estilo azul/borde blanco del mapa web (traza por carretera vía OSRM;
  línea recta de respaldo sin internet). Incluye zoom +/‑, encuadre, centro en
  el recinto, arrastre, pinza y marcadores con sombra (origen con anillos y
  destino con estrella). La primera carga de teselas requiere internet; luego
  osmdroid las reutiliza desde su caché local.
- `POST /alertas` → notify SOS y observaciones al panel del TED; exige token de
  dispositivo y que `choferId` coincida con el `sub` del token.
- Si no hay red, la alerta queda en SQLite y se envía en la próxima
  sincronización (evitando duplicados con un mutex).

## 8. Datos territoriales

`CochabambaGeo.kt` contiene las 9 circunscripciones uninominales (20–28), las 16
provincias y los 48 municipios del departamento, tomados de la separata oficial
del OEP Cochabamba 2025:

- Circunscripción 20–22: Cochabamba (Cercado, por distritos) y Colcapirhua.
- 23: Sacaba. 24: Shinahota, Puerto Villarroel, Villa Tunari, Chimoré.
- 25: 14 municipios del cono sur y trópico (incluye Raqaypampa).
- 26: 16 municipios del valle alto (incluye Cuchumuela, omitido en la tabla
  oficial por error de imprenta).
- 27: 9 municipios del noroeste. 28: Tiquipaya y Quillacollo.

La pantalla de territorio muestra **solo** los municipios de la circunscripción
elegida y completa la provincia automáticamente.

## 9. Permisos

| Permiso | Uso |
|---|---|
| `ACCESS_FINE_LOCATION` / `COARSE` | Rastreo GPS |
| `FOREGROUND_SERVICE_LOCATION` | Servicio en primer plano |
| `POST_NOTIFICATIONS` | Notificación persistente del rastreo |
| `CAMERA` | Escaneo de QR (se pide al abrir el escáner) |
| `READ_PHONE_STATE` | Intentar leer el IMEI en Android ≤ 9 |
| `INTERNET` / `ACCESS_NETWORK_STATE` | Sincronización |

## 10. Prueba en dispositivo

1. Levantar el backend (`docker compose up -d`). El APK trae por defecto la URL
   HTTPS del túnel de pruebas
   `https://dom-any-brown-handhelds.trycloudflare.com`, así que el
   celular funciona con **datos móviles**, sin depender de la Wi‑Fi del servidor.
   El túnel es temporal: en producción se reemplaza por la VPN/dominio HTTPS
   institucional desde **Perfil → Servidor del TED**. Para pruebas en LAN también
   sirve la IP (`http://192.168.0.129:3000`). La web **Conexión móvil** muestra
   la URL vigente del backend.
2. Instalar el APK. Si se hace por USB con `adb`, el APK de depuración requiere
   `adb install -r -t app-debug.apk`.
3. El alta solicita únicamente **nombre completo, carnet de identidad, cargo
   y territorio** (sin recinto). El identificador se toma del sistema
   automáticamente y no aparece en pantalla. Si el dispositivo ya estaba
   registrado con una versión anterior, use **Perfil → Borrar registro local**
   y vuelva a registrarse para cargar el carnet (el servidor actualiza el alta
   de forma idempotente).
4. Iniciar el rastreo, caminar unos metros y revisar **Recorrido**: la traza se
   dibuja con los puntos reales y el contador de pendientes baja al sincronizar.
5. Activar modo avión: los puntos siguen guardándose; al reconectar se envían
   automáticamente.
6. Escanear un QR generado por el panel (`GET /maletas/:codigo/qr`) y registrar
   la entrega.

## 11. Limitaciones conocidas

- **IMEI en Android 10+:** bloqueado por el sistema para apps normales. La app
  captura automáticamente el **Android ID** (64 bits, único por dispositivo,
  usuario y clave de firma) y lo usa como identificador; si se desea el IMEI
  para el TED, se puede escribir manualmente (`*#06#`). El registro se protege
  con una huella SHA-256 que mezcla Android ID + número de serie + IMEI, y el
  servidor rechaza cualquier duplicado (409/403).
- **Pantalla completa:** la actividad oculta barra de estado y de navegación;
  se muestran de forma transitoria al deslizar desde el borde.
- **Escáner QR:** requiere Google Play Services (módulo de escaneo). Si no está
  disponible, la app permite escribir el código a mano.
- **GPS en interiores:** la precisión puede superar los 50 m; la app lo reporta
  como alerta de señal débil, pero no descarta el punto.
- **Emparejamiento con el panel:** el `choferId` se deriva del IMEI (UUID v3).
  El panel muestra ese identificador; si se compara con choferes históricos de
  Flutter (UUID v4 aleatorios) no habrá coincidencia.
