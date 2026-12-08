# Guion de la defensa — SMRE (versión corta)

**Duración total:** unos 11 minutos: 6 de exposición y 5 de demostración en vivo.
**Presentación:** «SMRE — Defensa del proyecto integrador», 7 diapositivas.

Cómo leer este guion:
- El texto normal es **lo que dices**. Apréndete la idea de cada párrafo, no las palabras exactas.
- Las líneas en *cursiva entre corchetes* son **lo que haces**.

| Bloque | Diapositivas | Tiempo |
|---|---|---|
| Introducción | 1 | 30 s |
| Planteamiento del problema | 2–3 | 2 min 30 s |
| Objetivos | 4 | 1 min 30 s |
| Conclusiones | 5 | 1 min |
| Demostración del sistema | 6 | 5 min |
| Cierre | 7 | 15 s |

---

## Antes de entrar

- Abre **smre.site** en el navegador e inicia sesión **antes** de la defensa, para no escribir la contraseña frente al proyector.
- Deja el **modo demostración** listo en otra pestaña, y pulsa «Reiniciar demo» justo antes de empezar, para que el despacho del CDL se vea desde el principio.
- Ten el teléfono con la app del notario abierta y cargado.

---

## 1. Portada · 30 s

*[Espera la indicación del tribunal. Mira al tribunal, no a la pantalla.]*

Buenos días, señores miembros del tribunal. Mi nombre es Brayan Terceros Coca, estudiante de Ingeniería de Sistemas de la Universidad Franz Tamayo.

Presento el **Sistema de Monitoreo y Rutas Electorales**, el SMRE: un sistema para planificar y seguir, incluso sin conexión, el traslado de las maletas electorales del Tribunal Electoral Departamental de Cochabamba.

---

## 2. El problema · 1 min 15 s

Este proyecto nace de una experiencia real.

En las **elecciones subnacionales de 2026**, el TED Cochabamba usó un sistema de seguimiento que **no funcionaba sin conexión**.

*[Una tarjeta por frase.]*
- Cuando el vehículo entraba en una zona sin datos móviles, **se perdía la posición**.
- **No se guardaba nada en el teléfono**: aunque la señal volviera, ese tramo se perdía para siempre.
- Y **no había alertas** de paradas largas, señal débil o batería baja.

Por eso el Tribunal requirió un sistema que funcione sin conexión. Y se sumó una segunda necesidad: **planificar** la asignación de maletas y las rutas, que se hacía en hojas de cálculo.

---

## 3. Diagnóstico: Ishikawa · 1 min 15 s

Con entrevistas y observación en el Centro de Cómputo Logístico, el CDL, organicé las causas en un diagrama de Ishikawa.

*[Señala el efecto, a la derecha.]*
El efecto: **el traslado de las maletas no tenía una trazabilidad confiable**.

Las causas, en cuatro dimensiones:
- **Tecnología:** cobertura móvil irregular y ninguna aplicación propia.
- **Personal:** los notarios cambian en cada elección; la herramienta debe ser fácil.
- **Método:** asignación y rutas hechas a mano.
- **Entorno:** cerca de **1 400 notarios** y **837 recintos** en todo el departamento.

---

## 4. Objetivos · 1 min 30 s

El objetivo general es:

*[Lee despacio, mirando al tribunal.]*
**«Desarrollar un sistema de monitoreo en tiempo real, capaz de operar sin conexión, para planificar y controlar el traslado del material electoral del TED Cochabamba.»**

Y seis objetivos específicos:

*[Recorre las tarjetas.]*
**Diagnosticar** el proceso, que es lo que acabo de mostrar; desarrollar las **aplicaciones móviles** del notario y del CDL, que registran el recorrido aun sin señal; el **servidor** que recibe los datos y controla la cadena de custodia; la **planificación** automática de maletas, vehículos y rutas; el **panel web** con el despliegue en vivo y alertas; y **validar** todo con pruebas.

---

## 5. Conclusiones · 1 min

**Los objetivos se cumplieron.** Destaco cuatro conclusiones:

1. **El funcionamiento sin conexión resolvió la pérdida de datos**: los recorridos se guardan en el teléfono y se suben sin duplicados.
2. **El notario es el usuario correcto**, porque es quien responde por sus maletas.
3. **La planificación pasó de días a segundos.**
4. El Tribunal gana **independencia tecnológica**: servidores propios y software libre, sin costos recurrentes.

Y el sistema se validó con **47 pruebas unitarias, 14 de extremo a extremo y 9 casos funcionales**, todas aprobadas.

Ahora prefiero mostrárselo funcionando.

---

## 6. Demostración en vivo · 5 min

