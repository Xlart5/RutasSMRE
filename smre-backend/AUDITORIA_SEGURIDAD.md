# Auditoría técnica de seguridad — SMRE

**Fecha:** 2026-12-03
**Alcance:** API NestJS, panel web Next.js, apps Android (responsable y CDL), PostgreSQL/PostGIS, Keycloak, Grafana y despliegue por Cloudflare Tunnel.
**Modo:** auditoría correctiva (cada hallazgo se corrigió, compiló y verificó antes de continuar).
**Entorno verificado:** producción en `https://smre.site`, `https://api.smre.site`, `https://auth.smre.site` y `https://grafana.smre.site` (redirección al panel).

> Este documento es evidencia de la auditoría. No contiene el prompt de auditoría ni credenciales.

---

## 1. Resumen ejecutivo

El sistema quedó **operativo y endurecido**. En esta ronda se cerraron los riesgos altos que seguían abiertos:

- **Grafana ya no es público ni tiene login propio.** Se sirve dentro del panel (`https://smre.site/grafana-app`) mediante un proxy del mismo origen que inyecta la identidad de Keycloak. El subdominio `grafana.smre.site` solo redirige al panel. No hay acceso anónimo ni una segunda pantalla de credenciales.
- **Tokens de dispositivo con TTL de 7 días y revocación real.** Se añadió la versión de token (`token_version`) en `dispositivos` y `cdl_operadores`; los tokens ya emitidos se revocaron y los nuevos incluyen `ver`.
- **Rate limit en ingestión GPS y alertas**, por usuario autenticado o IP real de Cloudflare.
- **Validación de magic bytes** en actas, además del MIME declarado.
- **CORS con lista explícita** (se eliminó el comodín `*.smre.site`).
- **Logs de seguridad** para 401/403/429 con IP, ruta y usuario (sin cuerpos ni tokens).
- **Keycloak con protección de fuerza bruta** y política de contraseñas.
- **CI de build** para API, panel y apps Android.
- **Backup y restauración ensayados** de PostgreSQL y actas, con verificación de conteos.
- **Predictivo con datos**: usa la última ventana de 60 minutos con datos por chofer, no una hora exacta contra `now()`.

**Veredicto:** apto para piloto y operación controlada. Para producción electoral crítica quedan acciones de proceso: rotar secretos de desarrollo, enrolar MFA, migrar tokens del panel a cookies `HttpOnly` y actualizar Nest 10.

---

## 2. Inventario y arquitectura (fase 1)

| Componente | Tecnología | Exposición |
|---|---|---|
| API | NestJS 10 + TypeScript | `api.smre.site` tras Cloudflare Tunnel |
| Panel | Next.js 16.5.0 + React 18.3.1 + Leaflet 1.9.4 | `smre.site` |
| Identidad | Keycloak 24, realm `smre` | `auth.smre.site` |
| Analítica | Grafana 11.1.0 interna (`grafana-core`) + proxy del panel | solo `https://smre.site/grafana-app` |
| Datos | PostgreSQL + PostGIS, Redis | red interna Docker |
| Apps | Android Kotlin (responsable y CDL) | HTTPS con datos móviles |
| Almacenamiento | Volumen local `/data/actas` | sin MinIO/S3 |

- **Recintos:** 838 recintos electorales + 1 CDL (`CDL-CBB-01`).
- **Roles:** `admin`, `monitor`, `chofer`, `cdl`. Keycloak aprovisiona `admin` y `monitor`; los dispositivos reciben JWT propios con rol `chofer`/`cdl`.
- **Flujo de maletas:** `registrada → en_custodia → en_camino → en_recinto → en_retorno → en_cdl`, con geocerca de 300 m validada en servidor.
- **Grafana:** contenedor `grafana-core` sin puerto publicado, `auth.proxy` habilitado, `auth.anonymous=false`, formulario de login deshabilitado. El panel pide un token de 8 h a la API, lo guarda en una cookie `HttpOnly` (`smre_grafana`) y el proxy inyecta `X-WEBAUTH-USER`/`X-WEBAUTH-ROLE`. El rol de Keycloak `admin` se mapea a `Admin` y `monitor` a `Viewer`.

---

## 3. Hallazgos corregidos

