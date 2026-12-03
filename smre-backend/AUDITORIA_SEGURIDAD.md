# Auditoría técnica de seguridad — SMRE

**Fecha:** 2026-12-03
**Alcance:** API NestJS, panel web Next.js, apps Android (responsable y CDL), PostgreSQL/PostGIS, Keycloak, Grafana y despliegue por Cloudflare Tunnel.
**Modo:** auditoría correctiva (cada hallazgo se corrigió, compiló y verificó antes de continuar).
**Entorno verificado:** producción en `https://smre.site`, `https://api.smre.site`, `https://auth.smre.site` y `https://grafana.smre.site`.

> Este documento es evidencia de la auditoría. No contiene el prompt de auditoría ni credenciales.

---

## 1. Resumen ejecutivo

El sistema quedó **operativo y endurecido** tras la auditoría. Se corrigieron los hallazgos de mayor impacto: CORS abierto, WebSocket sin control de origen ni de rol, arranque con autenticación desactivada, ausencia de rate limit, carreras en la cadena de estados de maletas, validación de identidad de dispositivos, límites de subida y cabeceras de seguridad.

Quedan **riesgos residuales aceptados** que no bloquean un piloto controlado, pero sí deben cerrarse antes de una operación electoral crítica: contraseñas de desarrollo, ausencia de CI/pruebas automatizadas, backups no ensayados, dependencias moderadas de Nest 10 y ventana de histórico del panel predictivo.

**Veredicto:** apto para piloto y operación controlada; **no apto todavía** para producción electoral crítica sin rotación de secretos, CI y ensayo de recuperación.

---

## 2. Inventario y arquitectura (fase 1)

| Componente | Tecnología | Exposición |
|---|---|---|
| API | NestJS 10 + TypeScript | `api.smre.site` tras Cloudflare Tunnel |
| Panel | Next.js 16.5.0 + React 18.3.1 + Leaflet 1.9.4 | `smre.site` |
| Identidad | Keycloak 24, realm `smre` | `auth.smre.site` |
| Analítica | Grafana 11.1.0 (Viewer anónimo, embebido) | `grafana.smre.site` |
| Datos | PostgreSQL + PostGIS, Redis | red interna Docker |
| Apps | Android Kotlin (responsable y CDL) | HTTPS con datos móviles |
| Almacenamiento | Volumen local `/data/actas` | sin MinIO/S3 |

- **Recintos:** 838 recintos electorales + 1 CDL (`CDL-CBB-01`).
- **Roles:** `admin`, `monitor`, `chofer`, `cdl`. Keycloak aprovisiona `admin` y `monitor`; los dispositivos reciben JWT propios con rol `chofer`.
- **Flujo de maletas:** `registrada → en_custodia → en_camino → en_recinto → en_retorno → en_cdl`, con geocerca de 300 m validada en servidor.
- **Sin pruebas automatizadas ni CI/CD** al inicio (excluyendo dependencias). Se añadió una prueba de humo repetible en `api/test/smoke.mjs`.

---

## 3. Hallazgos corregidos

| ID | Hallazgo | Corrección | Verificación |
|---|---|---|---|
| F-01 | CORS aceptaba cualquier origen | Allowlist `CORS_ORIGINS` + `*.smre.site` (`api/src/common/cors.ts`) | `https://smre.site` permitido; `https://evil.example` sin cabecera CORS |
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

### 4.3 Prueba de humo

`api/test/smoke.mjs` → **6/6**: health con BD, 401 sin token, CORS, lote GPS sin auth, `choferId` inventado y cabeceras de seguridad.

---

## 5. Dependencias y riesgos residuales (fase 6)

### 5.1 Dependencias

- **Web:** 0 vulnerabilidades.
- **API:** 6 moderadas, todas por `file-type` a través de `@nestjs/common` (bomba de descompresión ZIP). `file-type` **no se usa** en el código; el vector no es alcanzable hoy.
- **Plan:** migrar a Nest 12 cuando el ecosistema lo permita; mientras tanto, no se aceptan archivos ZIP ni se expone `file-type`.

### 5.2 Riesgos aceptados

