# Guía de defensa del SMRE: preguntas y respuestas

Preparada el 8 de diciembre de 2026 a partir del documento corregido
(«Proyecto integrador Final2 - corregido (8 diciembre 2026)») y del código del
sistema.

**Cómo usarla:**
- Cada pregunta tiene una **respuesta corta**, para decirla en 30 a 60 segundos, y luego los datos para profundizar si el tribunal insiste.
- Donde dice **[completar]** falta un dato que solo tú conoces. No inventes cifras: si no lo sabes, dilo y explica cómo lo medirías.

**Cifras que conviene saber de memoria:**

| Dato | Valor |
|---|---|
| Notarios / mesas / recintos | ~1 400 / 5 774 / 837 |
| Asignación a escala real | 3,3 s |
| Generación de rutas | 170 rutas en 0,2 s |
| Muestreo GPS | cada 4 s en movimiento, cada 30 s detenido |
| Sincronización | por lotes cada 10 s, con WorkManager de respaldo |
| Geocerca | 300 m |
| Mesas por notario | 3 a 6, de un solo recinto |
| Pruebas | 47 unitarias y 14 de extremo a extremo |
| Token del celular | HS256, 7 días, solo mientras esté vinculado a un notario activo |
| Código de activación | 8 caracteres, un solo uso, bloqueo tras 10 intentos |
| App del notario | versión 2.10.0 |

---

## 1. Problema, objetivos y metodología

### P1. ¿Con qué datos demuestra que el problema existía?
**Respuesta:** el problema surgió de una experiencia real del TED Cochabamba en las elecciones subnacionales de 2026.
- **Qué pasó:** el tribunal intentó monitorear el traslado del material electoral con un sistema parecido, pero ese sistema falló.
- **Por qué falló:** no guardaba la información sin conexión. Cuando el celular se quedaba sin señal en tramos rurales, los datos de ese tramo se perdían, y el centro de monitoreo quedaba a ciegas justo donde más riesgo había.
- **Qué hizo el TED:** por esa deficiencia pidió una solución que funcionara sin señal. El SMRE nace de ese **requerimiento del tribunal**.
- **Qué se agregó en las reuniones:** el TED pidió además planificar la asignación de maletas y las rutas, que se hacían en hojas de cálculo.

**Frase para cerrar:** «El problema no es supuesto: el TED ya lo vivió en las subnacionales de 2026, con un sistema que perdía la información al quedarse sin señal. Por eso la arquitectura offline-first es el corazón del proyecto».

**Si insisten en pruebas:**
- La evidencia es la experiencia del propio tribunal y su requerimiento formal. **[completar: si tienes una nota, carta o acta del TED con el pedido, menciónala; es tu mejor respaldo]**
- Las entrevistas con el personal del CDL y los monitorizadores describieron la misma falla. **[completar: cuántas personas y en qué fechas]**
- Reconoce que no hay una cifra oficial de cuántos datos se perdieron en las subnacionales. Desde ahora el SMRE registra cada punto con su hora de captura y de recepción, así que en la próxima elección esa pérdida se podrá medir.
- **Si preguntan qué sistema era:** no inventes un nombre. Di que fue una herramienta de seguimiento que el tribunal probó en las subnacionales de 2026 y que lo importante es su falla: dependía de la conexión y no guardaba los datos sin señal. Si te enteras del nombre o del tipo (app comercial, ubicación compartida por WhatsApp, etc.), menciónalo.

### P2. El primer objetivo es diagnosticar. ¿Dónde está el diagnóstico?
**Respuesta:** el diagnóstico partió de lo ocurrido en las subnacionales y del requerimiento del TED. Se completó con entrevistas y observación en el CDL, y está en dos lugares:
- **Capítulo I:** el planteamiento del problema y el diagrama de Ishikawa.
- **Capítulo III:** la tabla metodológica. Ahí el objetivo de diagnóstico tiene su técnica: observación de campo y entrevista estructurada, con guía de entrevista y matriz de causas.

**Puntos críticos que encontró:**
1. **La causa principal, la del sistema anterior:** sin almacenamiento local, el sistema perdía la información al cortarse la señal.
2. **Cobertura móvil irregular** en las rutas rurales de Cochabamba.
3. **Falta de una app propia del notario,** que es quien custodia las maletas.
4. **Planificación manual** de las maletas y las rutas.
5. **Cadena de custodia sin registro verificable.**