| ID | Hallazgo | Corrección | Verificación |
|---|---|---|---|
| F-01 | CORS aceptaba cualquier origen | Allowlist `CORS_ORIGINS` con dominios explícitos (`api/src/common/cors.ts`) | `https://smre.site` permitido; `https://evil.example` sin cabecera CORS |
| F-02 | WebSocket `/gps` sin autenticación y sin validar origen en el upgrade | Token obligatorio, solo `admin`/`monitor`, `allowRequest` con allowlist y cierre al expirar | Sin token/chofer rechazados; admin conecta; origen ajeno no abre |
| F-03 | La API arrancaba con `AUTH_ENABLED != true` | Fail-closed en producción (`main.ts`) | Revisión de código y arranque del contenedor |
| F-04 | Sin límite de intentos en registro/acceso | `RateLimitGuard` 30 req/min por IP+ruta, IP de Cloudflare | 35 intentos → 30×400 y 5×429 |
| F-05 | Carrera al cambiar estado de maleta | Transacción + `UPDATE ... WHERE estado = $n` + `rowCount` → 409 | Dos `en_camino` simultáneos → 201 y 409 |
| F-06 | Geocerca solo en cliente | Validación server-side (≤ 300 m) | Registro en `0,0` → 400 |
| F-07 | `/health` no comprobaba la base | Ping real a PostgreSQL; 503 si falla | `database:"ok"` en producción |
| F-08 | Lecturas internas accesibles a cualquier autenticado | `@Roles('admin','monitor')` en GPS, analítica, predicción, rutas, maletas y alertas | Chofer → 403 en endpoints de panel |
| F-09 | `choferId` aceptado sin validar | UUID v3 derivado del IMEI (`smre:chofer:<imei>`) | `choferId` inventado → 400 |
| F-10 | Subida de actas sin límite ni tipo | 12 MB máximo y allowlist JPG/PNG/WEBP/PDF | 13 MB → 413; MIME no permitido → 400 |
| F-11 | Dependencias con CVEs críticas/altas | Next 16.5.0, overrides `ws`/`postcss`, retiro de MinIO | `web`: 0 vulnerabilidades; `api`: 6 moderadas |
| F-12 | Panel y API sin HSTS/`nosniff`/anti-clickjacking | Cabeceras en `next.config.js` y `main.ts` | Verificadas por HTTPS |
| F-13 | Socket autenticado sobrevivía al token | Cierre programado al `exp` del JWT | Revisión de código + reconexión del panel |
| F-14 | Grafana público y con login propio | `grafana-core` interno, `auth.proxy`, anónimo y login deshabilitados; proxy `/grafana-app` con cookie `HttpOnly`; `grafana.smre.site` redirige al panel | Admin → `Admin`; monitor → `Viewer`; sin cookie → 401; subdominio → 302 |
| F-15 | Tokens de dispositivo de 30 días sin revocación | TTL 7 días, claim `ver`, `token_version` en `dispositivos` y `cdl_operadores`; tokens previos revocados | Perfil 200 antes de revocar; 401 después de `token_version+1` |
| F-16 | Sin rate limit en GPS y alertas | 120/min en `/gps/punto`, 30/min en `/gps/batch` y `/alertas`, por usuario o IP | 123 intentos GPS → 120×400 + 3×429; 33 alertas → 30×400 + 3×429 |
| F-17 | El acta validaba solo el MIME declarado | Verificación de firma real (JPEG/PNG/WEBP/PDF) antes de guardar | HTML declarado `image/jpeg` → 400; estado de la maleta sin cambios |
| F-18 | CORS aceptaba cualquier subdominio | Lista explícita; `*.smre.site` eliminado | Prueba de humo 6/6 |
| F-19 | Sin logs de seguridad | `SecurityLogFilter` global para 401/403/429 | Logs con `429 POST /gps/punto ... usuario=admin` |
| F-20 | Sin CI ni backup probado | Workflow `.github/workflows/ci.yml`; scripts `backup.ps1` y `restore-verify.ps1` | Build API/web/Android; restauración con conteos idénticos y 2 actas verificadas |
| F-21 | Sin bloqueo por intentos en Keycloak | `bruteForceProtected=true`, 5 fallos, espera máxima 900 s, política de contraseñas | Configuración verificada por Admin API |
| F-22 | Predictivo vacío tras una pausa | Ventana de 60 min **con datos** por chofer; `ultima_lectura` visible | `v_prediccion_chofer` devuelve la última sesión del chofer demo |

### Verificado sin hallazgo

- **Inyección SQL:** `q=' OR 1=1--` y `'; DROP TABLE maletas;--` devuelven 0 filas; las tablas siguen intactas (consultas parametrizadas).
- **Path traversal en actas:** la clave se genera con UUID + tipo validado; `StorageService` normaliza y elimina `..`.
- **JWT manipulado o expirado:** 401.
- **Lote GPS > 1000 puntos:** 400 (`@ArrayMaxSize(1000)`).
- **Enlaces QR:** payload `SMRE1|<codigo>|<hmac>` verificado en servidor.

