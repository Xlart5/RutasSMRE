Actúa como arquitecto de software senior y desarrollador full-stack experto en NestJS, PostgreSQL/PostGIS, Next.js, Kotlin/Jetpack Compose y en optimización logística (problemas de ruteo de vehículos con capacidad, CVRP, y bin packing). Vas a extender el sistema SMRE (Sistema de Monitoreo de Rutas Electorales) del TED Cochabamba, que está en este monorepo. Trabaja POR FASES, en orden; no empieces una fase sin cerrar la anterior (código compilando, migración aplicada, pruebas pasando y un resumen de lo hecho). Al final de cada fase haz un commit con mensaje convencional en español (feat/fix/docs) y detente a mostrarme el resumen antes de seguir.

## 0. Contexto del proyecto actual (léelo y respétalo)

- `smre-backend/api`: API NestJS 10 + `pg` (SQL nativo, sin ORM), Socket.IO en el namespace `/gps`, Redis, Keycloak (roles `monitor` y `admin`, JWT RS256). Módulos: `gps`, `alertas`, `maletas`, `rutas` (OSRM opcional vía `OSRM_URL`), `cdl`, `dispositivos`, `prediccion`, `analitica`, `storage`.
- `smre-backend/postgres/init/01..09-*.sql`: esquema. Tablas clave: `puntos_gps` (chofer_id, ruta_id, posición PostGIS, event_id idempotente), `recintos` (tipo `recinto|cdl`, circunscripción 20–28, municipio, provincia; ~830 recintos reales de Cochabamba en `08-recintos-cochabamba.sql`), `maletas` (codigo_qr firmado HMAC, recinto_id, ruta_id, chofer_id, cdl_id, estados `registrada → en_custodia → en_camino → en_recinto → en_retorno → en_cdl`), `maleta_eventos` (bitácora inmutable), `rutas` y `ruta_paradas`, `cdl_operadores`, `cdl_escaneos`, `dispositivos` (registro del móvil por IMEI hasheado con nombre, cargo, carnet, circunscripción, municipio, provincia, recinto).
- `smre-backend/web`: panel Next.js + Leaflet (`MapView.tsx` en vivo, `HistorialMap.tsx`, `RutasMap.tsx`, `PlanRutaPanel.tsx`, páginas `maletas`, `cdl`, `rutas`, `historial`, `prediccion`, `conexion`, `grafana`), con `AppShell.tsx` como navegación y design system propio con tema claro/oscuro.
- `smre-chofer-kotlin`: app Android (Compose, osmdroid, ML Kit para QR, WorkManager, cola offline SQLite, `TrackingService` con GPS cada 0.3 s). `smre-cdl-kotlin`: app del operador del CDL. `smre-chofer` (Flutter) y `SMRE_App_Flutter` son legado: no los toques.
- Convenciones: todo el código, nombres de tablas/columnas, comentarios y textos de UI en español; migraciones SQL nuevas e idempotentes (`IF NOT EXISTS`, `ON CONFLICT`) numeradas a partir de `10-*.sql`; no rompas endpoints ni estados existentes; seguridad: todos los endpoints nuevos requieren JWT y rol (`admin` para escribir, `monitor` para leer), validación con `class-validator`, nunca secretos en el repo.

## 1. Cambio de modelo de negocio (lo más importante)

El usuario de la app móvil YA NO es el chofer: es el **NOTARIO ELECTORAL**. Los choferes no tienen app. El flujo real es:

