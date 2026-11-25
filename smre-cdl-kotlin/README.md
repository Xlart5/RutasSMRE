# SMRE CDL · App de operadores de CDL

App Android nativa (Kotlin + Jetpack Compose) **independiente** de la app del
responsable de maleta. La usan los operadores de las **5–6 líneas de despacho**
del CDL para:

1. **Registro (armado de maletas)**, días antes de la elección.
2. **Despacho**, el día antes / día de elecciones: `salida_cdl` → `en camino`.

Un dispositivo queda vinculado de forma única a un operador y a una línea. El
responsable de maleta **no puede** registrar ni sacar maletas del CDL: el
backend solo acepta esas acciones con el rol `cdl`.

## Flujo

- El administrador crea el operador en la web **`/cdl` → Operadores de CDL**
  (nombre, carnet, línea, circunscripción y CDL). La credencial `CDL-XXXXXXXXXX`
  se muestra **una sola vez**.
- El operador instala esta APK, escribe la credencial y (si aplica) la URL HTTPS
  de la VPN. El celular queda ligado a esa línea; el identificado se calcula con
  Android ID / IMEI y una huella estable que sobrevive a reinstalaciones.
- En la pantalla elige **Registro** o **Despacho**, escanea con la cámara (QR o
  Code 128, modo «supermercado») o escribe el código manualmente. En **Despacho
  no se pide recinto ni transporte**: la asignación al recinto la hace el
  responsable de maleta desde su app; el operador CDL solo escanea para avanzar
  los estados.
- Cada escaneo exige GPS y se valida en servidor contra la **geocerca de 300 m**
  del CDL. Si falla, queda registrado como error en la bitácora del panel.

La app muestra el resultado inmediato y los últimos escaneos de esa línea. El
panel web `/cdl` muestra el resumen por línea y la bitácora completa con filtros
y actualización automática cada 15 s.

## Conexión (VPN / HTTPS)

El CDL suele estar fuera de la red del centro de cómputo. Esta app **no depende
de la Wi‑Fi local**: en el campo de «Servidor SMRE» se coloca la URL HTTPS
definitiva (VPN institucional o dominio con TLS), por ejemplo
`https://smre.ted.gob.bo`. Para pruebas en la misma red se puede usar la IP:
`http://192.168.0.129:3000`. En la sesión actual el APK trae por defecto el
túnel `https://dom-any-brown-handhelds.trycloudflare.com`.

El backend publica `GET /auth/movil` con el modo `lan` o `remoto` según la
variable `MOBILE_API_URL` de `.env`.

## Compilación

```powershell
$env:JAVA_HOME="C:\Users\rosme\.jdks\jbr-21.0.11"
cd "C:\Users\rosme\Documentos\Grado\smre-cdl-kotlin"
.\gradlew.bat :app:assembleDebug --no-daemon --console=plain
```

APK: `app\build\outputs\apk\debug\app-debug.apk` (`bo.gob.ted.smre_cdl.debug`).

## Endpoints usados

| Método | Ruta | Uso |
|---|---|---|
| `POST` | `/cdl/registrar` | Primer ingreso del celular con la credencial |
| `POST` | `/cdl/acceso` | Renovación de token del dispositivo |
| `GET` | `/cdl/sesion` | Datos del operador (línea, circunscripción, CDL) |
| `POST` | `/cdl/escanear` | Registro o despacho, con GPS y modo |
| `GET` | `/maletas/cdl` | Catálogo de CDL activos |