---

## 4. Evidencia de pruebas (fases 4–5)

### 4.1 Cadena completa de una maleta

Maleta de prueba `AUDIT-TEST-001` en `CDL-CBB-01`:

| Evento | Resultado |
|---|---|
| `salida_cdl` | 201 → `en_custodia` |
| `en_camino` concurrente A/B | 409 / 201 (sin doble transición) |
| `llegada_recinto` | 201 → `en_recinto` |
| `salida_recinto` | 201 → `en_retorno` |
| `llegada_cdl` | 201 → `en_cdl` |
| `salida_cdl` repetida | 409 (cadena completa) |

Datos de prueba eliminados al terminar; `CDL-CBB-01` restaurado a `-17.3340774, -66.2307009`.

### 4.2 Pruebas adversariales

| Prueba | Resultado |
|---|---|
| JWT con firma alterada | 401 |
| JWT expirado | 401 |
| `POST /gps/batch` con 1001 puntos | 400 |
| Acta de 13 MB | 413 |
| 35 intentos a `/dispositivos/acceso` | 30×400 + 5×429 |
| SQLi en `q` (maletas y escaneos) | 0 filas, sin error 500 |
| WebSocket sin token | rechazado |
| WebSocket con token de chofer | rechazado |
| WebSocket con token admin | conectado |
| WebSocket con `Origin: https://evil.example` | upgrade no abierto |
| WebSocket sin `Origin` (cliente nativo) | abierto, pero exige token |

### 4.3 Grafana con login único

| Prueba | Resultado |
|---|---|
| `https://smre.site/grafana-app/...` sin cookie | 401 |
| `https://grafana.smre.site/` | 302 → `https://smre.site/grafana` |
| Sesión con token Keycloak `admin` | 200; `grafanaBootData.user.login=admin`, `orgRole=Admin` |
| Sesión con token Keycloak `monitor` | 200; `orgRole=Viewer` |
| API del tablero `smre-operacion` | 200 |
| `/grafana-app/api/health` | 200 |
| Formulario de login de Grafana | deshabilitado |
| Acceso anónimo | deshabilitado |

La cookie de analítica es `HttpOnly`, `SameSite=Lax`, `Secure` y dura 8 h; el panel la renueva cada 30 min mientras la sesión de Keycloak siga activa.

### 4.4 Revocación de tokens de dispositivo

| Paso | Resultado |
|---|---|
| Registrar dispositivo temporal y llamar `/auth/perfil` | 200 |
| Incrementar `token_version` | — |
| Repetir `/auth/perfil` con el mismo token | 401 `Token de dispositivo revocado` |
| Limpieza del dispositivo temporal | OK |

Además se incrementó `token_version` de todos los dispositivos y operadores CDL existentes: los tokens emitidos antes de esta ronda quedaron revocados. La app del chofer renueva automáticamente al recibir 401; los operadores CDL deben volver a ingresar su credencial.

### 4.5 Rate limit, actas y backup

| Prueba | Resultado |
|---|---|
| `POST /alertas` × 33 (límite 30/min) | 30×400 + 3×429 |
| `POST /gps/punto` × 123 (límite 120/min) | 120×400 + 3×429 |
| Acta HTML declarada `image/jpeg` | 400; estado de la maleta sin cambios |
| `backup.ps1` | dump + actas + manifiesto SHA-256 |
| `restore-verify.ps1` | recintos 839, maletas 4, dispositivos 1, CDL 4; 2 actas verificadas |
| Base temporal de verificación | eliminada al terminar |

### 4.6 Prueba de humo

`api/test/smoke.mjs` → **6/6**: health con BD, 401 sin token, CORS, lote GPS sin auth, `choferId` inventado y cabeceras de seguridad.

---

## 5. Dependencias y riesgos residuales (fase 6)

### 5.1 Dependencias

- **Web:** 0 vulnerabilidades.
- **API:** 6 moderadas, todas por `file-type` a través de `@nestjs/common` (bomba de descompresión ZIP). `file-type` **no se usa** en el código; el vector no es alcanzable hoy.
- **Plan:** migrar a Nest 12 cuando el ecosistema lo permita; mientras tanto, no se aceptan archivos ZIP ni se expone `file-type`.

### 5.2 Riesgos residuales