**Cómo se conecta con la solución:** cada punto crítico tiene un módulo que lo ataca.
- La causa principal, con la cola SQLite y la sincronización por lotes sin duplicados.
- La planificación manual, con el flujo de costo mínimo y el ruteo.
- La custodia sin registro, con el QR firmado y la geocerca.

**Si insisten:** muestra la guía de entrevista y el requerimiento del TED en los anexos, si los tienes. **[completar]**

### P3. ¿Cómo responde la pregunta de investigación y con qué indicador?
**Respuesta:** la pregunta era cómo organizar y supervisar el traslado de forma confiable y auditable. Se responde con el sistema implementado y se mide con indicadores concretos:
- **Confiable:** ningún punto se pierde ni se duplica al cortarse la señal (prueba de caja negra 4.16, con restricción UNIQUE en event_id).
- **Auditable:** cada maleta tiene una bitácora inmutable con quién la escaneó, dónde y cuándo, firmada con QR HMAC.
- **Organizar:** la asignación y las rutas pasan de un trabajo manual a segundos (3,3 s y 0,2 s).

### P4. ¿El Ishikawa corresponde al sistema actual?
**Respuesta:** sí. Lo actualicé cuando el proyecto se rediseñó alrededor del notario.
- El efecto es «traslado de maletas electorales sin trazabilidad confiable entre el CDL y los recintos».
- Hay cuatro dimensiones:
  - **Tecnología:** cobertura irregular, sin app propia, GPS variable.
  - **Personal:** notarios distintos cada elección, distinto manejo digital, monitoreo sin datos en vivo.
  - **Método:** planificación en hojas de cálculo, entrega a mano, custodia sin registro.
  - **Entorno:** topografía, varios notarios por vehículo, 1 400 notarios y 837 recintos.
- Cada causa tiene un módulo que la ataca. Por ejemplo, el flujo de costo mínimo resuelve la planificación manual y el QR firmado la custodia sin registro.

### P5. ¿Qué tipo de investigación es?
**Respuesta:** es aplicada y tecnológica: resuelve un problema concreto de una institución construyendo un sistema.
- **Diseño:** no experimental y transversal en el diagnóstico (se observa el proceso sin alterarlo), seguido de un desarrollo tecnológico por iteraciones.
- **Tipo vs. diseño:** el tipo dice qué busca la investigación (aplicar conocimiento para resolver algo); el diseño dice cómo se recogen los datos.

### P6. ¿Cómo aplicó SCRUM?
**Respuesta:** en 7 sprints (tabla 4.6), cada uno con un incremento que funcionaba:
1. Infraestructura y GPS.
2. Panel y seguridad.
3. Maletas y CDL.
4. App nativa.
5. Planificación.
6. Despliegue y cronología.
7. Publicación y cierre.

El product backlog tiene 16 historias priorizadas (PB01 a PB16), con puntos de esfuerzo.

**Roles:**
- **Product Owner:** representante del TED (Jefatura del CDL).
- **Scrum Master:** docente guía.
- **Equipo de desarrollo:** yo.

**Si insisten en la honestidad del método:** reconoce que, siendo un equipo de una persona, SCRUM se adaptó. Las revisiones de sprint fueron las reuniones con el TED, donde se descubrió que el usuario no era el chofer sino el notario.

### P7. ¿Cómo gestionó el cambio de alcance de chofer a notario?
**Respuesta:** fue el cambio más importante. En las reuniones con el TED supe que quien custodia las maletas es el notario y que en un vehículo viajan varios notarios.
- Se reordenó el backlog: entraron registro de notarios, asignación, UGLE y ruteo, que son el sprint 5.
- El código conserva el nombre técnico `chofer_id` por compatibilidad, y el documento lo aclara.

---

## 2. Arquitectura y decisiones técnicas

### P8. ¿Por qué Kotlin nativo y NestJS?
**Respuesta:**
- **Kotlin nativo:**
  - La app necesita un servicio en primer plano que siga capturando GPS con la pantalla apagada.
  - Necesita acceso fino a la batería y una base SQLite local.
  - En multiplataforma (Flutter o React Native) esas piezas igual se escriben con código nativo, y el TED solo usa Android.
- **NestJS:**
  - Usa TypeScript, como el panel en Next.js: un solo lenguaje en el servidor y en la web.
  - Es modular: un módulo por dominio.
  - Trae WebSockets integrados (Socket.IO) para el mapa en vivo.