1. **Contratación y registro de notarios** (~1 400 notarios en todo el departamento). Cada notario registra sus datos personales (nombre completo, CI, teléfono, correo opcional) y **la ubicación de su domicilio** (dirección + lat/lon elegida en mapa + provincia/municipio). Ahí mismo se instala y vincula la app móvil, **un mes antes de las elecciones**.
2. **Asignación a recintos**: cada notario queda asignado a un recinto electoral; un recinto tiene de 3 a 4 notarios según su tamaño (número de mesas).
3. **Asignación de mesas/maletas**: cada notario tiene entre **3 y 6 mesas**; **cada mesa = una maleta electoral** (con su QR). Las maletas pertenecen a un recinto.
4. **Verificación de recintos**: el notario visita su recinto y lo verifica con un checklist. Si cumple, queda `habilitado`. Si NO cumple, el recinto se **depura** (`depurado`): ya no se votará ahí; sus mesas/maletas deben reasignarse a otro recinto habilitado cercano o quedar marcadas como pendientes de reubicación, con registro de motivo y auditoría.
5. **UGLE carga el parque vehicular** (en las elecciones judiciales fueron 346 vehículos para todo Cochabamba: autos, vagonetas, minibuses, micros, buses, camionetas). Se registran uno por uno: placa, modelo, chofer, teléfono, etc.
6. **Generación automática de rutas** con esos vehículos, sus capacidades, las maletas y los notarios.
7. **Día anterior a la elección**: el notario va al CDL, **escanea las maletas que le asignaron**, activa el GPS, sube al vehículo asignado y viaja. Las maletas quedan en el recinto/zona segura hasta el día de la elección.
8. **Retorno**: el notario vuelve al CDL con sus maletas, las entrega (escaneo de entrega en el CDL) y ahí termina el flujo.

Renombra conceptualmente "chofer" → "notario" donde corresponda a la persona con la app (UI, textos, nuevos endpoints). Para no romper datos históricos, mantén las columnas `chofer_id` existentes como alias del id del notario (documenta la equivalencia) y crea las nuevas relaciones con `notario_id`.

---

## FASE 1 — Modelo de datos y registro de notarios

Migración `10-notarios.sql`:
- `notarios`: id UUID, ci (único), nombres, apellidos, teléfono, correo, dirección de domicilio, `domicilio` geography(Point,4326) + lat/lon, provincia, municipio, circunscripción, `recinto_id` (asignado), `dispositivo_id` (vínculo con `dispositivos`), estado (`registrado | app_vinculada | asignado | activo | finalizado | baja`), timestamps. Índice GIST sobre `domicilio`.
- `mesas`: id, recinto_id, número de mesa, `maleta_id` (1:1 con `maletas`), `notario_id`. Restricción única (recinto_id, número).
- Agregar a `recintos`: `num_mesas`, `estado_verificacion` (`pendiente | habilitado | depurado`), `motivo_depuracion`, `verificado_por`, `verificado_en`, `recinto_reemplazo_id`.
- `recinto_verificaciones`: checklist (JSONB: luz, agua, baños, accesibilidad, seguridad, aulas suficientes, etc.), fotos (usar `storage` existente), geolocalización de quien verifica, resultado y observaciones.
- Agregar a `maletas`: `notario_id`, `mesa_id`, y dimensiones/volumen de la maleta (`largo_cm`, `ancho_cm`, `alto_cm`, `peso_kg`) con valores por defecto configurables (tamaño estándar de maleta electoral del TED en una tabla `config_logistica`).

API (`notarios` module): CRUD, búsqueda paginada y filtrada (provincia, municipio, recinto, estado), importación masiva CSV/XLSX con reporte de errores por fila, vinculación del dispositivo (reutiliza el registro de `dispositivos` existente: al registrar el móvil se crea/vincula el notario).

Panel web: página **"Notarios"** con tabla paginada (1 400+ filas, virtualizada), formulario de alta con `UbicacionPicker` para el domicilio, importación masiva y mapa de domicilios con clustering.

App móvil (`smre-chofer-kotlin`, renombrar marca a "SMRE Notario"): onboarding que pide datos personales + ubicación del domicilio (GPS actual o elegir en mapa) además del registro del dispositivo existente.

## FASE 2 — Verificación y depuración de recintos

