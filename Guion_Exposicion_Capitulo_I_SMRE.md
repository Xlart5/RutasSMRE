# Guion de Exposición — Capítulo I

## Presentación

Buenos días. Mi nombre es Brayan Terceros Coca y presentaré el Capítulo I de mi proyecto de grado: el Sistema de Monitoreo y Rutas Electorales, SMRE.

El proyecto propone una aplicación móvil y un panel web para apoyar el seguimiento del traslado de maletas electorales entre el Centro de Cómputo Logístico y los recintos electorales del departamento de Cochabamba.

## Diapositiva 2 — Recorrido

En este capítulo explicaré cinco elementos: el contexto del proceso, el problema identificado, los objetivos, la justificación y los alcances y límites de la propuesta.

## Diapositiva 3 — Objeto de estudio

El objeto de estudio es el proceso logístico de distribución y retorno de maletas electorales.

El CDL prepara y despacha el material. Luego, los vehículos asignados lo trasladan a uno o varios recintos electorales. En cada recinto se entrega la maleta, se utiliza durante la jornada y posteriormente se recoge para retornarla al CDL.

La cantidad de recintos puede variar según el municipio, por lo que la solución debe permitir rutas flexibles.

## Diapositiva 4 — Situación actual

El proceso tiene etapas definidas, pero el seguimiento presenta vacíos. Cuando se pierde la cobertura móvil, el monitorizador deja de visualizar el vehículo y no siempre existe un respaldo completo del trayecto.

También se identificó que el control de las maletas depende de verificaciones manuales y no siempre queda asociado a una hora, una ubicación y un responsable.

## Diapositiva 5 — Problema

El problema central es la pérdida de señal y el monitoreo deficiente del traslado de las maletas electorales.

Esto impide saber con certeza si un vehículo continúa en ruta, si se detuvo o si se desvió. Además, dificulta verificar qué maletas lleva cada chofer y cuándo fueron entregadas o recogidas.

## Diapositiva 6 — Formulación

La pregunta de investigación busca determinar cómo diseñar un sistema móvil y web que mantenga el registro de ubicación en línea y fuera de línea, asegure la trazabilidad de las maletas y utilice inteligencia aplicada para apoyar la supervisión.

La palabra clave es continuidad: el sistema no debe dejar de registrar solamente porque el dispositivo perdió internet.

## Diapositiva 7 — Ishikawa

El problema tiene cuatro grupos de causas.

En tecnología están la cobertura irregular, la precisión del GPS y la ausencia de una aplicación dedicada. En método están la falta de protocolos digitales, la verificación manual y la ausencia de controles intermedios.

En personal aparecen la rotación y la falta de capacitación. En el entorno influyen las zonas sin cobertura, los caminos rurales y el clima.

## Diapositiva 8 — Objetivo general

El objetivo general es implementar el SMRE como una solución móvil y web para monitorear el traslado de las maletas en tiempo real y también en escenarios sin conexión.

La propuesta incorpora inteligencia artificial aplicada a la detección de anomalías de trayecto.

## Diapositiva 9 — Objetivos específicos

Los objetivos específicos siguen cinco acciones: analizar el proceso, diseñar la arquitectura offline-first, desarrollar la aplicación móvil y el panel web, estructurar el componente de inteligencia artificial y probar el sistema mediante pruebas de caja negra.

No se plantea utilizar inteligencia artificial de forma genérica, sino enfocarla en problemas concretos como paradas prolongadas, desvíos y optimización de rutas.

## Diapositiva 10 — Justificación social y ambiental

Desde el punto de vista social, un seguimiento confiable favorece la transparencia y la confianza en la logística electoral.

Desde el punto de vista ambiental, las rutas optimizadas pueden disminuir kilómetros innecesarios, consumo de combustible y emisiones.

## Diapositiva 11 — Justificación tecnológica y económica

La propuesta es tecnológicamente viable porque combina Flutter, geolocalización, almacenamiento local, Firebase y servicios de mapas.

En lo económico, se busca reducir reprocesos, movilizaciones adicionales y riesgos de pérdida de material. Las estimaciones económicas del proyecto deben validarse posteriormente con datos reales de la institución.

## Diapositiva 12 — Alcances

El sistema contempla una aplicación móvil para choferes, un panel web para monitorizadores y administradores, generación de rutas, detección de anomalías, trazabilidad de maletas e historial por chofer.

El ámbito inicial corresponde a los municipios y provincias del departamento de Cochabamba.

## Diapositiva 13 — Límites y cierre

El SMRE no reemplaza la cadena de custodia física ni la normativa oficial. La precisión depende del dispositivo GPS y la calidad de la cartografía depende de Google Maps, especialmente en zonas rurales.

En conclusión, el Capítulo I demuestra que existe un problema operativo concreto y que puede abordarse con una solución tecnológica offline-first, orientada a la trazabilidad y a la capacidad de reacción.

## Preguntas posibles

### ¿El sistema reemplaza la cadena de custodia?

No. Es una herramienta de apoyo al monitoreo logístico. Los procedimientos físicos oficiales continúan vigentes.

### ¿Qué ocurre cuando no hay internet?

La aplicación guarda localmente los puntos GPS y los eventos de escaneo. Cuando vuelve la conectividad, sincroniza la información con Firebase.

### ¿Por qué usar inteligencia artificial?

Se aplica de forma acotada para detectar comportamientos anómalos y apoyar la optimización de rutas, no para reemplazar las decisiones institucionales.

### ¿Cuál es el principal aporte?

Mantener la trazabilidad del recorrido y de las maletas aun en zonas con conectividad irregular.
