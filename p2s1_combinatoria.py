# Parte 2 · Sección 1: orquestación de pruebas combinatorias.
# Genera casos por pares (pairwise), los prioriza por riesgo y aprende de ejecuciones previas con un modelo.
# Ejecutar: python p2s1_combinatoria.py
import itertools                                    # combinaciones de factores
import json                                         # guardar el resultado para el dashboard
import random                                       # azar con semilla (reproducible)
import sys                                          # configurar la salida en consola
from datetime import datetime, timezone             # fecha de generación
from pathlib import Path                            # rutas portables

import numpy as np                                  # álgebra para el modelo
from sklearn.metrics import accuracy_score, log_loss, roc_auc_score  # métricas de evaluación

RAIZ = Path(__file__).resolve().parent              # carpeta del proyecto
DATA = RAIZ / "data"                                # resultados en JSON

# ---------------- Factores del sistema E-Commerce ----------------
# Por nivel: (probabilidad de falla según juicio experto, impacto de negocio de 1 a 10). Son supuestos.
PERFIL = {
    "region": {"Norteamerica": (0.02, 8), "Latinoamerica": (0.05, 6), "Europa": (0.03, 8),
               "Asia": (0.04, 7), "Oceania": (0.02, 4)},
    "envio": {"Estandar": (0.02, 5), "Express": (0.04, 7), "MismoDia": (0.08, 8),
              "Internacional": (0.10, 7), "RecogidaTienda": (0.03, 3)},
    "cliente": {"Nuevo": (0.05, 7), "Recurrente": (0.02, 7), "VIP": (0.03, 10),
                "Mayorista": (0.06, 9), "Invitado": (0.07, 4)},
    "pago": {"TarjetaCredito": (0.03, 9), "TarjetaDebito": (0.03, 8), "PayPal": (0.05, 7),
             "Transferencia": (0.06, 5), "Cripto": (0.12, 4)},
    "peso": {"Ligero": (0.01, 4), "Medio": (0.02, 5), "Pesado": (0.07, 7)},
}
FACTORES = {factor: list(niveles) for factor, niveles in PERFIL.items()}  # factor → valores posibles
NOMBRES = list(FACTORES)                            # orden fijo de los factores


def pares_de(caso):
    """Devuelve los pares (factor=valor, factor=valor) que cubre un caso."""
    return {((a, caso[a]), (b, caso[b])) for a, b in itertools.combinations(NOMBRES, 2)}  # 10 pares por caso


def todos_los_pares():
    """Conjunto de pares que la suite debe cubrir."""
    return {((a, x), (b, y)) for a, b in itertools.combinations(NOMBRES, 2)  # cada dos factores
            for x in FACTORES[a] for y in FACTORES[b]}                      # cada dos valores


def generar_pairwise(semilla=7, candidatos=60):
    """Algoritmo voraz tipo AETG: en cada paso elige el candidato que cubre más pares nuevos."""
    azar = random.Random(semilla)                   # reproducible
    pendientes = todos_los_pares()                  # pares aún sin cubrir
    casos = []                                      # suite resultante
    while pendientes:                               # hasta lograr el 100 %
        mejor, ganancia_mejor = None, 0             # mejor candidato de esta ronda
        for _ in range(candidatos):                 # se prueban varios candidatos
            semilla_par = azar.choice(sorted(pendientes))  # arranca de un par sin cubrir
            caso = dict(semilla_par)                # fija esos dos factores
            libres = [n for n in NOMBRES if n not in caso]  # factores por decidir
            azar.shuffle(libres)                    # orden aleatorio
            for factor in libres:                   # completa de forma voraz
                def aporte(nivel, factor=factor):   # pares nuevos que añade ese nivel
                    total = 0
                    for otro, valor in caso.items():
                        par = tuple(sorted([(factor, nivel), (otro, valor)], key=lambda p: NOMBRES.index(p[0])))
                        total += par in pendientes
                    return total
                maximo = max(aporte(n) for n in FACTORES[factor])  # mejor aporte posible
                caso[factor] = azar.choice([n for n in FACTORES[factor] if aporte(n) == maximo])  # desempate
            caso = {n: caso[n] for n in NOMBRES}    # orden estable de columnas
            ganancia = len(pares_de(caso) & pendientes)  # cuántos pares nuevos cubre
            if ganancia > ganancia_mejor:           # se queda con el mejor
                mejor, ganancia_mejor = caso, ganancia
        pendientes -= pares_de(mejor)               # marca pares cubiertos
        casos.append(mejor)                         # añade el caso
    return casos


