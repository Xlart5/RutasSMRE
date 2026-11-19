# SMRE · Sistema de Monitoreo de Rutas Electorales

Plataforma institucional para el **TED Cochabamba** que permite rastrear en tiempo real las rutas de transporte de material electoral, detectar desvíos y anomalías, auditar el recorrido histórico y garantizar la trazabilidad de las maletas mediante códigos QR firmados.

El repositorio es un monorepo con el backend, el panel web, la app móvil del chofer, la infraestructura y la documentación del proyecto de grado.

---

## Arquitectura

```
┌─────────────┐   ┌──────────────┐   ┌───────────────┐
│ App chofer  │   │ Panel web    │   │ Grafana       │
│ Flutter     │   │ Next.js      │   │ Dashboards    │
└──────┬──────┘   └──────┬───────┘   └───────┬───────┘
       │  GPS / QR        │  REST / WS        │ SQL
       └────────┬─────────┴───────────────────┘
                │
         ┌──────▼───────┐      ┌──────────────┐
         │ Nginx        │─────▶│ API NestJS   │
         │ Reverse proxy│      │ REST + WS    │
         └──────┬───────┘      └──┬────────┬──┘
                │                 │        │
         ┌──────▼───────┐  ┌──────▼────┐ ┌─▼─────────┐
         │ Keycloak     │  │ PostgreSQL│ │ Redis     │
         │ OIDC / JWT   │  │ + PostGIS │ │ Cache     │
         └──────────────┘  └───────────┘ └───────────┘
```

| Componente | Tecnología | Puerto local |
|---|---|---|
| API | NestJS + TypeScript | `3000` |
| Panel web | Next.js + React | `3001` |
| Keycloak | OIDC / OAuth2 | `8080` |
| Grafana | Dashboards | `3002` |
| PostgreSQL | PostGIS 16 | `5432` |
| Redis | Cache / pub-sub | `6379` |
| Nginx | Reverse proxy | `80` / `443` |

---

## Estructura del repositorio

```
.
├── smre-backend/            # Backend, panel web e infraestructura
│   ├── api/                 # API NestJS (GPS, alertas, maletas, analítica)
│   ├── web/                 # Panel Next.js (mapa en vivo, historial, maletas)
│   ├── postgres/init/       # Esquema SQL, PostGIS, alertas, regresión
│   ├── grafana/             # Datasource y dashboards aprovisionados
│   ├── nginx/               # Configuración del reverse proxy
│   ├── scripts/             # Aprovisionamiento de Keycloak
│   └── docker-compose.yml   # Stack completo
├── smre-chofer/             # App Flutter del chofer (GPS, QR, actas)
├── SMRE_App_Flutter/        # Versión anterior con Firebase (legado)
└── *.pdf / *.docx / *.pptx  # Documentación y defensa del proyecto de grado
```

---

## Funcionalidades principales

- **Rastreo GPS en tiempo real** cada 0.3 s, con almacenamiento geoespacial (PostGIS), idempotencia y difusión por WebSocket.
- **Motor de alertas** con reglas de desvío, detención prolongada, exceso de velocidad, pérdida de señal y geocerca, con deduplicación.
- **Historial y auditoría** con filtros, estadísticas, reproducción del recorrido, exportación CSV y control de acceso.
- **Trazabilidad de maletas** con QR firmado (HMAC-SHA256), estados `armada → entregada → recogida → verificada`, actas y bitácora.
- **Analítica predictiva** con regresión lineal en SQL nativo y dashboards en Grafana.
- **Seguridad** con Keycloak (Authorization Code + PKCE en web, cliente público en móvil), validación JWT RS256 contra JWKS y roles `monitor` / `admin`.
- **Interfaz responsive** con design system propio, tema claro/oscuro y visualización 3D en el acceso.

---

## Puesta en marcha

### Requisitos

- Docker Desktop con Compose v2
- Flutter 3.x (solo para compilar la app móvil)

### Backend y panel web

```bash
cd smre-backend
cp .env.example .env      # completar secretos locales
docker compose up -d --build
```

Servicios disponibles:

- Panel web: <http://localhost:3001>
- API: <http://localhost:3000>
- Keycloak: <http://localhost:8080>
- Grafana: <http://localhost:3002>

> Los esquemas SQL de `postgres/init/` solo se ejecutan al crear el volumen por primera vez. Para aplicarlos sobre una base existente, ejecutar cada archivo con `psql` dentro del contenedor.

### App móvil

```bash
cd smre-chofer
flutter pub get
flutter run
```

La app consume la API mediante OIDC y requiere configurar la URL base del backend para el entorno local.

---

## Documentación

- [`smre-backend/README.md`](smre-backend/README.md): arquitectura, endpoints, variables de entorno y operación.
- `Proyecto integrador Final2.pdf`: documento de tesis.
- `Presentacion_Capitulo_I_SMRE.pptx`: presentación de defensa.

---

## Seguridad

- Ningún archivo `.env` ni credencial real se versiona; solo se incluye `.env.example`.
- Los QR se firman con `QR_SECRET` y se comparan en tiempo constante.
- El acceso a la API y al WebSocket exige un token válido emitido por Keycloak.
- Las actas se almacenan con driver local por defecto; MinIO es opcional mediante `--profile minio`.

---

## Estado del proyecto

Sistema funcional desplegado en entorno local con stack completo, pruebas de humo, auditoría responsive y flujo de trazabilidad validado. Pendientes conocidos: pruebas en dispositivo Android físico y configuración de un remoto de respaldo para actas.
