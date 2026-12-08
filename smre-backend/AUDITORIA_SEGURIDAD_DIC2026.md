# Auditoría de seguridad SMRE — 7 de diciembre de 2026

Revisión de todo el sistema (API NestJS, panel Next.js, app del notario, CDL,
infraestructura) después de los cambios de plazos y hora real. Complementa
`AUDITORIA_SEGURIDAD.md` (3 de diciembre), que cubre lo ya corregido.

**Alcance de las pruebas:** producción (`*.smre.site`) respondió 530 (origen
apagado), así que no se atacó en vivo. Se probó en local: panel en desarrollo
con API simulada, validación real de los DTO de la API compilada y funciones del
servicio de maletas. Nada se escribió en la base de producción.

## Hallazgos

| # | Severidad | Hallazgo | Estado |
|---|---|---|---|
| H-01 | **Crítica** | XSS almacenado desde el registro público hasta el mapa de Rutas | **Corregido** y verificado |
| H-02 | **Alta** | Registro público de dispositivos: suplantación de notario por CI e identidades ilimitadas | **Corregido** (código de activación) |
| H-03 | **Alta** | Token de dispositivo sin notario vinculado salta las reglas de propiedad de maletas | **Corregido** |
| H-04 | **Alta** | La firma del QR se elude enviando el código sin firma | **Corregido** y probado |
| H-05 | **Alta** | `engine.io` 6.6.12: DoS por agotamiento de memoria (GHSA-c8pq-854x-25q2) | **Corregido** (6.6.13) |
| H-06 | Media | Keycloak 24.0.1 desactualizado y consola `/admin` publicada en `auth.smre.site` | Revisión de config |
| H-07 | Media | Inyección de fórmulas en los CSV exportados | Pendiente en la API (el CSV de códigos del panel ya se protege) |
| H-08 | Media | API y Keycloak usan el superusuario de PostgreSQL (`smre_admin`) | Revisión de config |
| H-09 | Media | La geocerca confía en coordenadas enviadas por el celular | Revisión de código |
| H-10 | Baja | Escaneos sin señal pueden fecharse hasta 7 días atrás | Revisión de código |
| H-11 | Baja | Fotos de verificación de recinto sin validar magic bytes | Revisión de código |
| H-12 | Baja | App: tráfico HTTP en claro permitido y token sin cifrar en DataStore | Revisión de código |
| H-13 | Baja | `docker-compose.yml` (desarrollo) publica 5432, 6379, 8080… en todas las interfaces | Revisión de config |

### H-01 · XSS almacenado (crítica)

- `POST /dispositivos/registrar` es público y acepta `nombre` libre (3–120
  caracteres). El DTO aceptó `<img src=x onerror="document.title='XSS-SMRE'">`
  sin errores.
- `pages/rutas.tsx` lo recibe de `GET /dispositivos` y
  `components/RutasMap.tsx:96` lo pone sin escapar en `bindTooltip` de Leaflet
  (que usa `innerHTML`). `municipio` tiene el mismo problema.
- La CSP permite `script-src 'unsafe-inline'`, así que el `onerror` se ejecuta.
- **Prueba:** al pasar el mouse sobre la ruta, el título de la página cambió a
  `XSS-SMRE`.
- **Impacto:** un anónimo con `curl` ejecuta JavaScript en la sesión del
  administrador. El token está en `localStorage`, así que puede robarlo o usar la
  API como admin (revertir asignaciones, desvincular notarios, cerrar alertas).
- **Corrección:** escapar en `RutasMap.tsx` (como ya hacen `MapaPuntos` y
  `MapView`). Además, rechazar `<`, `>` y `"` en los nombres en el servidor y
  retirar `'unsafe-inline'` con una CSP de nonce.

### H-02 · Registro público sin control (alta)

- La identidad del celular la genera el propio celular (IMEI, ANDROID_ID o un
  UUID aleatorio). Con `curl` se pueden crear identidades sin límite (30 por
  minuto por IP).
