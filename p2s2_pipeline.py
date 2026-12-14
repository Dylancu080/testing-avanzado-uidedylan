# Parte 2 · Sección 2: pipeline de testing integral y dashboard de resultados.
# Ejecuta cada etapa en orden, dice cuál pasó y cuál falló, y genera dashboard.html.
# Ejecutar: python p2s2_pipeline.py
import json                                         # leer y escribir resultados
import shutil                                       # borrar carpetas de ejecuciones previas
import subprocess                                   # ejecutar cada herramienta
import sys                                          # ruta del Python actual
import time                                         # medir cuánto tarda cada etapa
from datetime import datetime, timezone             # fecha de ejecución
from pathlib import Path                            # rutas portables

RAIZ = Path(__file__).resolve().parent              # carpeta del proyecto
DATA = RAIZ / "data"                                # JSON que consume el dashboard
PY = f'"{sys.executable}"'                          # el mismo Python que ejecuta el pipeline

# (grupo del enunciado, nombre del paso, comando, archivo que el paso debe generar)
ETAPAS = [
    ("1. Análisis estático", "ESLint (reglas estilo SonarQube)", "npx eslint . --format json --output-file data/.eslint.json", "data/.eslint.json"),
    ("2. Unitarias, cobertura y mutación", "Unitarias + cobertura (Jasmine + c8)", "npm run cobertura", "coverage/coverage-summary.json"),
    ("2. Unitarias, cobertura y mutación", "Mutación (Stryker)", "npx stryker run", "reports/mutation/mutation.json"),
    ("2. Unitarias, cobertura y mutación", "Mutación (motor propio)", "node src/binary-search/mutationRunner.js", "data/mutation.json"),
    ("2. Unitarias, cobertura y mutación", "Métricas de calidad (p1s3)", "node p1s3_metricas.js", "data/metrics.json"),
    ("3. Combinatorias con ML", "Pairwise, riesgo y predicción (p2s1)", f"{PY} p2s1_combinatoria.py", "data/orchestrator.json"),
    ("4. Automatización sin código", "Tabla CSV y flujos JSON", "node src/pipeline/codelessRunner.js", "data/codeless.json"),
    ("5. Confiabilidad y estadística", "Modelo de confiabilidad (p3s2)", f"{PY} p3s2_modelo_confiabilidad.py", "data/reliability.json"),
    ("5. Confiabilidad y estadística", "Codeless vs. tradicional (p3s1)", f"{PY} p3s1_comparacion.py", "data/statistics.json"),
]


def leer(nombre):
    """Lee un JSON de data/."""
    return json.loads((DATA / nombre).read_text(encoding="utf-8"))


def limpiar():
    """Borra salidas anteriores para que un paso fallido no deje pasar datos viejos."""
    for carpeta in ("coverage", "reports"):
        shutil.rmtree(RAIZ / carpeta, ignore_errors=True)
    DATA.mkdir(exist_ok=True)
    for _, _, _, salida in ETAPAS:
        (RAIZ / salida).unlink(missing_ok=True)


def resumir_lint():
    """Convierte el reporte de ESLint en data/lint.json."""
    crudo = leer(".eslint.json")
    problemas = [{"file": Path(a["filePath"]).relative_to(RAIZ).as_posix(), "line": m["line"], "rule": m["ruleId"],
                  "severity": "error" if m["severity"] == 2 else "warning", "message": m["message"]}
                 for a in crudo for m in a["messages"]]
    errores = sum(p["severity"] == "error" for p in problemas)
    informe = {"filesAnalyzed": len(crudo), "errors": errores, "warnings": len(problemas) - errores, "issues": problemas}
    (DATA / "lint.json").write_text(json.dumps(informe, ensure_ascii=False, indent=2), encoding="utf-8")
    (DATA / ".eslint.json").unlink()