def riesgo(caso):
    """RiskScore = probabilidad de que falle algún factor × impacto medio de negocio."""
    valores = [PERFIL[f][v] for f, v in caso.items()]                 # (probabilidad, impacto) de cada nivel
    probabilidad = 1 - float(np.prod([1 - p for p, _ in valores]))    # al menos un factor falla
    impacto = float(np.mean([i for _, i in valores]))                 # impacto medio
    return {"probability": round(probabilidad, 4), "impact": round(impacto, 2),
            "riskScore": round(probabilidad * impacto, 4)}


def generar_historial(tamano=800, semilla=2026):
    """Historial SINTÉTICO con patrones conocidos (incluye dos interacciones)."""
    azar = random.Random(semilla)
    efectos = {"Internacional": 1.4, "MismoDia": 1.0, "Cripto": 1.5, "Transferencia": 0.6,
               "Pesado": 0.9, "Invitado": 0.8, "Mayorista": 0.5, "Latinoamerica": 0.7}
    ejecuciones = []
    for i in range(tamano):                         # una ejecución simulada por vuelta
        caso = {f: azar.choice(v) for f, v in FACTORES.items()}
        z = -2.6 + sum(efectos.get(v, 0) for v in caso.values())      # puntaje base
        z += 1.0 if caso["pago"] == "Cripto" and caso["envio"] == "Internacional" else 0  # interacción 1
        z += 1.0 if caso["peso"] == "Pesado" and caso["envio"] == "MismoDia" else 0       # interacción 2
        fallo = int(azar.random() < 1 / (1 + np.exp(-z)))             # 1 = falló
        ejecuciones.append({"id": f"H-{i + 1}", **caso, "failed": fallo})
    return {"synthetic": True, "seed": semilla, "description": "Historial simulado de ejecuciones previas",
            "runs": ejecuciones}


def cargar_historial():
    """Lee data/history-seed.json; si no existe, lo genera."""
    archivo = DATA / "history-seed.json"
    if not archivo.exists():
        DATA.mkdir(exist_ok=True)
        archivo.write_text(json.dumps(generar_historial(), ensure_ascii=False, indent=2), encoding="utf-8")
    return json.loads(archivo.read_text(encoding="utf-8"))


COLUMNAS = [(f, v) for f, niveles in FACTORES.items() for v in niveles]  # una columna por nivel (one-hot)


def codificar(caso):
    """Convierte un caso en un vector de ceros y unos."""
    return [1.0 if caso[f] == v else 0.0 for f, v in COLUMNAS]


def sigmoide(z):
    """Convierte un puntaje en probabilidad."""
    return 1 / (1 + np.exp(-z))


def entrenar(X, y, tasa=0.5, epocas=1500, l2=0.01):
    """Regresión logística entrenada con descenso de gradiente (por lotes, con penalización L2)."""
    pesos, sesgo, curva = np.zeros(X.shape[1]), 0.0, []              # parámetros iniciales en cero
    for epoca in range(epocas):
        p = sigmoide(X @ pesos + sesgo)             # predicción actual
        error = p - y                               # diferencia con lo observado
        pesos -= tasa * (X.T @ error / len(y) + l2 * pesos)          # paso del gradiente en los pesos
        sesgo -= tasa * error.mean()                # paso del gradiente en el sesgo
        if epoca % 100 == 0 or epoca == epocas - 1:  # guarda la curva de aprendizaje
            curva.append({"epoch": epoca, "loss": round(float(log_loss(y, sigmoide(X @ pesos + sesgo))), 4)})
    return pesos, sesgo, curva


HISTORIAL = cargar_historial()["runs"]              # ejecuciones anteriores con su resultado