- `vincularDesdeDispositivo` une el celular al notario **solo por el CI** y gana
  el primero en registrarse. Quien conozca el CI de un notario que aún no instaló
  la app se queda con su asignación (recinto, vehículo, maletas).
- Con un CI que no está en el padrón, crea un notario nuevo (`creado_por = 'app'`).
- Cada identidad falsa puede mandar GPS y alertas, incluidas SOS (30 por minuto
  cada una), y saturar el panel el día de la elección.
- **Corrección:**
  - No crear notarios desde la app: el CI debe existir en el padrón.
  - Exigir un código de activación de un solo uso que entrega el TED, como ya se
    hace con los operadores del CDL.
  - No emitir token si el celular no queda vinculado a un notario.

### H-03 · Token de dispositivo sin notario (alta)

- Si el CI ya estaba vinculado a otro teléfono, `registrar` igual devuelve un
  token válido con rol `chofer`, pero sin notario.
- En `registrarEvento`, `ajenaParaNotario` y `notarioDelUsuario` devuelven
  `null` para ese token. Entonces no se aplican ni la regla de «maleta ajena»,
  ni el cupo, ni el bloqueo de abordaje, y `recintoCodigo` no se descarta.
- Con el código de una maleta (está impreso en ella), ese token puede avanzar su
  cadena de estados.
- **Corrección:** en `registrarEvento`, `validar` y `registrarEnCdl`, rechazar
  con 403 los tokens de dispositivo sin notario activo.

### H-04 · Firma del QR eludible (alta)

`codigoDesdePayload` rechaza una firma falsa, pero acepta cualquier texto
`[A-Z0-9-]{6,40}` sin firma (pensado para el ingreso manual). Resultados:

```
"SMRE1|SMRE-MAL-2026-AAAA0000|000…0"  -> null              (firma falsa: rechazado)
"MALETA-INVENTADA-001"                -> MALETA-INVENTADA-001 (aceptado)
```

`POST /maletas/registrar` (rol `chofer`) usa esa función: un notario puede dar de
alta maletas con códigos inventados.

**Corrección:** exigir el payload firmado para crear maletas. El ingreso manual
solo debe servir para buscar maletas que ya existen.

### H-05 · DoS en engine.io (alta)

`socket.io@4.8.4 → engine.io@6.6.12`. El handshake ocurre antes de validar el
token, así que lo puede explotar cualquiera.

**Corrección:** `npm audit fix` o un `overrides` a `engine.io@^6.6.13` (no es un
cambio de versión mayor). Las 6 vulnerabilidades moderadas de Nest 10 siguen
pendientes de la migración mayor.

### H-06 · Keycloak (media)

- Imagen `keycloak:24.0.1` (marzo de 2024). Hay correcciones de seguridad
  posteriores en la línea 24 y en las siguientes.
- Caddy y el túnel publican todo `keycloak:8080`, incluida `/admin`.
- **Corrección:** actualizar a la versión 26 vigente y bloquear `/admin` desde
  internet (regla en Cloudflare o Caddy). La administración se hace desde la red
  local o con Cloudflare Access.

### H-07 · CSV con fórmulas (media)

`celda()` en `asignacion.service.ts`, `ruteo.service.ts` y `gps.service.ts`
escapa comillas, pero no neutraliza textos que empiezan con `=`, `+`, `-` o `@`.
Un nombre como `=HYPERLINK(...)` (que entra por H-02) se ejecuta como fórmula al
abrir el CSV en Excel.

**Corrección:** anteponer `'` a esas celdas.

### H-08 · Superusuario de PostgreSQL (media)

`DATABASE_URL` y `KC_DB_USERNAME` usan `smre_admin`, que es el `POSTGRES_USER`
(superusuario). Hoy no hay inyección SQL, pero cualquier fallo futuro daría
control total, también sobre la base de Keycloak.

**Corrección:** un rol por servicio, con permisos solo sobre su propia base.

### H-09 · Geocerca del lado del cliente (media)