| Riesgo | Severidad | Mitigación actual | Cierre recomendado |
|---|---|---|---|
| Contraseñas de desarrollo en panel, Keycloak y Grafana | Alta | Acceso solo por HTTPS, roles y bloqueo por intentos | Rotar antes de operar con datos reales |
| Secretos de desarrollo en `.env.prod` (`QR_SECRET`, `DEVICE_*`, BD) | Alta | `.env.prod` ignorado por Git | Rotar, custodiar en gestor de secretos y sacar de OneDrive |
| Sin MFA en panel/Keycloak | Media | Bloqueo por fuerza bruta (5 fallos, 900 s) y política de contraseñas | Enrolar TOTP para `admin`/`monitor`; requiere que cada usuario configure su autenticador |
| Tokens del panel en `localStorage` | Media | React escapa por defecto; CSP restrictiva | Mover la sesión a cookies `HttpOnly` con un BFF que proxifique la API |
| CSP con `script-src 'unsafe-inline'` | Media | Next.js inyecta scripts inline; no se renderiza HTML de usuario | Nonce por petición en middleware de Next.js |
| Rate limit en memoria | Media | Instancia única | Redis o gateway si se escala |
| Nest 10 con 6 moderadas | Media | `file-type` no alcanzable | Actualización mayor planificada |
| Sin logs de seguridad centralizados ni alertas | Media | Logs de contenedor con 401/403/429 | Recolector + alertas |
| `/health` público informa estado de la BD | Baja | Solo estado | Restringir o minimizar el detalle |
| APK 3D no reinstalada | Baja | Código compilado | Reinstalar cuando el equipo esté conectado |
| Datos de prueba de campo sin limpiar | Baja | Solo datos de demostración | Decidir si se conservan como evidencia o se purgan |
| Túnel Cloudflare como único punto de entrada | Baja | URL fija y TLS | Ruta de contingencia documentada |
| Rotación de `QR_SECRET`/PostgreSQL | Baja | Etiquetas y volúmenes actuales | Ventana coordinada; puede invalidar QR impresos |

---

## 6. Madurez por dominio (fase 7)

| Dominio | Nota (1–5) | Comentario |
|---|---:|---|
| Transporte y exposición | 5 | TLS, túnel sin IP pública, HSTS, cabeceras y Grafana cerrado |
| Autenticación y autorización | 4 | Roles, SSO único y revocación de dispositivos; falta MFA |
| Validación de entrada | 4 | DTOs, límites, MIME + magic bytes; falta WAF |
| Lógica de negocio | 4 | Geocerca y concurrencia resueltas; CI de build |
| Datos y almacenamiento | 5 | PostGIS, backup y restauración probados |
| Observabilidad | 4 | Grafana, health con BD y logs de seguridad; faltan alertas |
| Dependencias | 3 | 6 moderadas sin parche en la línea actual |
| Pruebas y CI/CD | 3 | Pipeline de build; falta suite funcional automatizada |
| Documentación y operación | 4 | Despliegue, backup y runbook básico documentados |

**Madurez global: 4,1/5 — apta para piloto controlado.**

---

## 7. Veredicto y próximos pasos (fase 8)

**Veredicto:** el sistema es **apto para piloto controlado y demostración real con datos móviles**, con SSO único, roles verificados, revocación de dispositivos, rate limit, backup probado y CI. **No es apto aún para producción electoral crítica** hasta rotar secretos, enrolar MFA y completar la suite funcional.

### Prioridad inmediata

1. Rotar contraseñas y secretos de desarrollo (`QR_SECRET`, PostgreSQL, `DEVICE_HASH_PEPPER`) en una ventana coordinada.
2. Enrolar TOTP para `admin`/`monitor` en Keycloak y activar el flujo condicional.
3. Reinstalar la APK con marcador 3D y validar navbar/mapa en dispositivo real.
4. Añadir pruebas funcionales de geocerca, concurrencia y roles al CI.

### Prioridad media

5. Mover la sesión del panel a cookies `HttpOnly` con BFF.
6. CSP con nonce por petición.
7. Mover el rate limit a Redis si se escala la API.
8. Planificar la actualización a Nest 12.
9. Centralizar logs y alertas de seguridad.

---

## 8. Commits de la auditoría

| Commit | Contenido |
|---|---|
| `873a813` | Cierre de hallazgos de seguridad y saneamiento de dependencias |
| `b2bd441` | Validación de origen en el upgrade WebSocket de `/gps` |
| `6aa1595` | HSTS/cabeceras en panel y API, y cierre de WebSocket al expirar token |
| `66bd65c` | Endurecimiento de CORS, rate limit y subida de actas |

Todos subidos a `origin/main`. Los cambios de esta ronda se registran en el commit siguiente.
