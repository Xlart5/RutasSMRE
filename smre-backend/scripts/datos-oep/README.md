# Mesas por recinto — Cochabamba 2026

Fuente: OEP, «Ubicación de recintos electorales y mesas de sufragio / Cochabamba»,
Elecciones Subnacionales 2026 (publicado en marzo de 2026):
https://web.oep.org.bo/wp-content/uploads/2026/03/Mesas-de-sufragio-2026-Cochabamba.pdf

`mesas-por-recinto-cochabamba-2026.csv` tiene la cantidad de mesas (= maletas
electorales, una por mesa) de cada recinto de la base, cruzado por
circunscripción y nombre. Cuando un recinto aparece con un rango («1 - 27»),
se cuentan las mesas del rango; las demás se trasladaron a un recinto
alternativo (tabla «Traslado de mesas» del PDF).

Cómo se generó:

```
python extraer_pdf.py Mesas-de-sufragio-2026-Cochabamba.pdf frag.json
python cruzar.py frag.json recintos.txt mesas.csv   # recintos.txt: id|codigo|nombre|provincia|municipio|circ|direccion
```

Resultado de la carga (04/12/2026): 824 de 838 recintos, 6 062 mesas.
Sin cantidad: 6 recintos cuyas mesas el OEP trasladó por completo a otro
local (Atiy, 6 de Agosto, Sunchu Pampa, Simón Bolívar Huaricaya, Reino Unido,
Eduardo Abaroa), 7 que no figuran en la lista 2026 y el recinto de prueba.
