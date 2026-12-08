# Guion de la defensa — SMRE

**Duración total:** unos 20 minutos de exposición, más 2 o 3 minutos de demostración opcional.
**Presentación:** «SMRE — Defensa del proyecto integrador», 17 diapositivas.

Cómo leer este guion:
- El texto normal es **lo que dices**. No hace falta memorizarlo palabra por palabra: apréndete la idea de cada párrafo.
- Las líneas en *cursiva entre corchetes* son **lo que haces**: señalar, pausar o cambiar de diapositiva.
- Cada diapositiva tiene un tiempo aproximado. Si vas atrasado, en cada una se indica qué puedes acortar.

| Bloque | Diapositivas | Tiempo |
|---|---|---|
| Apertura y problema | 1–3 | 4 min |
| Objetivos y método | 4–5 | 3 min |
| La solución | 6–11 | 8 min |
| Seguridad, pruebas y costos | 12–14 | 3 min 30 s |
| Cierre | 15–17 | 2 min |

---

## 1. Portada · 30 s

*[Espera a que el tribunal indique que puedes comenzar. Mira al tribunal, no a la pantalla.]*

Buenos días, señores miembros del tribunal. Mi nombre es Brayan Terceros Coca, estudiante de Ingeniería de Sistemas de la Universidad Franz Tamayo.

Hoy presento mi proyecto integrador: el **Sistema de Monitoreo y Rutas Electorales**, al que llamaré SMRE. Es un sistema para planificar y seguir, incluso sin conexión, el traslado de las maletas electorales del Tribunal Electoral Departamental de Cochabamba.

*[Pasa a la diapositiva 2.]*

---

## 2. El problema · 1 min 30 s

Este proyecto nace de una experiencia real.

En las **elecciones subnacionales de 2026**, el TED Cochabamba intentó monitorear el traslado del material electoral con un sistema de seguimiento parecido. Pero ese sistema tenía una falla de fondo: **no funcionaba sin conexión**.

*[Señala la primera tarjeta.]*
Primero, **se perdía la posición**. Cuando el vehículo entraba en una zona sin datos móviles, el GPS dejaba de transmitir y el centro de monitoreo ya no sabía dónde estaba.

*[Segunda tarjeta.]*
Segundo, **no se guardaba nada en el teléfono**. Aunque la señal volviera, el recorrido de ese tramo se había perdido para siempre.

*[Tercera tarjeta.]*
Y tercero, **no había alertas**. Nadie avisaba de una parada larga, de una señal débil o de un teléfono a punto de apagarse.

*[Pausa breve.]*
Por esa deficiencia, **el Tribunal requirió un sistema que funcione sin conexión**. Y en las reuniones de trabajo se sumó una segunda necesidad: planificar la asignación de maletas y las rutas, que hasta entonces se hacían en hojas de cálculo.

*[Pasa a la 3.]*

---

## 3. Diagnóstico: Ishikawa · 2 min

Para entender el problema a fondo hice un diagnóstico con entrevistas y observación en el Centro de Cómputo Logístico, el CDL. Las causas las organicé en un diagrama de Ishikawa.

*[Señala el efecto, a la derecha del diagrama.]*
El efecto es que **el traslado de las maletas no tenía una trazabilidad confiable** entre el CDL y los recintos.

Las causas se agrupan en cuatro dimensiones:

- **Tecnología:** la cobertura móvil es irregular en zonas rurales y no existía una aplicación propia para quien lleva las maletas.
- **Personal:** los notarios cambian en cada elección, así que la herramienta tiene que ser fácil de aprender.
- **Método:** la asignación de maletas y las rutas se hacían a mano, en hojas de cálculo.
- **Entorno:** hablamos de cerca de **1 400 notarios** y **837 recintos** repartidos en todo el departamento.

*Si vas atrasado:* nombra solo las cuatro dimensiones sin explicar cada una.

*[Pasa a la 4.]*

---

## 4. Objetivos · 1 min 30 s

A partir de ese diagnóstico, el objetivo general del proyecto es:

*[Lee despacio, mirando al tribunal.]*
**«Desarrollar un sistema de monitoreo en tiempo real, capaz de operar sin conexión, para planificar y controlar el traslado del material electoral del TED Cochabamba.»**

Para cumplirlo me planteé seis objetivos específicos:

*[Recorre las tarjetas de izquierda a derecha.]*
Primero, **diagnosticar** el proceso logístico, que es lo que acabo de mostrar. Segundo, desarrollar las **aplicaciones móviles** del notario y del CDL, que registran el recorrido aun sin señal. Tercero, el **servidor** que recibe los datos y controla la cadena de custodia. Cuarto, la **planificación** automática de maletas, vehículos y rutas. Quinto, el **panel web** que muestra el despliegue en vivo con alertas. Y sexto, **validar** todo con pruebas.

*[Pasa a la 5.]*

---

## 5. Metodología · 1 min 30 s

La investigación es **aplicada y tecnológica**, con alcance descriptivo y propositivo.

El diagnóstico fue no experimental y transversal; luego el desarrollo siguió un modelo **iterativo e incremental con Scrum**, en **siete sprints**.

*[Señala la línea de sprints de izquierda a derecha.]*
Empecé por la base: la infraestructura en contenedores y el GPS. Después el panel y la seguridad; luego las maletas con su código QR; la aplicación nativa con funcionamiento sin conexión; la planificación de asignación y rutas; el seguimiento del despliegue; y por último la publicación en **smre.site** con una auditoría de seguridad.

*Si vas atrasado:* di solo «siete sprints, de la infraestructura a la publicación» y señala la línea.

*[Pasa a la 6.]*

---

## 6. La solución · 1 min 30 s

La solución tiene **tres aplicaciones conectadas a un mismo servidor**.

*[Primera tarjeta.]*
La **app del notario**. Es quien viaja con las maletas. La app registra su ubicación aunque no haya señal, le permite escanear cada maleta con un código QR y lo guía paso a paso durante la jornada.

*[Segunda tarjeta.]*
La **app del CDL**, para los operadores del Centro de Cómputo Logístico. Con ella registran, entregan y reciben las maletas.

*[Tercera tarjeta.]*
Y el **panel web**, para el personal del Tribunal. Desde ahí se planifica a quién se asigna cada maleta, en qué vehículo y por qué ruta, y se sigue todo el despliegue en vivo.

Un detalle importante del diseño: el usuario del sistema es **el notario, no el chofer**. En un vehículo viajan varios notarios y cada uno responde por sus propias maletas; por eso el seguimiento se hace por persona.

*[Pasa a la 7.]*

---

## 7. Arquitectura · 1 min 30 s

Por dentro, todo el sistema corre en **contenedores Docker** sobre servidores del propio Tribunal, sin depender de una nube pagada.

*[Señala cada bloque mientras hablas.]*
- Los **datos** se guardan en PostgreSQL con la extensión PostGIS, que permite trabajar con ubicaciones y distancias, y en Redis, que controla el límite de peticiones.
- La **identidad** la maneja Keycloak, un servidor de inicio de sesión de código abierto. Así no programé un login propio, que es donde más fallas de seguridad aparecen.
- El **tiempo real** lo da Socket.IO: las posiciones y las alertas llegan al panel sin recargar la página.
- Y para **publicarlo** en smre.site uso un túnel de Cloudflare, que no obliga a abrir puertos en el servidor.

*[Pasa a la 8.]*

---

## 8. Funcionamiento sin conexión · 2 min

*[Esta es la diapositiva más importante. Habla un poco más lento.]*

Esta es la diferencia de fondo con el sistema que falló en las subnacionales. La aplicación es **offline-first**: primero guarda, después envía.

*[Recorre los cuatro pasos.]*
1. **Muestreo adaptativo.** El teléfono toma un punto cada 4 segundos cuando el vehículo se mueve, y cada 30 segundos cuando está detenido. Así se ahorra batería.
2. **Primero en el teléfono.** Cada punto se guarda en una base de datos local, SQLite, **antes** de intentar enviarlo.
3. **Envío por lotes.** Cuando vuelve la señal, el teléfono sube toda la cola acumulada.
4. **Sin duplicados.** Si un punto llega dos veces, por ejemplo por un reenvío, el servidor lo guarda una sola vez.

*[Señala las dos capturas de la app.]*
Aquí se ve la app real: a la izquierda, con señal, enviando; a la derecha, sin señal, con los puntos guardados en cola. Ningún punto se pierde: solo espera.

*[Pasa a la 9.]*

---

## 9. Cadena de custodia · 1 min 30 s

Además del vehículo, el sistema sigue **cada maleta**.