### P9. Si dice «soberano», ¿por qué depende de Cloudflare?
**Respuesta:** los datos son soberanos: la base de datos, el código y las credenciales viven en un servidor propio. Cloudflare solo es el camino de entrada, porque el servidor no tiene IP pública.

**Debilidad que conviene reconocer:** el TLS termina en Cloudflare, así que ese tramo pasa por un tercero.

**Plan B ya preparado:** el `docker-compose.prod.yml` tiene el perfil «publico» con Caddy y certificados de Let's Encrypt, que no depende de Cloudflare. Bastan una IP pública del TED o una VPN institucional. Está en los límites del documento.

### P10. ¿En qué servidor corre y qué pasa si se apaga el día de la elección?
**Respuesta:** hoy corre en un equipo propio con Docker. Si se apaga:
- Los teléfonos **no pierden datos**: guardan todo en SQLite y lo envían cuando el servidor vuelve (offline-first).
- El panel queda sin datos en vivo durante el corte.
- Hay respaldos con `scripts/backup.ps1` (pg_dump más actas) y una restauración verificable con `restore-verify.ps1`.

**Debilidad reconocida (está en las recomendaciones):** el día de la elección hace falta un servidor del TED con UPS o un segundo servidor.

### P11. ¿Para qué sirve Redis?
**Respuesta:** guarda los contadores del límite de solicitudes en los endpoints sensibles: registro de teléfonos, GPS, alertas y acceso del CDL. Esto frena ataques de fuerza bruta e inundaciones de datos.
- Como vive fuera de la API, los contadores los comparten todas las réplicas y sobreviven a un reinicio.
- Si Redis cae, la API sigue protegida con un contador en memoria.

**Si lo quitara:** el sistema funciona, pero el límite valdría solo para cada réplica y se reiniciaría con cada despliegue.

### P12. ¿Por qué 4 s y 30 s y no 300 ms?
**Respuesta:** con 1 400 notarios, cada 300 ms serían más de 4 600 puntos por segundo, y la batería no aguantaría la jornada.
- Cada 4 s en movimiento, a 60 km/h, hay un punto cada 67 m: suficiente para dibujar el recorrido por calles.
- Detenido, cada 30 s basta para saber que sigue ahí.
- El pico de carga baja a unos 350 puntos por segundo.

### P13. ¿Cómo evita puntos duplicados?
**Respuesta:**
1. Cada punto nace en el teléfono con un UUID propio (`event_id`).
2. Si la red se corta justo después de enviar, el teléfono reenvía el lote.
3. PostgreSQL tiene una restricción UNIQUE sobre `event_id` e inserta con `ON CONFLICT DO NOTHING`.

Así el reenvío no duplica nada y la respuesta le dice al teléfono qué puntos ya están guardados.

### P14. ¿Y si la hora del celular está mal?
**Respuesta:** el teléfono manda su hora en cada envío. El servidor calcula el desfase con su propio reloj y corrige la hora de los datos.
- Si el desfase es grande, crea la alerta «reloj del celular desfasado».
- Rechaza horas futuras o demasiado antiguas: 7 días para el GPS y **24 horas para los escaneos de maletas**.
- Siempre guarda también la hora real en que llegó el dato al servidor.

---

## 3. Algoritmos

### P15. Explique el flujo de costo mínimo
**Respuesta (dibujar):** la red es **fuente → notario → recinto → sumidero**.
- **Fuente a notario:** capacidad 1, porque cada notario va a un solo recinto.
- **Notario a recinto:** el costo es la distancia en metros desde el domicilio.
- **Recinto a sumidero:** dos arcos.
  - El primero tiene la capacidad mínima de notarios que necesita el recinto y un costo muy negativo. Obliga a cubrir primero todas las mesas.
  - El segundo reparte a los notarios sobrantes con costo 0.
- **Resolución:** caminos sucesivos más cortos con potenciales.
- **Para que sea rápido:** cada notario solo se conecta con sus recintos más cercanos.
- **Al final:** las mesas de cada recinto se reparten parejas, de 3 a 6 por notario y con diferencia máxima de 1.

**¿Por qué no el voraz (el más cercano primero)?** Porque los primeros eligen bien y los últimos quedan lejísimos, o quedan recintos sin cubrir. El flujo minimiza la distancia **total** y garantiza que se cubran todas las mesas.