- App móvil: pantalla "Verificar recinto" para el notario asignado: checklist, fotos, ubicación GPS (validar que esté a < 300 m del recinto), resultado cumple / no cumple.
- API: `POST /recintos/:id/verificacion`, `POST /recintos/:id/depurar` (solo admin, con motivo), `POST /recintos/:id/reasignar` (mover mesas/maletas a un recinto habilitado; sugerir los 3 recintos habilitados más cercanos con PostGIS `ST_Distance`).
- Panel: página **"Recintos"** con estado de verificación (mapa coloreado: pendiente/habilitado/depurado), detalle con evidencias y acción de depurar/reasignar. Toda acción queda en bitácora.
- Regla: un recinto depurado no puede recibir maletas ni aparecer en el ruteo.

## FASE 3 — Asignación de maletas (mesas) a notarios por cercanía al domicilio

Página **"Asignación de maletas"** + servicio `asignacion`:
- Entrada: notarios registrados con domicilio, recintos habilitados con sus mesas/maletas.
- Objetivo: asignar a cada notario de **3 a 6 maletas, todas del MISMO recinto**, y a cada recinto de 3 a 4 notarios según su número de mesas, **minimizando la distancia entre el domicilio del notario y el recinto** (ej.: un notario que vive en el Chapare recibe maletas de un recinto del Chapare, porque se queda allá la noche anterior).
- Algoritmo: modelarlo como problema de asignación con capacidades (min-cost flow / transporte). Primero agrupar por provincia/municipio para reducir el problema, luego resolver con min-cost flow o, si no hay solver, un heurístico greedy por distancia + mejora local (swaps). Usar distancia PostGIS (y opcionalmente tiempo de viaje OSRM). Garantizar: ninguna maleta sin notario, ningún notario con < 3 o > 6 maletas, equidad de carga dentro de cada recinto (diferencia máx. 1 maleta entre notarios del mismo recinto).
- Salidas: vista previa con métricas (distancia promedio/máxima domicilio→recinto, notarios fuera de su provincia, maletas sin asignar), mapa de líneas domicilio→recinto, posibilidad de **ajuste manual** (arrastrar/cambiar), y "Confirmar asignación" que persiste en `maletas.notario_id`, `mesas.notario_id`, `notarios.recinto_id`. Versionar las asignaciones (`asignacion_lotes`) para poder revertir.
- Exportar a PDF/XLSX la lista por notario (sus maletas y QR).

## FASE 4 — Módulo UGLE: registro del parque vehicular con dataset de modelos

- Crear un **dataset de modelos de vehículos** (`vehiculo_modelos`): marca, modelo, tipo (`auto | vagoneta | camioneta | minibus | micro | bus`), año desde/hasta, largo, ancho y alto exterior (mm), **dimensiones útiles de carga** (largo, ancho, alto del maletero/bodega en cm) y/o volumen de carga (litros), número de asientos de pasajeros (sin contar al chofer), carga máxima (kg). Prepoblarlo con los modelos más comunes en el transporte de Bolivia (Toyota Hiace, Toyota Coaster, Nissan Civilian, Mitsubishi Rosa, Toyota Noah, Toyota Ipsum, Toyota Corolla, Toyota Probox, Suzuki APV, Nissan Caravan, Hyundai H-1/Starex, Toyota Hilux, Mitsubishi L200, Toyota Land Cruiser, King Long, Yutong, etc.) con al menos 40 modelos en `11-vehiculo-modelos.sql`. Indica en un comentario que las medidas son de fichas técnicas del fabricante y deben verificarse; permite editarlas y agregar modelos desde el panel.
- `vehiculos`: placa (única, validar formato boliviano), modelo_id, color, año, propietario, chofer (nombre, CI, teléfono, licencia), capacidad de pasajeros y de carga (heredadas del modelo pero editables), estado (`disponible | asignado | en_ruta | finalizado | fuera_de_servicio`), CDL de salida.
- Panel: página **"UGLE · Vehículos"** con formulario de registro uno por uno: al escribir el modelo, **autocompletado (combobox con búsqueda difusa)** que **rellena automáticamente** las dimensiones, asientos y capacidad de carga. También importación masiva CSV. Contadores por tipo (ej. 346 vehículos: N autos, N minibuses, N micros…).
- API: CRUD de modelos y vehículos, `GET /ugle/modelos?q=` para el autocompletado.

