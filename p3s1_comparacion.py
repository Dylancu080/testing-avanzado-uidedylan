# Parte 3 · Sección 1: comparación codeless vs. tradicional con estadística.
# TestCraft (sin código; hoy descontinuado, se sustituye por Selenium IDE) vs. Jasmine vs. Selenium WebDriver.
# Ejecutar: python p3s1_comparacion.py
#
# IMPORTANTE: sin un archivo mediciones_p3s1.csv los datos son SIMULADOS (semilla fija) y así se declara.
# Para usar tus mediciones: copia mediciones_p3s1_plantilla.csv como mediciones_p3s1.csv y complétalo.
import csv                                          # leer tus mediciones
import itertools                                    # pares de herramientas
import json                                         # guardar el resultado para el dashboard
import sys                                          # configurar la salida
from datetime import datetime, timezone             # fecha de generación
from pathlib import Path                            # rutas portables

import numpy as np                                  # cálculo numérico
from scipy import stats                             # pruebas de hipótesis y correlación

RAIZ = Path(__file__).resolve().parent              # carpeta del proyecto
MEDICIONES = RAIZ / "mediciones_p3s1.csv"           # opcional: datos reales del estudiante
HERRAMIENTAS = ["TestCraft", "Jasmine", "Selenium WebDriver"]
SPRINTS = 24                                        # 6 meses de sprints semanales
COSTO_HORA = 25                                     # supuesto: USD por hora de trabajo
VALOR_DEFECTO = 55                                  # supuesto: USD de beneficio por punto de detección y sprint
LICENCIA = {"TestCraft": 350, "Jasmine": 0, "Selenium WebDriver": 0}  # supuesto: licencia por sprint
CAMPOS = ["devHours", "maintenanceHours", "maintainability", "defectDetection"]
METRICAS = {"devHours": "Tiempo de desarrollo (h)", "maintainability": "Mantenibilidad (0-100)",
            "defectDetection": "Detección de defectos (%)", "roi": "ROI a 6 meses (%)"}
# Escenario simulado: (media, desviación) por sprint.
ESCENARIO = {
    "TestCraft": {"devHours": (28, 5), "maintenanceHours": (14, 3), "maintainability": (68, 7), "defectDetection": (71, 6)},
    "Jasmine": {"devHours": (40, 6), "maintenanceHours": (9, 2), "maintainability": (82, 5), "defectDetection": (79, 5)},
    "Selenium WebDriver": {"devHours": (55, 8), "maintenanceHours": (18, 4), "maintainability": (61, 8), "defectDetection": (83, 5)},
}


def simular(semilla=612):
    """Genera el escenario simulado: una fila por sprint y herramienta."""
    azar = np.random.default_rng(semilla)
    limites = {"devHours": (5, 120), "maintenanceHours": (1, 60), "maintainability": (0, 100), "defectDetection": (0, 100)}
    filas = []
    for sprint in range(1, SPRINTS + 1):
        for herramienta in HERRAMIENTAS:
            fila = {"sprint": sprint, "tool": herramienta}
            for campo in CAMPOS:                    # muestra normal recortada a un rango válido
                media, desviacion = ESCENARIO[herramienta][campo]
                fila[campo] = round(float(np.clip(azar.normal(media, desviacion), *limites[campo])), 1)
            filas.append(fila)
    return filas


def cargar_datos():
    """Devuelve (filas, es_simulado)."""
    if not MEDICIONES.exists():
        return simular(), True
    with MEDICIONES.open(encoding="utf-8-sig") as f:  # acepta CSV guardado desde Excel
        filas = [{"sprint": int(r["sprint"]), "tool": r["tool"], **{c: float(r[c]) for c in CAMPOS}}
                 for r in csv.DictReader(f, delimiter=";")]
    return filas, False


def roi(datos):
    """ROI = (beneficio − costo) / costo · 100. El mantenimiento recurrente pesa el triple."""
    costo = COSTO_HORA * (datos["devHours"] + 3 * datos["maintenanceHours"]) + LICENCIA[datos["tool"]]
    beneficio = VALOR_DEFECTO * datos["defectDetection"]
    return round((beneficio - costo) / costo * 100, 1)


def texto_p(p):
    """Valor p legible."""
    return "< 0.0001" if p < 0.0001 else f"{p:.4f}"