| Riesgo | Severidad | Mitigación actual | Cierre recomendado |
|---|---|---|---|
| Contraseñas de desarrollo en panel, Keycloak y Grafana | Alta | Acceso solo por HTTPS y roles | Rotar antes de operar con datos reales |
| Secretos de desarrollo en `.env.prod` (`QR_SECRET`, `DEVICE_*`, BD) | Alta | `.env.prod` ignorado por Git | Rotar, custodiar en gestor de secretos y sacar de OneDrive |
| Grafana público sin login (`grafana.smre.site`) | Alta | Viewer anónimo por requisito de embebido | Cloudflare Access, proxy autenticado o quitar la ruta pública |
| Tokens de dispositivo válidos 30 días y sin revocación | Alta | Firma HS256 y huella del teléfono al emitir | TTL corto + endpoint de revocación + re-registro si se pierde el equipo |
| Sin CI ni pruebas automatizadas | Alta | Smoke test manual | Pipeline con build, lint y smoke en cada push |
| Backups no ensayados | Alta | Volumen Docker persistente | Backup+restore programado y probado |
| Sin rate limit en ingestión GPS y alertas | Media | Lote máximo de 1000 puntos | Límite por dispositivo/IP en `/gps/*` y `/alertas` |
| Rate limit solo en 4 endpoints y en memoria | Media | Instancia única | Redis o gateway si se escala |
| Sin MFA en panel/Keycloak y sin bloqueo por intentos verificado | Media | Contraseñas y roles | MFA para `admin`/`monitor` y política de bloqueo |
| CSP mínima y tokens en `localStorage` | Media | React escapa por defecto | CSP con `script-src` y evaluar cookies `HttpOnly` |
| Subida valida el MIME declarado, no el contenido real | Media | Allowlist + `nosniff` + `inline` | Verificar magic bytes y antivirus |
| Nest 10 con 6 moderadas | Media | `file-type` no alcanzable | Actualización mayor planificada |
| Sin logs de seguridad centralizados ni alertas | Media | Logs de contenedor | Recolector + alertas de 401/403/429 |
| CORS permite cualquier `*.smre.site` | Baja | Allowlist por dominio | Enumerar subdominios concretos |
| `/health` público informa estado de la BD | Baja | Solo estado | Restringir o minimizar el detalle |
| Predictivo sin datos recientes | Baja | Ventana de 60 min | Replay de demostración o ampliar ventana |
| APK 3D no reinstalada | Baja | Código compilado | Reinstalar cuando el equipo esté conectado |
| Datos de prueba de campo sin limpiar | Baja | Solo datos de demostración | Decidir si se conservan como evidencia o se purgan |
| Túnel Cloudflare como único punto de entrada | Baja | URL fija y TLS | Ruta de contingencia documentada |

---

## 6. Madurez por dominio (fase 7)

| Dominio | Nota (1–5) | Comentario |
|---|---:|---|
| Transporte y exposición | 5 | TLS, túnel sin IP pública, HSTS y cabeceras |
| Autenticación y autorización | 4 | Roles y tokens de dispositivo; falta rotación/2FA |
| Validación de entrada | 4 | DTOs, límites y MIME; falta WAF |
| Lógica de negocio | 4 | Geocerca y concurrencia resueltas; faltan pruebas automatizadas |
| Datos y almacenamiento | 4 | PostGIS y volumen local; falta backup probado |
| Observabilidad | 4 | Grafana, health con BD; faltan alertas de seguridad |
| Dependencias | 3 | 6 moderadas sin parche en la línea actual |
| Pruebas y CI/CD | 1 | Sin pipeline ni suite automatizada |
| Documentación y operación | 3 | Despliegue documentado; falta runbook de incidentes |

**Madurez global: 3,6/5 — aceptable con reservas.**

---

## 7. Veredicto y próximos pasos (fase 8)

**Veredicto:** el sistema es **apto para piloto controlado y demostración real con datos móviles**, con los controles de acceso y la cadena de estados verificados. **No es apto aún para producción electoral crítica** hasta cerrar los riesgos altos de proceso.

### Prioridad inmediata

1. Rotar contraseñas y secretos de desarrollo.
2. Montar CI (build + smoke) y ampliar la suite (geocerca, concurrencia, roles).
3. Ensayar backup y restauración de PostgreSQL y actas.
4. Reinstalar la APK con marcador 3D y validar navbar/mapa en dispositivo real.

### Prioridad media

5. Evaluar SSO para Grafana o restringirlo por red.
6. Mover el rate limit a Redis si se escala la API.
7. Planificar la actualización a Nest 12.
8. Decidir replay de demostración o ampliación de ventana para el panel predictivo.

---

## 8. Commits de la auditoría

| Commit | Contenido |
|---|---|
| `873a813` | Cierre de hallazgos de seguridad y saneamiento de dependencias |
| `b2bd441` | Validación de origen en el upgrade WebSocket de `/gps` |
| `6aa1595` | HSTS/cabeceras en panel y API, y cierre de WebSocket al expirar token |

Todos subidos a `origin/main`.
