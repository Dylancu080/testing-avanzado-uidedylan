# Parte 3 · Sección 2: modelo predictivo de confiabilidad por módulo.
# Combina un enfoque logarítmico y uno estocástico con datos históricos, complejidad y uso de cada módulo.
# Ejecutar: python p3s2_modelo_confiabilidad.py
import json                                         # guardar el resultado para el dashboard
import sys                                          # configurar la salida
from datetime import datetime, timezone             # fecha de generación
from pathlib import Path                            # rutas portables

import numpy as np                                  # cálculo numérico
from scipy.optimize import curve_fit                # ajuste de curvas por mínimos cuadrados

RAIZ = Path(__file__).resolve().parent              # carpeta del proyecto
HORAS_SEMANA = 10                                   # horas de prueba por semana
HORIZONTE = 24                                      # horas de operación para R(t)
ALFA = 0.25                                         # sensibilidad a la complejidad (supuesto propio)

# ---------------- Datos históricos por módulo ----------------
# Fallas NUEVAS por semana durante 20 semanas. Son datos SINTÉTICOS: reemplázalos por los de tu sistema.
# "clave" enlaza con el archivo cuya complejidad mide p1s3; "complejidad" es el respaldo si no existe.
MODULOS = {
    "Auth": {"clave": "AuthService.js", "complejidad": 9, "uso": 0.30,
             "fallas": [4, 1, 2, 2, 1, 1, 1, 0, 3, 2, 0, 1, 3, 0, 0, 0, 0, 0, 1, 1]},
    "Checkout": {"clave": "CheckoutService.js", "complejidad": 7, "uso": 0.35,
                 "fallas": [6, 3, 4, 1, 0, 2, 0, 1, 1, 3, 2, 0, 0, 1, 1, 0, 0, 1, 0, 1]},
    "BusquedaBinaria": {"clave": "#busquedaBinaria", "complejidad": 8, "uso": 0.15,
                        "fallas": [9, 6, 1, 3, 3, 1, 1, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0]},
    "Pagos": {"clave": "PaymentGateway.js", "complejidad": 5, "uso": 0.20,
              "fallas": [2, 2, 1, 1, 0, 0, 1, 1, 2, 3, 1, 0, 0, 1, 1, 1, 1, 0, 0, 0]},
}


def modelo_estocastico(t, a, b):
    """NHPP de Goel-Okumoto: m(t) = a(1 − e^(−bt)). a = fallas totales esperadas, b = tasa de detección."""
    return a * (1 - np.exp(-b * t))


def modelo_logaritmico(t, lambda0, theta):
    """Musa-Okumoto: μ(t) = (1/θ)·ln(λ0·θ·t + 1). λ0 = intensidad inicial, θ = caída de la intensidad."""
    return np.log(lambda0 * theta * t + 1) / theta


def intensidad_estocastica(t, a, b):
    """Derivada de m(t): fallas por hora."""
    return a * b * np.exp(-b * t)


def intensidad_logaritmica(t, lambda0, theta):
    """Derivada de μ(t): fallas por hora."""
    return lambda0 / (lambda0 * theta * t + 1)


def complejidad_de(clave, respaldo):
    """Toma la complejidad medida por p1s3 (data/metrics.json) si está disponible."""
    archivo = RAIZ / "data" / "metrics.json"
    if archivo.exists():
        for modulo in json.loads(archivo.read_text(encoding="utf-8"))["complexity"]["modules"]:
            if modulo["file"].endswith(clave):
                return modulo["complexity"]
    return respaldo


def ajustar(modelo, t, y, inicial):
    """Mínimos cuadrados con parámetros positivos."""
    parametros, _ = curve_fit(modelo, t, y, p0=inicial, bounds=(1e-6, [1e4, 10]), maxfev=20000)
    return parametros


def semaforo(r):
    """Criterio de liberación según la confiabilidad a 24 horas."""
    return "VERDE" if r >= 0.90 else "AMARILLO" if r >= 0.75 else "ROJO"


def rmse(y, estimado):
    """Raíz del error cuadrático medio."""
    return float(np.sqrt(np.mean((y - estimado) ** 2)))