### P16. ¿El ruteo da la solución óptima?
**Respuesta:** no garantiza el óptimo. El ruteo de vehículos con capacidad es NP-difícil, y para 170 rutas el óptimo exacto no es práctico. Uso una heurística de construcción y mejora:
1. **Semilla:** el recinto pendiente más lejano del CDL.
2. **Vehículo:** el más chico que alcanza para la demanda cercana.
3. **Llenado:** se agregan recintos por menor desvío (inserción más barata), respetando asientos y carga.
4. **Ajuste:** se cambia al vehículo más chico posible y se ordenan las paradas con 2-opt.

La regla dura es que un notario nunca viaja separado de sus maletas: se cargan como un solo paquete.

**Mejora futura:** comparar contra OR-Tools o contra una cota inferior para medir qué tan cerca del óptimo queda.

### P17. ¿Contra qué compara los 3,3 s y los 0,2 s?
**Respuesta:**
- Contra el proceso actual: el TED planificaba en hojas de cálculo, un trabajo de días.
- El tiempo es la ventaja secundaria. La principal es que el resultado es verificable y repetible.
- Se midió con el caso departamental completo en el servidor del proyecto. **[completar: procesador y memoria del equipo]**

### P18. ¿Y si se cae OSRM o una calle está bloqueada?
**Respuesta:** si OSRM no responde, el sistema usa la línea recta entre paradas, multiplicada por un factor vial de 1,35 para estimar la distancia por carretera. El ruteo no se detiene.

Para una calle bloqueada:
- El panel muestra la ruta planificada, pero el monitoreo es sobre la **posición real**.
- Si el vehículo se desvía, aparece la alerta «fuera de ruta» y el monitor decide.
- Las rutas se pueden regenerar en segundos.

---

## 4. Seguridad

### P19. ¿Cómo impide que alguien se haga pasar por notario?
**Respuesta (mostrar en vivo):** se cumplen tres condiciones para registrar un teléfono:
1. El CI debe estar en el padrón que carga el TED.
2. El notario necesita un **código de activación** de 8 caracteres y un solo uso, que el TED le entrega en persona.
3. El código se guarda solo como HMAC-SHA256 ligado al CI y se bloquea tras 10 intentos.

Además, un CI ya vinculado no puede usarse desde otro teléfono. Si el TED desvincula un celular, la API deja de aceptarlo y la app muestra «Dispositivo bloqueado» al abrirse.

**Demo:** escribe un código equivocado («Le quedan 9 intentos») y luego el correcto.

### P20. ¿Cómo impide falsificar el QR de una maleta?
**Respuesta:** el QR lleva el código de la maleta más una firma HMAC-SHA256 con un secreto que solo conoce el servidor.
- Sin el secreto no se puede generar una firma válida, y la comparación es en tiempo constante.
- Un código escrito a mano solo sirve para **buscar** una maleta, nunca para registrarla.
- Si el secreto no está configurado, la API no arranca en producción.

### P21. ¿Puede el notario falsear su ubicación con una app de GPS falso?
**Respuesta:** la app detecta la marca de ubicación simulada que pone Android (`isMock`) y la envía. El servidor crea la alerta «GPS simulado» de severidad alta, para que el monitor verifique a ese notario.

**Límite honesto (está en el documento):** un teléfono modificado con root puede ocultar esa marca. Por eso la geocerca no reemplaza la verificación presencial.

**Mejora futura:** contrastar la ubicación declarada en cada escaneo con el recorrido GPS del mismo teléfono.

### P22. ¿Hizo pruebas de seguridad?
**Respuesta:** sí, dos auditorías internas. La segunda, de diciembre de 2026, fue con pruebas de intrusión sobre el sistema publicado. Encontré y corregí:
- **Crítico:** un XSS almacenado en el mapa de rutas.
- **Altos:**
  - suplantación de notarios en el registro público (de ahí los códigos de activación);
  - maletas con código sin firma;
  - celulares sin notario que operaban;
  - una denegación de servicio en una dependencia (engine.io).
- **Medios y bajos:**
  - fórmulas en los CSV exportados;
  - validación de fotos;
  - antigüedad de los escaneos;
  - consola de Keycloak expuesta, que ahora está bloqueada desde internet;
  - tráfico HTTP sin cifrar en la app;
  - puertos de desarrollo abiertos.

Cada corrección tiene su prueba automática.

**Pendientes reconocidos:**
- migrar Keycloak a la versión 26;
- un usuario de base de datos por servicio;
- doble factor para admin y monitor;
- cifrar el token en el teléfono.