## FASE 5 — Generación automática de rutas (CVRP con restricción de grupo)

Servicio `ruteo` + página **"Generación de rutas"**.

Reglas duras (no negociables):
1. **Un notario viaja SIEMPRE con TODAS sus maletas en el mismo vehículo** (el notario + sus 3–6 maletas son una unidad indivisible: "paquete"). Nunca dividir maletas de un notario entre vehículos.
2. Capacidad del vehículo: la suma del volumen (y peso) de las maletas de los paquetes asignados ≤ capacidad útil de carga; la cantidad de notarios ≤ asientos disponibles.
3. **Prioridad: primero se garantiza que entren las maletas y luego los notarios**: la capacidad de carga es la restricción principal; si sobran asientos pero no hay espacio de carga, no se agrega otro paquete.
4. Solo recintos habilitados; todas las rutas salen del CDL correspondiente y regresan al CDL.

Algoritmo sugerido:
- Calcular el volumen de cada paquete (maletas × volumen de maleta, con factor de holgura configurable, ej. 0.85 de aprovechamiento del espacio; opcional: verificación 3D de acomodo por capas con las dimensiones de la maleta y la bodega).
- Agrupar paquetes por zona geográfica (clustering por recinto/municipio con PostGIS o k-means sobre coordenadas) y luego resolver un CVRP con capacidad bidimensional (carga + asientos) asignando el vehículo más pequeño suficiente a cada grupo (minimizar vehículos usados y distancia total). Implementación: heurística de ahorros de Clarke-Wright o inserción + búsqueda local (2-opt, relocate/swap de paquetes completos), o integrar **VROOM** / **Google OR-Tools** como servicio Docker opcional si lo consideras más robusto (justifica la elección). El orden de paradas usa matriz de distancias/tiempos OSRM (`OSRM_URL`) con fallback a distancia geodésica.
- Salidas por ruta: vehículo, chofer, notarios a bordo, maletas (por notario), orden de paradas por recinto, distancia y tiempo estimado, % de carga y % de asientos usados, geometría de la ruta.
- Panel: parámetros (holgura, CDL, hora de salida), botón "Generar", vista previa en mapa (cada ruta un color), tabla con advertencias (paquetes que no entran en ningún vehículo, vehículos subutilizados, notarios sin ruta), edición manual (mover un paquete completo a otro vehículo con validación de capacidad en vivo) y "Confirmar". Al confirmar se crean `rutas` + `ruta_paradas` (reutilizar tablas existentes) y se vinculan `ruta_id` en maletas, notarios y vehículos. Exportar hoja de ruta PDF por vehículo.
- Tests unitarios del algoritmo: ningún notario dividido, ninguna capacidad excedida, todas las maletas asignadas o reportadas, rendimiento con 1 400 notarios / ~6 000 maletas / 346 vehículos en < 30 s.

## FASE 6 — Día de despliegue: escaneo, GPS y seguimiento en vivo de 1 400 notarios

- App móvil del notario: la pantalla principal muestra SU vehículo, chofer, ruta y la lista de SUS maletas. Debe **escanear cada maleta asignada** en el CDL (rechazar con mensaje claro una maleta que no es suya); solo cuando todas están escaneadas se habilita "Iniciar recorrido" que enciende el GPS. Estados: escaneo en CDL (`en_custodia`) → en camino → llegada a recinto (`en_recinto`, escaneo + foto/acta) → retorno (`en_retorno`) → entrega en CDL (`en_cdl`, escaneo en la app CDL) → fin.
- Escalabilidad del GPS: con 1 400 dispositivos, 0.3 s por punto es inviable (~4 700 puntos/s). Implementa **muestreo adaptativo** (p. ej. cada 3–5 s en movimiento, cada 30–60 s detenido, o por distancia ≥ 15 m), envío por lotes (`/gps/batch` existente) y cola offline. En el servidor: inserción por lotes, índices adecuados, y considera particionar `puntos_gps` por día. Difundir por WebSocket solo la última posición por notario (throttle ~1–2 s, rooms por circunscripción).
- Panel "En vivo": soportar **1 400 marcadores** sin degradación: renderizado en canvas (Leaflet `preferCanvas` o capa WebGL), **clustering**, filtros (provincia, recinto, vehículo, estado), búsqueda por notario/placa, color por estado y alerta si un notario se separa de su vehículo/ruta. Como varios notarios viajan en el mismo vehículo, ofrece la vista "por vehículo" (un marcador por vehículo con sus notarios) además de "por notario".
- Adaptar el motor de alertas existente a notario/vehículo.