*[Recorre la línea de estados.]*
Cada maleta pasa por seis estados: registrada, en custodia, en camino, en recinto, en retorno y de vuelta en el CDL. Cada cambio de estado exige escanear su código QR.

Ese control tiene tres garantías:
- El **QR está firmado** digitalmente. Un código copiado o inventado se rechaza.
- La entrega solo es válida si el notario está a **menos de 300 metros de su recinto**, lo que llamamos una geocerca.
- Cada escaneo guarda la **hora real** en que ocurrió, aunque se envíe horas después por falta de señal.

Así, para cada maleta, el Tribunal sabe **dónde estuvo, quién la tuvo y a qué hora**.

*[Pasa a la 10.]*

---

## 10. Planificación automática · 1 min 30 s

La segunda necesidad del Tribunal era la planificación.

*[Señala la primera cifra.]*
Con el caso real de todo el departamento, el sistema asigna **5 774 mesas a 1 400 notarios en 3,3 segundos**, respetando que cada notario lleve entre 3 y 6 maletas y dándole las de recintos más cercanos. Para eso uso un algoritmo de **flujo de costo mínimo**.

*[Segunda cifra.]*
Después genera **170 rutas de vehículos en 0,2 segundos**, con una heurística de inserción y una mejora llamada 2-opt.

*[Tercera cifra.]*
Y una regla que no se rompe: **ningún notario queda separado de sus maletas**; la ruta siempre los lleva juntos.

Es decir, un trabajo que antes tomaba días en hojas de cálculo ahora toma segundos.

*[Pasa a la 11.]*

---

## 11. Monitoreo en vivo y alertas · 1 min

Durante la jornada, el panel **avisa solo**.

El sistema revisa cada posición que llega y genera ocho tipos de alerta, con tres niveles.

*[Señala la columna de nivel alto.]*
Las de nivel alto son el exceso de velocidad y el **GPS simulado**, es decir, alguien que intenta falsear su ubicación.

*[Señala el resto.]*
Las de nivel medio incluyen al notario separado de su vehículo, salirse de la ruta, quedarse sin señal, una parada prolongada y la batería baja.

Los umbrales, como los 80 km/h o los 5 minutos sin señal, están guardados en la base de datos: **el Tribunal los puede ajustar sin tocar el código**.

*Si vas atrasado:* menciona solo los niveles y el GPS simulado.

*[Pasa a la 12.]*

---

## 12. Seguridad · 1 min 30 s

Tratándose de material electoral, la seguridad fue una prioridad.

*[Columna izquierda.]*
El acceso al panel usa Keycloak con un estándar, OpenID Connect, y cada token se verifica con su firma. La consola de administración de Keycloak está cerrada a internet.

*[Columna derecha.]*
Pero aprendí que **la seguridad no termina en el login**. Hice dos auditorías con pruebas de intrusión sobre el sistema ya publicado, y encontré un riesgo real: el registro de teléfonos era abierto, y alguien podía hacerse pasar por un notario.

Lo corregí así:
- Hoy un teléfono solo se registra con un **código de activación de un solo uso**, que el Tribunal entrega en mano.
- Si un teléfono se desvincula, **se corta de inmediato**.
- Y se agregó la **alerta de GPS simulado**.

*[Pasa a la 13.]*

---

## 13. Pruebas · 1 min

El sistema se validó con tres tipos de prueba, y **todas pasaron**.

*[Recorre las cifras.]*
- **47 pruebas unitarias** de los algoritmos: asignación, rutas, cronología y cortes de conexión, hora y seguridad.
- **14 pruebas de extremo a extremo**, que recorren la jornada completa, desde el registro del notario hasta el retorno de la maleta.
- **9 casos de prueba funcional**, todos conformes.
- Y **20 combinaciones de pantalla**, de teléfono a escritorio, sin errores de diseño.

Las pruebas no solo verifican que todo funcione: también verifican que **el sistema rechace lo que debe rechazar**, como una cédula fuera del padrón, un registro sin código o un QR sin firma.

*[Pasa a la 14.]*

---

## 14. Costos · 1 min

En cuanto a costos, **el Tribunal no necesita presupuesto adicional**.

*[Recorre la tabla.]*
El desarrollo es mi trabajo de grado; los servidores son equipos que el TED ya tiene; todo el software es de código abierto; los teléfonos son los de los notarios; y la conectividad es la red móvil disponible en campo.

Tampoco se usan SMS ni servicios pagados: los códigos de activación se entregan en mano.