### P23. ¿Cómo protege los datos personales?
**Respuesta:**
- **Datos que guarda:** CI, nombre, teléfono, domicilio y ubicación de los notarios, solo para la logística electoral.
- **Medidas:**
  - el IMEI no se guarda en claro, sino como hash con un secreto (pepper);
  - todo pasa por HTTPS;
  - el panel exige login con roles (monitor y admin);
  - la base de datos no está expuesta a internet.
- **Base legal:** la Constitución reconoce el derecho a la privacidad y la acción de protección de privacidad (art. 130). **[verificar si ya existe una ley específica de datos personales vigente]**

**Límite reconocido:** falta una política de conservación, es decir, cuánto tiempo se guardan los datos y cómo se borran después de la elección. Está en límites y recomendaciones, y la debe definir el área legal del TED.

### P24. ¿Qué pasa si roban el celular de un notario?
**Respuesta:** el administrador pulsa **Desvincular** en el panel.
1. Desde ese momento la API rechaza ese teléfono y no le renueva el token.
2. Al abrirse, la app muestra «Dispositivo bloqueado».
3. El notario recibe un código nuevo y registra otro celular.
4. Los datos ya enviados quedan en el servidor.

---

## 5. Pruebas y calidad

### P25. ¿Cómo garantiza que soporta 1 400 notarios?
**Respuesta:**
- Con teléfonos reales se probó el ciclo completo, pero con pocos equipos.
- La escala real se evaluó con simuladores: `simular-gps.mjs` y `simular-flota.mjs` envían posiciones de cientos de notarios al mismo tiempo, y `simular-asignacion.mjs` cubre el caso departamental.
- A favor: con el muestreo adaptativo, el pico es de unos 350 puntos por segundo, y los envíos van por lotes con índices adecuados.
- **[completar: corre `node api/test/simular-flota.mjs` y anota latencia y CPU para tener la cifra]**
- **Recomendación del documento:** una prueba de carga con teléfonos reales antes de la elección.

### P26. ¿Cómo midió la calidad con ISO/IEC 25010?
**Respuesta:** con el modelo de 2011, el más difundido. La revisión de 2023 renombra usabilidad como capacidad de interacción y portabilidad como flexibilidad, y agrega la seguridad operacional (safety). Cada característica evaluada tiene equivalente directo. La evidencia por característica:
- **Adecuación funcional:** casos de caja negra, todos conformes.
- **Fiabilidad:** cero pérdidas y cero duplicados con cortes de red.
- **Eficiencia:** asignación en 3,3 s y rutas en 0,2 s, con índices B-Tree, BRIN y GIST.
- **Seguridad:** auditorías y pruebas de rechazo.
- **Mantenibilidad:** módulos por dominio y algoritmos como código puro probado.
- **Portabilidad:** Docker Compose y SRID 4326, replicable en otros TED.

**Si piden umbrales numéricos:** reconoce que los criterios de aceptación fueron cualitativos (conforme / no conforme). Propón métricas: porcentaje de puntos recibidos, latencia del mapa y puntaje SUS.

### P27. ¿Qué cobertura tienen sus pruebas?
**Respuesta:**
- 47 pruebas unitarias cubren los algoritmos (asignación, capacidad, ruteo, cronología y cortes de conexión), la validación de hora y las correcciones de seguridad.
- 14 pruebas de extremo a extremo recorren el flujo electoral completo en una base desechable.
- No medí el porcentaje de cobertura de líneas. Las pruebas se concentran en lo crítico: algoritmos, seguridad y flujo de maletas.

### P28. ¿Cómo validó que no se pierden datos sin señal?
**Respuesta:** con la prueba de caja negra de la tabla 4.16.
1. Se inició el rastreo y la app quedó 5 minutos sin conexión con el servidor.
2. Los puntos quedaron en SQLite.
3. Al reconectar, se enviaron por lotes.
4. Resultado: 100 % de los puntos sincronizados en orden, 0 pendientes y 0 duplicados ante los reintentos.

También se probó con teléfonos físicos contra smre.site.

### P29. ¿Qué opinan los usuarios?
**Respuesta:** la app se mostró al personal del TED en las reuniones de revisión. **[completar con lo que te dijeron]** Todavía no se aplicó una encuesta formal de usabilidad. Está en las recomendaciones: aplicar la escala SUS a notarios y operadores en el piloto.

---