`exigirGeocerca` compara la latitud y longitud que manda el celular. Una app con
ubicación simulada las falsifica.

**Corrección:**
- Contrastar con los últimos puntos de `puntos_gps` de ese celular.
- En la app, marcar las ubicaciones con `isFromMockProvider` / `isMock` y
  enviarlas como alerta.

### H-10 · Fecha de los escaneos sin señal (baja)

La cabecera `X-Hora-Dispositivo` y `capturadoEn` las controla el cliente. Se
puede declarar un escaneo hasta 7 días atrás, aunque nunca antes del evento
anterior de la maleta. `recibido_en` conserva la hora real de recepción.

**Corrección:** limitar a 24 horas en los eventos de maleta y marcar en la
bitácora cuando `recibido_en − creado_en` pase de 15 minutos.

### H-11 a H-13 (baja)

- **H-11:** `recintos.service` valida solo el MIME de las fotos. Se sirven con
  `nosniff`, pero conviene reutilizar `firmaValida` como en las actas.
- **H-12:** en la app, `network_security_config` tiene
  `cleartextTrafficPermitted="true"`. Debería ser `false`, porque la API usa
  HTTPS. Además, el token se guarda sin cifrar en DataStore.
- **H-13:** en `docker-compose.yml`, los puertos deberían publicarse como
  `127.0.0.1:5432:5432`, etc.

## Correcciones aplicadas (7/12/2026)

- **H-01**
  - [RutasMap.tsx](web/components/RutasMap.tsx) escapa el nombre y el
    municipio con `escaparHtml` ([web/lib/html.ts](web/lib/html.ts)).
  - En el servidor, el decorador `@SinHtml()`
    ([api/src/common/sin-html.ts](api/src/common/sin-html.ts)) rechaza
    etiquetas HTML en los textos que mandan los celulares: registro del notario,
    registro del CDL, alertas, eventos de maleta y verificación de recintos.
  - Verificado en el navegador: el tooltip muestra el texto literal y el script
    no se ejecuta.
- **H-02**
  - El TED emite códigos de activación de un solo uso, de 8 caracteres y sin
    caracteres ambiguos. Se emiten desde **Notarios → Códigos de activación**
    (CSV para imprimir) o por fila (**Código**). Se guarda solo el
    HMAC-SHA256 del código, ligado al CI.
  - El celular solo se registra si el CI está en el padrón, no está vinculado a
    otro teléfono y el código coincide. El código se bloquea tras 10 intentos
    fallidos.
  - Ya no se crean notarios desde la app.
  - El mismo celular puede volver a registrarse sin código (reinstalación).
  - App del notario 2.9.0: campo «Código de activación» en el registro.
- **H-03**
  - `DispositivoTokenService.verificar` exige que el celular esté vinculado a
    un notario activo (misma consulta que la revocación). Desvincular o dar de
    baja a un notario corta su celular de inmediato.
  - Además, `registrarEvento` rechaza los celulares sin notario.
- **H-04:** `registrarEnCdl` exige el QR firmado. El código escrito a mano solo
  sirve para buscar maletas existentes.
- **H-05:** `overrides` de `engine.io` a 6.6.13. `npm audit` queda sin
  vulnerabilidades altas.

**Pruebas:**
- `test/seguridad.test.mjs` (6 pruebas nuevas) y las 33 unitarias previas
  pasan.
- `test/e2e-flujo.test.mjs` cubre:
  - CI fuera del padrón;
  - nombre con HTML;
  - registro sin código, con código incorrecto o con código de otro CI;
  - reutilización del código;
  - reinstalación;
  - maleta con código sin firma.
- La e2e necesita Docker (`scripts/pruebas-e2e.ps1`) y no se ha ejecutado
  todavía.

**Al desplegar:**
- Antes de la jornada hay que emitir los códigos e instalar la APK 2.9.0.
- Los notarios ya vinculados siguen funcionando sin código.
- Los celulares que hoy no tienen notario dejan de funcionar al desplegar.