def analizar(filas):
    """Media, varianza, ANOVA, t de Student con Bonferroni y correlación de Pearson."""
    columna = lambda h, c: np.array([f[c] for f in filas if f["tool"] == h])   # datos de una herramienta
    descriptivos = {h: {c: {"mean": round(float(columna(h, c).mean()), 2),
                            "variance": round(float(columna(h, c).var(ddof=1)), 2),   # varianza muestral
                            "sd": round(float(columna(h, c).std(ddof=1)), 2)}
                        for c in [*METRICAS, "maintenanceHours"]} for h in HERRAMIENTAS}
    pares = list(itertools.combinations(HERRAMIENTAS, 2))
    hipotesis = []
    for clave, etiqueta in METRICAS.items():
        grupos = [columna(h, clave) for h in HERRAMIENTAS]
        F, p = stats.f_oneway(*grupos)              # ANOVA de un factor
        todos = np.concatenate(grupos)
        entre = sum(len(g) * (g.mean() - todos.mean()) ** 2 for g in grupos)    # suma de cuadrados entre grupos
        dentro = sum(((g - g.mean()) ** 2).sum() for g in grupos)              # suma de cuadrados dentro
        pruebas_t = []
        for a, b in pares:                          # t de Student por cada par
            t, pt = stats.ttest_ind(columna(a, clave), columna(b, clave))
            ajustado = min(1.0, float(pt) * len(pares))                        # corrección de Bonferroni
            pruebas_t.append({"pair": f"{a} vs {b}", "t": round(float(t), 3),
                              "df": len(columna(a, clave)) + len(columna(b, clave)) - 2, "p": float(pt),
                              "pText": texto_p(pt), "pBonferroni": ajustado, "significant": ajustado < 0.05})
        hipotesis.append({
            "metric": clave, "label": etiqueta, "nullHypothesis": "Las medias de las tres herramientas son iguales",
            "anova": {"F": round(float(F), 3), "dfBetween": len(grupos) - 1, "dfWithin": len(todos) - len(grupos),
                      "p": float(p), "pText": texto_p(p), "etaSquared": round(float(entre / (entre + dentro)), 3),
                      "rejectH0": bool(p < 0.05)},
            "tTests": pruebas_t,
        })

    def correlacion(sub):                           # Pearson entre mantenimiento y ROI
        r, p = stats.pearsonr([f["maintenanceHours"] for f in sub], [f["roi"] for f in sub])
        return {"r": round(float(r), 3), "rSquared": round(float(r ** 2), 3), "n": len(sub), "p": float(p), "pText": texto_p(p)}

    return {"descriptive": descriptivos, "hypothesis": hipotesis,
            "correlation": {"x": "maintenanceHours", "y": "roi", "pooled": correlacion(filas),
                            "byTool": {h: correlacion([f for f in filas if f["tool"] == h]) for h in HERRAMIENTAS}}}


def comparar():
    """Ejecuta el estudio y guarda comparacion.json y data/statistics.json."""
    filas, simulado = cargar_datos()
    for fila in filas:
        fila["roi"] = roi(fila)
    aviso = ("Datos simulados: los resultados reflejan los supuestos del generador, no mediciones reales."
             if simulado else "Datos registrados por el estudiante en mediciones_p3s1.csv.")
    informe = {
        "generatedAt": datetime.now(timezone.utc).isoformat(), "synthetic": simulado, "disclaimer": aviso,
        "assumptions": ["Muestras independientes", "ANOVA y t suponen normalidad y varianzas homogéneas",
                        "El ROI se calcula con las horas de mantenimiento: su correlación es en parte estructural"],
        "sprints": SPRINTS, "metrics": METRICAS, **analizar(filas), "dataset": filas,
    }
    (RAIZ / "data").mkdir(exist_ok=True)
    texto = json.dumps(informe, ensure_ascii=False, indent=2)
    (RAIZ / "data" / "statistics.json").write_text(texto, encoding="utf-8")
    (RAIZ / "comparacion.json").write_text(texto, encoding="utf-8")
    return informe


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    informe = comparar()
    print(informe["disclaimer"])
    print(f"{'Métrica':<28}" + "".join(f"{h:>22}" for h in HERRAMIENTAS) + f"{'F':>10}{'p':>11}")
    for h in informe["hypothesis"]:
        celdas = "".join(f"{informe['descriptive'][t][h['metric']]['mean']:>10} (σ²={informe['descriptive'][t][h['metric']]['variance']:>7})"
                         for t in HERRAMIENTAS)
        print(f"{h['label']:<28}{celdas}{h['anova']['F']:>10}{h['anova']['pText']:>11}")
    c = informe["correlation"]["pooled"]
    print(f"Pearson mantenimiento ↔ ROI: r = {c['r']} (p {c['pText']})")