## FASE 7 — Línea de tiempo tipo "Timeline" (recreación del recorrido)

Implementa en la **app móvil** (y también en el panel web, en `historial`) una vista de línea de tiempo inspirada en la experiencia de "cronología de ubicaciones" (diseño propio, sin copiar marca ni estilos de Google):
- Selector de día (calendario) y resumen: distancia total, tiempo en movimiento, tiempo detenido, número de paradas.
- Lista vertical cronológica de **segmentos**: "paradas" (detectadas por clustering espacio-temporal: radio ≈ 50–100 m y permanencia ≥ 3–5 min; nombre del recinto/CDL si coincide con PostGIS, si no, dirección) y "trayectos" (modo, distancia, duración), con hora de inicio/fin, y eventos de maleta intercalados (escaneo, llegada, entrega).
- Mapa sincronizado: al tocar un segmento se resalta en el mapa; la ruta se dibuja suavizada.
- **Reproducción animada (timelapse)**: botón play/pausa, velocidades 1×/5×/10×/50×, barra deslizante de tiempo, marcador que se mueve interpolando entre puntos y la línea se va dibujando progresivamente.
- Backend: endpoint `GET /timeline/:notarioId?fecha=` que devuelve segmentos ya calculados (detección de paradas en SQL/PostGIS o en el servicio), simplificación de la geometría (`ST_SimplifyPreserveTopology` / Douglas-Peucker) y eventos de maletas.
- En móvil la línea de tiempo funciona también offline con los puntos guardados localmente.

## FASE 8 — Cierre, calidad y documentación

- Pruebas: unitarias (asignación, ruteo, detección de paradas), e2e de los endpoints nuevos, y un **script de datos de simulación** (1 400 notarios con domicilios distribuidos en las 16 provincias de Cochabamba, ~830 recintos, ~6 000 maletas, 346 vehículos de modelos variados) y un simulador de GPS para probar carga y el mapa en vivo.
- Actualizar `AppShell.tsx` con la nueva navegación agrupada en el orden del flujo: Notarios → Recintos → Asignación de maletas → UGLE · Vehículos → Generación de rutas → En vivo → Historial/Timeline → CDL.
- Actualizar `README.md`, `smre-backend/README.md` (endpoints, tablas, diagrama del flujo) y Grafana (paneles: avance de verificación de recintos, % maletas asignadas, ocupación de vehículos, notarios en ruta).
- Mantener tema claro/oscuro, responsive y accesibilidad del design system existente.

## Forma de trabajo obligatoria

1. Antes de la Fase 1, revisa el código y entrégame un **plan breve** por fase (archivos a crear/modificar, tablas, endpoints, riesgos) y espera mi confirmación.
2. Si algo del negocio es ambiguo (p. ej. tamaño exacto de la maleta, si un recinto depurado se reubica o se elimina, cuántos CDL hay), pregúntame en vez de suponer; si debes suponer, deja la suposición explícita y configurable.
3. No borres datos ni rompas compatibilidad; toda migración debe poder aplicarse sobre una base existente.
4. Al terminar cada fase: compila API, web y app Android, ejecuta las pruebas, muéstrame resultados reales (no inventados), haz commit y espera mi visto bueno para continuar.