*[Señala la nota bajo la tabla.]*
El único gasto fue el dominio **smre.site**, para publicar el prototipo: **4 dólares el primer año** y **25 dólares al año** desde la renovación. Lo cubrí yo. En producción, el Tribunal puede usar un subdominio de su propio dominio institucional y no tendría ese costo.

*[Pasa a la 15.]*

---

## 15. Conclusiones · 1 min

Para cerrar: **los objetivos se cumplieron**. Destaco cuatro conclusiones.

*[Una por tarjeta.]*
1. **El funcionamiento sin conexión resolvió la pérdida de datos**, que fue la falla de las subnacionales. Los recorridos se guardan en el teléfono y se suben sin duplicados.
2. **El notario es el usuario correcto**, porque es quien responde por las maletas.
3. **La planificación pasó de días a segundos.**
4. Y el Tribunal gana **independencia tecnológica**: infraestructura propia y software libre, sin costos recurrentes.

*[Pasa a la 16.]*

---

## 16. Recomendaciones · 45 s

Antes de usarlo en una elección real, recomiendo:

- Un **piloto en campo** en rutas interprovinciales, para calibrar los umbrales.
- Activar la **autenticación de dos factores** para administradores y monitores.
- Una **política de datos personales** con el área legal del Tribunal.
- Un **segundo servidor o al menos un UPS**, porque hoy todo depende de un solo equipo.
- Y una **prueba de carga** con muchos teléfonos reales, junto con una encuesta de usabilidad.

*Si vas atrasado:* menciona solo el piloto, el doble factor y el segundo servidor.

*[Pasa a la 17.]*

---

## 17. Cierre · 15 s

*[Mira al tribunal. No leas.]*

En resumen: el SMRE convierte un monitoreo que se quedaba ciego sin señal en uno que **no pierde ningún punto**, y una planificación de días en **una de segundos**.

Muchas gracias por su atención. Quedo atento a sus preguntas.

*[Si el tribunal lo permite:]* Si desean, puedo mostrarles el sistema funcionando en smre.site.

---

## Demostración opcional · 2 a 3 min

Hazla solo si el tribunal la pide o la acepta. Prepárala antes de entrar:
- Abre smre.site en el navegador e inicia sesión **antes** de la defensa, para no escribir contraseñas frente al proyector.
- Activa el **modo demostración** y déjalo listo en otra pestaña.
- Ten el teléfono con la app abierta y cargado.

Recorrido sugerido:
1. **Mapa en vivo** con el simulacro: «Cada punto es un notario en ruta».
2. **Una alerta** apareciendo: «El panel avisa sin recargar la página».
3. **Una ruta** generada: «Notarios y maletas siempre juntos».
4. **El teléfono:** activa el modo avión, muestra que los puntos quedan «en cola», desactívalo y muestra que se envían.

Si algo falla en vivo, no te detengas a arreglarlo: «Por tiempo, les muestro las capturas de la presentación», y vuelve a la diapositiva 8.

---

## Consejos para el día

- **Ensaya con cronómetro** al menos dos veces. Si pasas de 22 minutos, usa los recortes marcados con «Si vas atrasado».
- **Las diapositivas clave** son la 2 (problema), la 8 (sin conexión) y la 10 (planificación). Si el tiempo se acaba, no las recortes.
- **Usa la misma palabra siempre:** «notario», «maleta», «CDL», «sin conexión». Cambiar de término confunde al tribunal.
- **No leas la pantalla.** Mira al tribunal y usa la diapositiva solo para señalar.
- **Si no sabes una respuesta**, no inventes: «Es un buen punto; no lo medí en este proyecto y lo dejo como recomendación».
- **Las preguntas probables y sus respuestas** están en `Guia_Defensa_Preguntas_Respuestas_SMRE.md`. Repasa sobre todo:
  - de dónde salió el problema;
  - cómo funciona sin señal y cómo se evitan los duplicados;
  - la seguridad del registro de teléfonos.
- **Si preguntan por Keycloak:** «Es un servidor de inicio de sesión de código abierto, creado por Red Hat y hoy parte de la Cloud Native Computing Foundation. Lo elegí para no programar un login propio, porque es gratuito, se instala en el servidor del Tribunal sin enviar datos a terceros y usa un estándar, OpenID Connect. Los teléfonos de los notarios no lo usan: se vinculan con un código de activación, porque deben funcionar sin señal.»