def evaluar(paso):
    """Devuelve (advertencia, métricas, notas) de un paso que terminó bien."""
    if paso.startswith("ESLint"):
        resumir_lint()
        d = leer("lint.json")
        return d["warnings"] > 0, {"archivos": d["filesAnalyzed"], "errores": d["errors"], "advertencias": d["warnings"]}, []
    if paso.startswith("Unitarias"):
        d = leer("tests.json")["totals"]
        c = json.loads((RAIZ / "coverage" / "coverage-summary.json").read_text(encoding="utf-8"))["total"]
        return c["branches"]["pct"] < 80, {"pruebas": f"{d['passed']}/{d['total']}", "líneas %": c["lines"]["pct"], "ramas %": c["branches"]["pct"]}, []
    if paso == "Mutación (Stryker)":
        estados = [m["status"] for f in json.loads((RAIZ / "reports/mutation/mutation.json").read_text(encoding="utf-8"))["files"].values() for m in f["mutants"]]
        muertos = sum(e in ("Killed", "Timeout") for e in estados)
        validos = muertos + sum(e in ("Survived", "NoCoverage") for e in estados)
        score = round(muertos / validos * 100, 2)
        return score < 80, {"mutation score %": score, "mutantes": f"{muertos}/{validos}"}, []
    if paso == "Mutación (motor propio)":
        d = leer("mutation.json")
        return d["mutationScore"] < 80, {"mutation score %": d["mutationScore"], "mutantes": f"{d['killed']}/{d['total']}"}, []
    if paso.startswith("Métricas"):
        d = leer("metrics.json")["flaky"]
        notas = [f"Flaky: {t['name']} ({t['failureRate']} %)" for t in d["tests"]]
        return d["flakyCount"] > 0, {"flaky": d["flakyCount"], "flakiness %": d["flakinessRate"]}, notas
    if paso.startswith("Pairwise"):
        d = leer("orchestrator.json")
        auc = d["model"]["evaluation"]["auc"]
        return auc < 0.65, {"casos": d["pairwiseCases"], "pares %": d["pairCoveragePct"], "AUC": auc,
                            "accuracy": d["model"]["evaluation"]["accuracy"]}, []
    if paso.startswith("Tabla"):
        d = leer("codeless.json")
        return False, {"flujos": f"{d['passed']}/{d['totalFlows']}"}, []
    if paso.startswith("Modelo"):
        modulos = leer("reliability.json")["modules"]
        notas = [f"{m['module']}: R(24h) = {m['hybrid']['reliability24h']}" for m in modulos if m["hybrid"]["release"] != "VERDE"]
        return bool(notas), {m["module"]: m["hybrid"]["release"] for m in modulos}, notas
    d = leer("statistics.json")
    notas = [d["disclaimer"]] if d["synthetic"] else []
    return False, {"Pearson r": d["correlation"]["pooled"]["r"]}, notas


def ejecutar():
    """Corre las etapas en orden y guarda data/pipeline.json."""
    limpiar()
    pasos, inicio_total = [], time.perf_counter()
    for grupo, nombre, comando, salida in ETAPAS:   # una etapa tras otra
        inicio = time.perf_counter()
        r = subprocess.run(comando, shell=True, cwd=RAIZ, capture_output=True, text=True, encoding="utf-8", errors="replace")
        ok = r.returncode == 0 and (RAIZ / salida).exists()  # 0 = el paso pasó y generó su archivo
        metricas, notas, aviso = {}, [], False
        if ok:
            aviso, metricas, notas = evaluar(nombre)
        else:
            notas = [(r.stdout + r.stderr)[-600:].strip()]
        estado = "FAIL" if not ok else "WARN" if aviso else "PASS"
        ms = round((time.perf_counter() - inicio) * 1000, 2)
        pasos.append({"id": nombre, "group": grupo, "name": f"{grupo} · {nombre}", "status": estado,
                      "durationMs": ms, "metrics": metricas, "notes": notas})
        print(f"{'✓' if ok else '✗'} [{estado}] {grupo} · {nombre} ({ms / 1000:.1f} s)", flush=True)
        if metricas:
            print("    " + " · ".join(f"{k}: {v}" for k, v in metricas.items()), flush=True)
        if not ok:
            print(notas[0][-1500:])                 # muestra por qué falló
    estados = {p["status"] for p in pasos}
    informe = {"generatedAt": datetime.now(timezone.utc).isoformat(),
               "overall": "FAIL" if "FAIL" in estados else "WARN" if "WARN" in estados else "PASS",
               "durationMs": round((time.perf_counter() - inicio_total) * 1000, 2), "stages": pasos}
    (DATA / "pipeline.json").write_text(json.dumps(informe, ensure_ascii=False, indent=2), encoding="utf-8")
    return informe


def dashboard():
    """Genera dashboard.html autocontenido (datos y código incrustados): se abre sin servidor."""
    nombres = ["pipeline", "lint", "tests", "mutation", "metrics", "codeless", "orchestrator", "statistics", "reliability"]
    datos = {n: leer(f"{n}.json") for n in nombres if (DATA / f"{n}.json").exists()}
    incrustado = json.dumps(datos, ensure_ascii=False).replace("</", "<\\/")  # no permite cerrar el <script>
    plantilla = (RAIZ / "dashboard" / "index.html").read_text(encoding="utf-8")
    codigo = (RAIZ / "dashboard" / "app.js").read_text(encoding="utf-8")
    pagina = plantilla.replace('<script src="app.js"></script>',
                               f"<script>window.DASHBOARD_DATA = {incrustado};</script>\n<script>\n{codigo}\n</script>")
    (RAIZ / "dashboard.html").write_text(pagina, encoding="utf-8")
    print("Dashboard generado: dashboard.html")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")        # ✓ y ✗ visibles en Windows
    informe = ejecutar()
    dashboard()
    print(f"\nResultado global: {informe['overall']} en {informe['durationMs'] / 1000:.1f} s")
    sys.exit(1 if informe["overall"] == "FAIL" else 0)  # el pipeline falla si alguna etapa falla