*[Cambia a la pestaña de smre.site con el modo demostración. Habla mientras navegas; no te quedes en silencio.]*

**1. Despacho en el CDL · 1 min**
*[Abre la sección del CDL.]*
«Aquí empieza la jornada. Los operadores del CDL escanean el código QR de cada maleta al registrarla y al entregarla al notario. Cada QR está **firmado**: uno copiado o inventado se rechaza. Si alguien escanea dos veces la misma maleta, el sistema lo marca como duplicado.»

**2. Mapa en vivo · 1 min 30 s**
*[Abre el mapa.]*
«Cada punto es un **notario** en ruta; las casitas son los **recintos**. Las posiciones llegan sin recargar la página. Una entrega solo es válida si el notario está a **menos de 300 metros** de su recinto.»
*[Haz clic en un notario para mostrar sus maletas y su estado.]*

**3. Rutas y alertas · 1 min**
*[Abre la planificación o las rutas.]*
«Con los datos reales del departamento, el sistema asigna **5 774 mesas a 1 400 notarios en 3,3 segundos** y genera **170 rutas en 0,2 segundos**. Ningún notario queda separado de sus maletas.»
*[Abre las alertas.]*
«El panel avisa solo: exceso de velocidad, GPS simulado, parada prolongada, salirse de la ruta. Los umbrales los ajusta el Tribunal sin tocar el código.»

**4. Cronología y cortes de conexión · 1 min**
*[Abre la cronología de un notario con corte.]*
«Esta es la diferencia con el sistema de las subnacionales. Aquí el notario **perdió la conexión**: el sistema marca a qué hora la perdió, cuánto tiempo estuvo sin señal y cuándo volvió. Los puntos de ese tramo **no se perdieron**: se guardaron en el teléfono y se enviaron al recuperar la señal.»

**5. El teléfono · 30 s (opcional)**
*[Activa el modo avión en la app.]*
«Sin señal, los puntos quedan en cola en el teléfono.»
*[Desactiva el modo avión.]*
«Vuelve la señal y se envían todos, sin duplicados.»

*Si algo falla en vivo:* no lo arregles frente al tribunal. Di «Por tiempo, paso al cierre» y vuelve a la presentación.

---

## 7. Cierre · 15 s

*[Vuelve a la presentación. Mira al tribunal.]*

En resumen: el SMRE convierte un monitoreo que se quedaba ciego sin señal en uno que **no pierde ningún punto**, y una planificación de días en **una de segundos**.

Muchas gracias por su atención. Quedo atento a sus preguntas.

---

## Para las preguntas

Lo que ya no está en las diapositivas puede salir en las preguntas. Ten estas respuestas cortas a mano:

- **Metodología:** investigación aplicada y tecnológica; desarrollo iterativo e incremental con Scrum, en siete sprints.
- **Arquitectura:** contenedores Docker en servidores del TED; PostgreSQL con PostGIS, Redis, Keycloak para el inicio de sesión, Socket.IO para el tiempo real y un túnel de Cloudflare para publicar en smre.site.
- **Sin conexión:** cada punto se guarda primero en SQLite en el teléfono; se envía por lotes al volver la señal; el servidor descarta los duplicados. Un punto cada 4 s en movimiento y cada 30 s detenido.
- **Seguridad:** dos auditorías con pruebas de intrusión. El registro de teléfonos era abierto; hoy exige un código de activación de un solo uso, entregado en mano, y un teléfono desvinculado se corta de inmediato.
- **Costos:** el TED no necesita presupuesto adicional. El único gasto fue el dominio smre.site: 4 USD el primer año y 25 USD por renovación anual, cubierto por el estudiante.
- **Recomendaciones:** piloto en campo, doble factor para administradores, política de datos personales, un segundo servidor o un UPS y una prueba de carga.
- **Keycloak:** «Es un servidor de inicio de sesión de código abierto, creado por Red Hat y hoy parte de la Cloud Native Computing Foundation. Lo elegí para no programar un login propio, porque es gratuito, se instala en el servidor del Tribunal sin enviar datos a terceros y usa un estándar, OpenID Connect. Los teléfonos de los notarios no lo usan: se vinculan con un código de activación, porque deben funcionar sin señal.»

Las demás preguntas probables están en `Guia_Defensa_Preguntas_Respuestas_SMRE.md`.

---

## Consejos para el día

- **Ensaya con cronómetro**, sobre todo la demostración: es la parte que más se alarga.
- **Usa siempre las mismas palabras:** «notario», «maleta», «CDL», «sin conexión».
- **No leas la pantalla.** Mira al tribunal.
- **Si no sabes una respuesta**, no inventes: «Es un buen punto; no lo medí en este proyecto y lo dejo como recomendación».