def predecir(nombre, datos, media_complejidad=None, total_modulos=4):
    """Ajusta los dos modelos, los combina por 1/RMSE² y corrige con complejidad y uso."""
    y = np.cumsum(datos["fallas"]).astype(float)     # fallas acumuladas
    t = np.arange(1, len(y) + 1, dtype=float) * HORAS_SEMANA  # horas de prueba acumuladas
    go = ajustar(modelo_estocastico, t, y, [y[-1] * 1.2, 0.01])
    mo = ajustar(modelo_logaritmico, t, y, [max(y[0] / HORAS_SEMANA, 0.1), 0.05])
    e_go, e_mo = rmse(y, modelo_estocastico(t, *go)), rmse(y, modelo_logaritmico(t, *mo))
    inv_go, inv_mo = 1 / (e_go ** 2 + 1e-6), 1 / (e_mo ** 2 + 1e-6)
    w_mo = inv_mo / (inv_mo + inv_go)                # el que mejor ajusta pesa más
    w_go = 1 - w_mo

    complejidad = complejidad_de(datos["clave"], datos["complejidad"])
    media = media_complejidad or complejidad
    factor = 1 + ALFA * (complejidad - media) / media  # más complejidad, más fallas esperadas
    uso = datos["uso"] * total_modulos              # 1 = uso promedio
    T = float(t[-1])

    def esperadas(horas):                            # fallas esperadas en «horas» de operación
        fin = T + horas * uso
        log = modelo_logaritmico(fin, *mo) - modelo_logaritmico(T, *mo)
        est = modelo_estocastico(fin, *go) - modelo_estocastico(T, *go)
        return float((w_mo * log + w_go * est) * factor)

    intensidad = float((w_mo * intensidad_logaritmica(T, *mo) + w_go * intensidad_estocastica(T, *go)) * factor * uso)
    confiabilidad = float(np.exp(-esperadas(HORIZONTE)))

    # Validación: ajustar sin las últimas 4 semanas y ver cuánto se equivoca al predecirlas.
    go_v = ajustar(modelo_estocastico, t[:-4], y[:-4], [y[-5] * 1.2, 0.01])
    mo_v = ajustar(modelo_logaritmico, t[:-4], y[:-4], [max(y[0] / HORAS_SEMANA, 0.1), 0.05])
    error = lambda v: round(float(abs(v - y[-1]) / y[-1] * 100), 2)

    curva = [{"t": float(h), "observed": float(y[int(h / HORAS_SEMANA) - 1]) if h <= T else None,
              "logarithmic": round(float(modelo_logaritmico(h, *mo)), 3),
              "nhpp": round(float(modelo_estocastico(h, *go)), 3)}
             for h in np.arange(HORAS_SEMANA, T + 101, HORAS_SEMANA)]

    return {
        "module": nombre, "file": datos["clave"], "cyclomaticComplexity": complejidad,
        "usageWeight": datos["uso"], "observedFailures": int(y[-1]),
        "logarithmic": {"lambda0": round(float(mo[0]), 4), "theta": round(float(mo[1]), 4), "rmse": round(e_mo, 3)},
        "nhpp": {"a": round(float(go[0]), 3), "b": round(float(go[1]), 5), "rmse": round(e_go, 3)},
        "hybrid": {
            "weightLogarithmic": round(w_mo, 3), "weightNhpp": round(w_go, 3), "complexityFactor": round(factor, 3),
            "residualFailuresNhpp": round(float(max(0, go[0] - modelo_estocastico(T, *go)) * factor), 2),
            "expectedFailuresNext100h": round(esperadas(100), 2),
            "mtbfHours": round(1 / intensidad, 1), "reliability24h": round(confiabilidad, 4),
            "release": semaforo(confiabilidad),
        },
        "backtest": {"holdoutWeeks": 4, "logarithmicErrorPct": error(modelo_logaritmico(T, *mo_v)),
                     "nhppErrorPct": error(modelo_estocastico(T, *go_v))},
        "curve": curva,
    }


def modelar():
    """Predice los cuatro módulos y guarda modelo.json y data/reliability.json."""
    complejidades = [complejidad_de(d["clave"], d["complejidad"]) for d in MODULOS.values()]
    media = float(np.mean(complejidades))
    resultados = [predecir(n, d, media, len(MODULOS)) for n, d in MODULOS.items()]
    informe = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "dataSource": "Historial de fallos SINTÉTICO", "testingHours": 20 * HORAS_SEMANA, "horizonHours": HORIZONTE,
        "thresholds": {"VERDE": "R(24h) ≥ 0.90", "AMARILLO": "R(24h) ≥ 0.75", "ROJO": "R(24h) < 0.75"},
        "modules": resultados,
    }
    (RAIZ / "data").mkdir(exist_ok=True)
    (RAIZ / "data" / "reliability.json").write_text(json.dumps(informe, ensure_ascii=False, indent=2), encoding="utf-8")
    (RAIZ / "modelo.json").write_text(json.dumps(resultados, ensure_ascii=False, indent=2), encoding="utf-8")
    return informe


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    informe = modelar()
    print(informe["dataSource"])
    print(f"{'Módulo':<17}{'CC':>4}{'Fallas':>8}{'Residual':>10}{'MTBF h':>9}{'R(24h)':>9}{'Error 4 sem (log / NHPP)':>28}  Liberación")
    for m in informe["modules"]:
        h, b = m["hybrid"], m["backtest"]
        print(f"{m['module']:<17}{m['cyclomaticComplexity']:>4}{m['observedFailures']:>8}{h['residualFailuresNhpp']:>10}"
              f"{h['mtbfHours']:>9}{h['reliability24h']:>9}{str(b['logarithmicErrorPct']) + ' % / ' + str(b['nhppErrorPct']) + ' %':>28}  {h['release']}")