def aprender():
    """Entrena con el 80 % del historial y evalúa con el 20 % restante."""
    X = np.array([codificar(r) for r in HISTORIAL])
    y = np.array([r["failed"] for r in HISTORIAL], dtype=float)
    corte = int(len(y) * 0.8)                       # separación entrenamiento / prueba
    pesos, sesgo, curva = entrenar(X[:corte], y[:corte])
    p = sigmoide(X[corte:] @ pesos + sesgo)         # predicción sobre datos no vistos
    base = y[:corte].mean()                         # tasa de fallos (línea base)
    evaluacion = {
        "trainSize": corte, "testSize": int(len(y) - corte),
        "accuracy": round(float(accuracy_score(y[corte:], p >= 0.5)), 3),
        "majorityBaselineAccuracy": round(float(np.mean(y[corte:] == int(base >= 0.5))), 3),
        "auc": round(float(roc_auc_score(y[corte:], p)), 3),
        "logLoss": round(float(log_loss(y[corte:], p)), 3),
        "baselineLogLoss": round(float(log_loss(y[corte:], np.full(len(y) - corte, base))), 3),
    }
    return pesos, sesgo, curva, evaluacion


def priorizar(casos):
    """Ordena la cola por probabilidad predicha × impacto, y guarda el puesto que tendría sin ML."""
    pesos, sesgo, _, _ = aprender()
    salida = [{"id": f"PW-{i + 1:02d}", "factors": c, **riesgo(c)} for i, c in enumerate(casos)]
    for puesto, caso in enumerate(sorted(salida, key=lambda c: -c["riskScore"]), 1):
        caso["staticRank"] = puesto                 # orden solo con juicio experto
    for caso in salida:
        p = float(sigmoide(np.dot(codificar(caso["factors"]), pesos) + sesgo))  # probabilidad aprendida
        caso["predictedFailure"] = round(p, 4)
        caso["mlRiskScore"] = round(p * caso["impact"], 4)
    salida.sort(key=lambda c: -c["mlRiskScore"])    # de mayor a menor riesgo
    for puesto, caso in enumerate(salida, 1):
        caso["priority"] = puesto
    return salida


def orquestar():
    """Ejecuta todo el proceso y guarda combinatoria.json y data/orchestrator.json."""
    casos = generar_pairwise()
    cola = priorizar(casos)
    pesos, _, curva, evaluacion = aprender()
    exhaustivas = int(np.prod([len(v) for v in FACTORES.values()]))  # 5·5·5·5·3
    cubiertos = set().union(*(pares_de(c) for c in casos))
    importantes = sorted(({"feature": f"{f}={v}", "weight": round(float(w), 3)} for (f, v), w in zip(COLUMNAS, pesos)),
                         key=lambda d: -d["weight"])[:8]
    informe = {
        "generatedAt": datetime.now(timezone.utc).isoformat(), "factors": FACTORES,
        "exhaustiveCombinations": exhaustivas, "pairwiseCases": len(casos),
        "reductionPct": round((1 - len(casos) / exhaustivas) * 100, 2),
        "totalPairs": len(todos_los_pares()),
        "pairCoveragePct": round(len(cubiertos) / len(todos_los_pares()) * 100, 2),
        "model": {"type": "Regresión logística (descenso de gradiente, L2)", "evaluation": evaluacion,
                  "lossCurve": curva, "topWeights": importantes},
        "dataSource": "data/history-seed.json (sintético)", "queue": cola,
    }
    DATA.mkdir(exist_ok=True)
    (DATA / "orchestrator.json").write_text(json.dumps(informe, ensure_ascii=False, indent=2), encoding="utf-8")
    (RAIZ / "combinatoria.json").write_text(json.dumps({"casos": cola}, ensure_ascii=False, indent=2), encoding="utf-8")
    return informe


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")        # acentos correctos en Windows
    informe = orquestar()
    print(f"{informe['exhaustiveCombinations']} combinaciones → {informe['pairwiseCases']} casos "
          f"(pares cubiertos: {informe['pairCoveragePct']} %)")
    print("Evaluación del modelo:", informe["model"]["evaluation"])
    print(f"{'Prio':<5}{'Caso':<7}{'P(falla)':<10}{'Riesgo':<8}Factores")
    for c in informe["queue"][:12]:
        print(f"{c['priority']:<5}{c['id']:<7}{c['predictedFailure']:<10}{c['mlRiskScore']:<8}{' · '.join(c['factors'].values())}")
    assert informe["pairCoveragePct"] == 100, "faltan pares por cubrir"