## Correcciones aplicadas (8/12/2026)

- **Desvinculación:** `DispositivosService.acceder` ya no renueva el token de un
  celular sin notario activo (403). La app 2.9.1+ comprueba el vínculo al
  abrirse, muestra «Dispositivo bloqueado» y su botón «Volver al registro»
  conserva la cola local.
- **H-06**
  - Keycloak 24.0.1 → 24.0.5, el último parche de la línea 24.
  - El servicio `keycloak` es ahora una puerta nginx
    ([production/keycloak-puerta.conf](production/keycloak-puerta.conf)): niega
    `/admin` y `/realms/master` a las peticiones que llegan por Cloudflare
    (traen `CF-Connecting-IP`).
  - La consola queda en `http://localhost:8081/admin`, solo en el servidor.
  - Probado aparte con un Keycloak de prueba: internet → 403 en `/admin` y en
    master; el issuer no cambia.
  - Pendiente: migrar a Keycloak 26.
- **H-07:** `celdaCsv` ([api/src/common/csv.ts](api/src/common/csv.ts)) en los
  CSV de asignación, rutas e historial GPS. Los números negativos
  (coordenadas) no se tocan.
- **H-09:** la app 2.10.0 marca las ubicaciones simuladas (`isMock` /
  `isFromMockProvider`) y la API crea la alerta `gps_simulado` (alta).
  Pendiente: contrastar la geocerca con `puntos_gps` en el servidor.
- **H-10:** los escaneos de maletas aceptan como máximo 24 horas de
  antigüedad; el GPS sigue aceptando 7 días.
- **H-11:** las fotos de recintos pasan por `firmaValida`.
- **H-12:** la app solo permite HTTPS, salvo localhost y el emulador. El token
  sigue sin cifrar en DataStore.
- **H-13:** `docker-compose.yml` publica PostgreSQL, Redis, Keycloak, MinIO y
  Grafana solo en `127.0.0.1`.
- **`QR_SECRET`:** la API falla en producción si no está definido.
- **Redis:** ahora guarda los contadores del límite de solicitudes; antes
  estaba declarado pero no se usaba. Si Redis no responde, se usa la memoria.
- **Pendiente:** H-08 (un rol de PostgreSQL por servicio), MFA y rotación de
  secretos.

**Pruebas:**
- 4 pruebas nuevas en `test/seguridad.test.mjs`: 43/43 unitarias.
- Límite de solicitudes probado con Redis real y con Redis caído.

## Verificado sin hallazgo

- Todos los endpoints tienen `@Roles` o `@Public` explícito. Los públicos son
  solo `auth/config`, `auth/movil`, `health` y el registro/acceso de
  dispositivos y del CDL.
- Sin inyección SQL: todo lo interpolado son constantes o marcadores `$n`.
- Tokens de dispositivo: HMAC con `timingSafeEqual`, `iss`/`aud`/`exp` y
  revocación por `token_version`.
- GPS y alertas: el `choferId` debe coincidir con el `sub` del token.
- WebSocket: token de Keycloak con rol de panel y cierre cuando expira.
- CDL: credencial de 40 bits emitida por el administrador y ligada al teléfono.
- La API no arranca en producción sin `AUTH_ENABLED=true`. Los secretos
  obligatorios lanzan error en producción (salvo `QR_SECRET`, que tiene valor
  por defecto; conviene que también falle).
- Panel web: `npm audit` sin vulnerabilidades.

## Siguen abiertos desde la auditoría anterior

Rotación de secretos, MFA para `admin` y `monitor`, tokens del panel en
`localStorage` (agrava H-01) y CSP con `'unsafe-inline'` (permite H-01).

## Orden recomendado

1. H-01 (escapar y validar nombres).
2. H-03 y H-04 (rechazos en el servidor, cambios pequeños).
3. H-05 (override de engine.io).
4. H-02 (código de activación del TED).
5. H-06 y H-07.
6. El resto antes de operar con datos reales.