## 6. Viabilidad, costos e implantación

### P30. ¿Cómo calculó los costos?
**Respuesta:** el costo directo es 0 Bs:
- el desarrollo es trabajo de grado;
- el software es libre (Kotlin, NestJS, PostgreSQL, Redis, Keycloak, Next.js);
- el servidor es del TED o propio;
- los teléfonos son de los notarios, con requisitos fijados en la convocatoria.

**Si insisten en costos ocultos:**
- datos móviles de los notarios (pocos megabytes por jornada, porque se envía texto);
- capacitación;
- energía del servidor;
- el dominio smre.site: 4 dólares el primer año y 25 dólares al año desde la renovación. Lo pagó el estudiante para publicar el prototipo. En producción, el TED puede usar un subdominio de su propio dominio institucional y evitar este gasto.

### P31. ¿Quién mantiene el sistema después?
**Respuesta:**
- El sistema es reproducible con un solo comando (`docker compose`) y la guía `DESPLIEGUE.md`.
- Tiene respaldos programables y la configuración en variables de entorno.
- Los umbrales de alertas se ajustan desde la base de datos, sin tocar código.
- Para el TED: un técnico con conocimientos de Docker y PostgreSQL puede operarlo. Se recomienda capacitarlo y dejar el manual técnico.

### P32. ¿Cómo capacita y distribuye la app a 1 400 notarios?
**Respuesta:**
- **Distribución:** se entrega como APK, sin Play Store para no depender de una cuenta. Se instala por USB con `instalar-apks.ps1` o con un enlace de descarga.
- **Capacitación:** la app está pensada para alguien con poca experiencia digital.
  - El inicio muestra las tareas en orden: verificar el recinto, subir maletas, iniciar el viaje y entregar.
  - Usa botones grandes y funciona sin señal.
- El TED entrega el código de activación en la misma capacitación.

### P33. ¿El TED aprobó el sistema?
**Respuesta:** **[completar: carta de conformidad o acta de reunión, si la tienes]** Si no la tienes, di que el sistema se validó en reuniones con la Jefatura del CDL, que actuó como Product Owner, y que el siguiente paso es el piloto.

### P34. ¿Qué valor legal tiene el registro?
**Respuesta:** ninguno por sí solo, y así lo dice el documento: es una herramienta de monitoreo y apoyo. No reemplaza las actas físicas ni los protocolos del OEP (Ley N.º 026 del Régimen Electoral). Su valor es la evidencia complementaria: una bitácora con hora, lugar y responsable de cada movimiento.

---

## 7. Coherencia del documento

### P35. ¿El documento describe la versión actual?
**Respuesta:** sí. Lo actualicé el 8 de diciembre:
- app 2.10.0;
- códigos de activación;
- segunda auditoría;
- GPS simulado;
- puerta de Keycloak;
- Redis para el límite de solicitudes;
- 47 pruebas;
- Ishikawa nuevo;
- límites y recomendaciones ampliados.

### P36. ¿Las conclusiones responden a los objetivos?
**Respuesta (en orden):**

| Objetivo | Conclusión que lo responde |
|---|---|
| Diagnóstico | Cobertura rural y falta de almacenamiento local |
| App del notario | Offline-first y GPS adaptativo |
| API | Idempotencia y cadena de custodia |
| Planificación | Flujo de costo mínimo y ruteo en segundos |
| Panel | Alertas y monitoreo en vivo |
| Validación | Pruebas de caja negra, unitarias, extremo a extremo y de intrusión |

### P37. ¿Qué haría distinto?
**Respuesta:**
1. Hablar antes con el TED: el cambio de chofer a notario habría llegado en el primer sprint y no a mitad del proyecto.
2. Incluir la seguridad del registro desde el diseño: los códigos de activación aparecieron tras las pruebas de intrusión.
3. Medir desde el inicio una línea base (horas sin visibilidad en la elección anterior) para poder comparar el antes y el después con números.

---

## Consejos para el día de la defensa

- **Demo de respaldo:** si falla internet, usa el modo demo del panel, que funciona sin servidor, y el simulacro de rutas.
- **Ten abiertos:** el panel (Notarios, En vivo, Rutas), la app en tu teléfono y esta guía.
- **Ante una debilidad:** reconócela, di qué riesgo implica y qué mejora propones. Suele puntuar más que negarla.
- **Si no sabes algo:** di «no lo medí; lo mediría así…». Nunca inventes cifras.
