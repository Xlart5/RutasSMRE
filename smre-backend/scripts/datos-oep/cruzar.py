"""Arma la tabla del PDF del OEP (recinto -> mesas) y la cruza con la base."""
import csv
import difflib
import json
import re
import sys
import unicodedata
from collections import defaultdict

frag = json.load(open(sys.argv[1], encoding="utf-8"))
db_path, salida = sys.argv[2], sys.argv[3]


def norm(t: str) -> str:
    t = unicodedata.normalize("NFD", t)
    t = "".join(c for c in t if unicodedata.category(c) != "Mn").lower()
    t = re.sub(r"\bu\.?\s*e\.?\b", "unidad educativa", t)
    t = re.sub(r"\besc\.?\b", "escuela", t)
    t = re.sub(r"[^a-z0-9 ]", " ", t)
    return re.sub(r"\s+", " ", t).strip()


por_pagina = defaultdict(list)
for f in frag:
    por_pagina[f["p"]].append(f)

registros = []
previo = None  # columnas de la página anterior (para páginas de continuación)
for p, fs in sorted(por_pagina.items()):
    cab = {f["t"].upper(): f for f in fs}
    if "MESAS" in cab:
        x_mes, y_cab = cab["MESAS"]["x"], max(f["y"] for f in fs if f["t"].upper() == "MESAS")
    elif previo and any(re.fullmatch(r"\d{1,2}", f["t"]) and f["x"] < 70 for f in fs):
        x_mes, y_cab = previo[0], 890
    else:
        continue
    # Marcas de sección: encabezados de la tabla principal y de traslados.
    marcas = sorted([(f["y"], "tabla") for f in fs if f["t"].upper() == "MESAS"] +
                    [(f["y"], "traslado") for f in fs if "TRASLADO DE MESAS" in f["t"].upper()], reverse=True)
    def en_tabla(y):
        arriba = [m for m in marcas if m[0] > y + 8]
        return (arriba[-1][1] == "tabla") if arriba else ("MESAS" not in cab)
    zona = [f for f in fs if f["y"] < y_cab - 8 and en_tabla(f["y"]) and not f["t"].startswith("UBICACI")]
    es_circ = lambda f: f["x"] < 70 and re.fullmatch(r"\d{1,2}", f["t"])
    es_mesa = lambda f: f["x"] >= x_mes - 25
    lineas = defaultdict(list)
    for f in zona:
        lineas[f["y"]].append(f)
    completas = []
    for y, ls in lineas.items():
        if any(es_circ(f) for f in ls):
            medio = sorted((f for f in ls if not es_circ(f) and not es_mesa(f)), key=lambda f: f["x"])
            if len(medio) == 5:
                completas.append([f["x"] for f in medio])
    if completas:
        cols = [sorted(c)[len(c) // 2] for c in zip(*completas)]
    elif previo:
        cols = previo[1]
    else:
        continue
    previo = (x_mes, cols)
    columna = lambda x: max([i for i, c in enumerate(cols) if c <= x + 4] or [0])
    ys_filas = sorted((y for y, ls in lineas.items() if any(es_circ(f) for f in ls)), reverse=True)
    if not ys_filas:
        continue
    filas = {y: {"p": p, "circ": None, "partes": [], "mes": ""} for y in ys_filas}
    for y, ls in lineas.items():
        # Cada renglón va a la fila (renglón con circunscripción) más cercana.
        destino = min(ys_filas, key=lambda yf: (abs(yf - y), yf))
        if abs(destino - y) > 16:
            continue
        for f in sorted(ls, key=lambda f: f["x"]):
            if es_circ(f) and y == destino:
                filas[destino]["circ"] = int(f["t"])
            elif es_mesa(f) and y == destino:
                filas[destino]["mes"] = f["t"]
            elif not es_circ(f) and not es_mesa(f) and columna(f["x"]) == 3:
                filas[destino]["partes"].append((-y, f["x"], f["t"]))
    for y in ys_filas:
        r = filas[y]
        r["rec"] = " ".join(t for _, _, t in sorted(r["partes"]))
        registros.append(r)

def mesas(t: str):
    t = t.strip()
    m = re.fullmatch(r"(\d+)\s*-\s*(\d+)", t)
    if m:
        return int(m.group(2)) - int(m.group(1)) + 1
    return int(t) if t.isdigit() else None

pdf = []
for r in registros:
    n = mesas(r["mes"])
    pdf.append({**r, "n": n, "k": norm(r["rec"])})
sin_num = [r for r in pdf if r["n"] is None]

db = []
for linea in open(db_path, encoding="utf-8"):
    i, cod, nom, prov, mun, circ, _dir = linea.rstrip("\n").split("|", 6)
    db.append({"id": int(i), "cod": cod, "nom": nom, "mun": mun, "circ": int(circ or 0), "k": norm(nom)})

usados = set()
resultado, dudosos, faltan = [], [], []
for d in db:
    cand = [(j, r) for j, r in enumerate(pdf) if r["circ"] == d["circ"] and j not in usados]
    exacto = [(j, r) for j, r in cand if r["k"] == d["k"]]
    if len(exacto) == 1:
        j, r = exacto[0]
    else:
        pool = exacto or cand
        if not pool:
            faltan.append(d); continue
        j, r = max(pool, key=lambda jr: difflib.SequenceMatcher(None, jr[1]["k"], d["k"]).ratio())
        ratio = difflib.SequenceMatcher(None, r["k"], d["k"]).ratio()
        if ratio < 0.86:
            faltan.append({**d, "mejor": r["rec"], "ratio": round(ratio, 2)}); continue
        if not exacto:
            dudosos.append((d["nom"], r["rec"], round(ratio, 2)))
    if r["n"] is None:
        faltan.append({**d, "mejor": r["rec"], "mes": r["mes"]}); continue
    usados.add(j)
    resultado.append({"id": d["id"], "codigo": d["cod"], "nombre": d["nom"], "pdf": r["rec"], "mesas": r["n"], "pagina": r["p"]})

with open(salida, "w", newline="", encoding="utf-8") as f:
    w = csv.DictWriter(f, fieldnames=["id", "codigo", "nombre", "pdf", "mesas", "pagina"])
    w.writeheader(); w.writerows(resultado)

sobran = [r for j, r in enumerate(pdf) if j not in usados]
print(f"filas PDF: {len(pdf)} (sin número de mesas: {len(sin_num)})")
print(f"recintos base: {len(db)} | cruzados: {len(resultado)} | aproximados: {len(dudosos)} | sin cruzar: {len(faltan)}")
print(f"mesas totales cruzadas: {sum(r['mesas'] for r in resultado)} | filas PDF sin recinto en base: {len(sobran)}")
json.dump({"dudosos": dudosos, "faltan": faltan, "sobran": [{k: r[k] for k in ('p','circ','rec','mes')} for r in sobran], "sin_num": [{k: r[k] for k in ('p','circ','rec','mes')} for r in sin_num]},
          open(salida + ".reporte.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
