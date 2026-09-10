# SMRE — Sistema de Monitoreo y Rutas Electorales

Aplicación Flutter (móvil + web) para el Tribunal Electoral Departamental de
Cochabamba: monitoreo en tiempo real del traslado de maletas electorales,
con registro de ubicación online/offline, escaneo de maletas y alertas
automáticas.

> **Importante:** este código se generó en un entorno sin SDK de Flutter ni
> acceso a pub.dev, por lo que **no ha sido compilado ni probado en un
> dispositivo real**. Está escrito siguiendo los patrones estándar de
> Flutter/Riverpod/Firebase y debería compilar con ajustes mínimos, pero
> revísalo como el primer borrador de un compañero de equipo, no como código
> ya probado en producción.

## 1. Estructura del proyecto

```
lib/
  core/theme/            Colores y tema (paleta institucional del TED)
  data/models/           Modelos de datos (usuario, ruta, punto GPS, maleta, alerta, recinto)
  data/repositories/     Acceso a Firestore/Firebase Auth
  data/local/            Cola offline de puntos GPS (Hive)
  services/              LocationService, ConnectivityService, SyncService
  presentation/providers/ Riverpod: auth, rutas, maletas, alertas, sync
  presentation/router/    go_router con redirección por rol
  presentation/screens/
    auth/                Login (compartido)
    chofer/               App móvil: ruta/mapa, escaneo QR, historial
    monitor/               Panel web: mapa en tiempo real, alertas
    admin/                  Panel web: gestión de choferes/recintos
  presentation/widgets/   AppShell (layout web), ConexionChip
functions/                Cloud Functions (Node/TypeScript): anomalías y alertas
firestore.rules           Reglas de seguridad por rol
firestore.indexes.json    Índices compuestos requeridos por las consultas
firebase.json             Configuración de Firebase (hosting, functions, emuladores)
```

La app **es una sola base de código**: el rol del usuario (`chofer`,
`monitorizador`, `administrador`) determina a qué pantallas se le redirige
(`app_router.dart`), por lo que el mismo build sirve tanto para el APK del
chofer como para el despliegue web del panel de monitoreo. Si prefieres
compilar dos binarios separados (más livianos), se puede dividir en dos
entry points (`main_mobile.dart` / `main_web.dart`) más adelante sin tocar
la arquitectura.

## 2. Requisitos previos

- Flutter SDK 3.22+ (`flutter --version`)
- Una cuenta de Firebase con Blaze plan activado (Cloud Functions lo requiere)
- Node.js 20 (para las Cloud Functions)
- Una API key de **Google Maps Platform** con Maps SDK for Android/iOS/JavaScript habilitado

## 3. Configuración de Firebase

```bash
npm install -g firebase-tools
dart pub global activate flutterfire_cli

firebase login
firebase projects:create smre-ted-cochabamba   # o usa un proyecto existente

flutterfire configure
```

`flutterfire configure` sobrescribirá `lib/firebase_options.dart` con las
credenciales reales de tu proyecto (actualmente contiene solo placeholders
`REEMPLAZAR`).

Habilita en la consola de Firebase:
- **Authentication** → método de correo/contraseña.
- **Firestore Database** → modo producción (las reglas ya están en `firestore.rules`).
- **Cloud Functions** (requiere plan Blaze).

Despliega reglas, índices y funciones:

```bash
firebase deploy --only firestore:rules,firestore:indexes
cd functions && npm install && cd ..
firebase deploy --only functions
```

## 4. Instalación del proyecto Flutter

```bash
flutter pub get

# Genera el adaptador de Hive para PuntoGpsModel (data/models/punto_gps_model.dart)
dart run build_runner build --delete-conflicting-outputs
```

Agrega tu API key de Google Maps:
- **Android**: `android/app/src/main/AndroidManifest.xml` → meta-data `com.google.android.geo.API_KEY`.
- **iOS**: `ios/Runner/AppDelegate.swift` → `GMSServices.provideAPIKey(...)`.
- **Web**: `web/index.html` → `<script src="https://maps.googleapis.com/maps/api/js?key=TU_API_KEY"></script>`.

## 5. Ejecutar

```bash
# App móvil (chofer) en un dispositivo/emulador Android o iOS
flutter run -d android

# Panel web (monitorizador/administrador)
flutter run -d chrome
```

## 6. Crear el primer usuario administrador

El registro de usuarios no está expuesto públicamente (por seguridad, solo
el administrador da de alta choferes y monitorizadores — ver reglas de
Firestore). Para crear el primer administrador manualmente:

1. En **Authentication → Users**, agrega un usuario con correo y contraseña.
2. En **Firestore → usuarios**, crea un documento con **ID = UID del usuario
   recién creado** y estos campos:

```json
{
  "nombre": "Nombre Apellido",
  "email": "correo@ted.gob.bo",
  "rol": "administrador",
  "activo": true
}
```

Desde el panel de administración ya podrás dar de alta choferes (mismo
procedimiento, con `"rol": "chofer"` y `"municipioAsignado": "..."`) y
monitorizadores (`"rol": "monitorizador"`).

## 7. Notas de diseño relevantes

- **Offline-first (RNF02):** todo punto GPS se guarda primero en Hive
  (`OfflineQueue`) y solo después se intenta subir a Firestore. `SyncService`
  reintenta automáticamente cuando `ConnectivityService` detecta que volvió
  la conexión — ningún punto se pierde.
- **Detección de parada > 5s (RF04):** calculada en el cliente
  (`LocationService`, constante `kUmbralParadaSegundos`) y reforzada del
  lado del servidor en `functions/src/index.ts` (`onPuntoGpsCreado`).
- **Alerta de maleta no asignada (RF08):** `MaletaRepository.registrarEntrega/
  registrarRecojo` marca `coincideAsignacion=false`; la Cloud Function
  `onMaletaActualizada` genera la alerta automáticamente.
- **Optimización de ruta:** `optimizarRuta` (Cloud Function callable) trae
  un fallback simple por vecino más cercano; el `TODO` marca dónde conectar
  la Directions API de Google Maps con `optimizeWaypoints: true` para una
  optimización real, tal como se describe en el marco teórico del documento
  del proyecto.
- **Reglas de seguridad:** un chofer solo puede leer/escribir su propia
  ruta y sus propios puntos GPS; monitorizadores y administradores tienen
  acceso de lectura a todo. Ver `firestore.rules`.

## 8. Pendientes sugeridos para la siguiente iteración

- Conectar `optimizarRuta` a la Directions API real de Google Maps.
- Registrar el `recintoActualId` en el escaneo (`scan_screen.dart` tiene un
  `TODO`) cruzando la posición GPS actual con el recinto más cercano.
- Exportación de reportes (PDF/Excel) desde el panel web (sección 4.6.9 del
  documento del proyecto).
- Notificaciones push (Firebase Cloud Messaging) para alertas críticas —
  el paquete `firebase_messaging` ya está en `pubspec.yaml`, falta la
  integración de la UI y el token por dispositivo.
- Pruebas unitarias de `LocationService` y `SyncService` (lógica más
  sensible del sistema).
