"""Extrae los fragmentos de texto del PDF con su posición (página, x, y)."""
import json
import sys

from pypdf import PdfReader

pdf, salida = sys.argv[1], sys.argv[2]
lector = PdfReader(pdf)
filas = []
for n, pagina in enumerate(lector.pages, start=1):
    def visitor(texto, cm, tm, font, size):
        t = texto.strip()
        if not t:
            return
        # Posición en el espacio de la página: matriz de texto por la de transformación.
        x = tm[4] * cm[0] + tm[5] * cm[2] + cm[4]
        y = tm[4] * cm[1] + tm[5] * cm[3] + cm[5]
        filas.append({"p": n, "x": round(x, 1), "y": round(y, 1), "t": t})

    pagina.extract_text(visitor_text=visitor)

with open(salida, "w", encoding="utf-8") as f:
    json.dump(filas, f, ensure_ascii=False)
print(len(lector.pages), "páginas,", len(filas), "fragmentos")
