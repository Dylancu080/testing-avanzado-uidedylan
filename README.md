# Expansión y Síntesis de Testing Avanzado

Evaluación en contacto con el docente · *Diseño de Pruebas, Control de Calidad y Mantenimiento* · UIDE
Estudiante: Dylan Josueph Curay Herrera · Docente: Ing. Miguel Ángel Rosero Aguas

> **Sobre los datos.** La comparación TestCraft/Jasmine/Selenium, el historial del predictor, el historial de fallos de confiabilidad y la prueba flaky son **simulados** con semilla fija. Demuestran los métodos; no son evidencia sobre herramientas ni sistemas reales. Cobertura, mutación, complejidad, lint y tiempos sí se miden sobre este código.

## Requisitos y ejecución

Node.js 22 o superior, Python 3.10 o superior y Git.

```bash
npm install                       # con error SSL: npm install --strict-ssl=false
pip install -r requirements.txt   # con error SSL: añadir --trusted-host pypi.org --trusted-host files.pythonhosted.org
python p2s2_pipeline.py           # pipeline completo (≈2 min) y genera dashboard.html
npm run dashboard                 # el mismo dashboard en http://localhost:3000
```

Las opciones de SSL desactivan la verificación del certificado: úselas solo si el comando normal falla. Los gráficos cargan Chart.js desde CDN y requieren internet.

## Programas de la evaluación

| Sección | Archivo del docente | Se ejecuta con | Apoyo en `src/` | Salida |
|---|---|---|---|---|
| P1·S1 Framework híbrido | `p1s1_framework_hibrido.spec.js` | `npx jasmine p1s1_framework_hibrido.spec.js` | `hybrid-framework/` | — |
| P1·S2 Búsqueda binaria | `p1s2_busqueda_avanzada.spec.js` | `npx jasmine p1s2_busqueda_avanzada.spec.js` · `npx stryker run` | `binary-search/` | `reports/mutation/`, `data/mutation.json` |
| P1·S3 Métricas | `p1s3_metricas.js` | `npm run cobertura && npm run mutacion && npm run metricas` | `metrics/` | `metricas.json` |
| P2·S1 Combinatoria | `p2s1_combinatoria.py` | `python p2s1_combinatoria.py` | — | `combinatoria.json` |
| P2·S2 Pipeline y dashboard | `p2s2_pipeline.py` | `python p2s2_pipeline.py` | `pipeline/`, `dashboard/` | `dashboard.html` |
| P3·S1 Comparación | `p3s1_comparacion.py` | `python p3s1_comparacion.py` | — | `comparacion.json` |
| P3·S2 Confiabilidad | `p3s2_modelo_confiabilidad.py` | `python p3s2_modelo_confiabilidad.py` | — | `modelo.json` |

Automatización sin código: añada filas a `casos_sin_codigo.csv` (búsqueda binaria) o flujos a `src/pipeline/steps.json` (API y HTML servido, sin navegador real).

### Usar mediciones propias en P3·S1

Copie `mediciones_p3s1_plantilla.csv` como `mediciones_p3s1.csv`, complete las 72 filas y vuelva a ejecutar. El informe dejará de marcar los datos como simulados.

## Criterios del pipeline

| Etapa | WARN | FAIL (código de salida 1) |
|---|---|---|
| 1. ESLint con límite de complejidad | advertencias | errores |
| 2. Jasmine, c8, Stryker, motor propio, métricas | score < 80, ramas < 80 % o flaky | alguna herramienta falla |
| 3. Pairwise y regresión logística | AUC < 0.65 | pares sin cubrir |
| 4. Codeless (CSV y JSON) | — | algún caso falla |
| 5. Confiabilidad y estadística | algún módulo no VERDE | error de ejecución |

Con los datos incluidos el resultado esperado es **WARN** (prueba flaky deliberada y tres módulos en rojo).

## Decisiones técnicas

- **Dos motores de mutación.** Stryker es la herramienta del enunciado; `mutationRunner.js` es un motor propio didáctico. Sus puntuaciones difieren porque Stryker genera más operadores. En ambos sobrevive `actual < valor` → `<=`, un mutante equivalente.
- **Complejidad ciclomática** (McCabe sobre el AST): 1 + `if`, bucles, `? :`, `&&`, `||`, `??`, `case`, `catch`. `else` no suma porque no crea un camino adicional.
- **TestCraft** fue descontinuado: el recurso del docente propone Selenium IDE o una tabla de casos, y aquí se usa la tabla.
- **SonarQube, ACTS, SMERFS y Frestimate** se sustituyen por ESLint, un generador pairwise propio y modelos en SciPy, según las alternativas del recurso.
- **Confiabilidad:** el híbrido pondera Goel-Okumoto y Musa-Okumoto por `1/RMSE²`, y corrige con `1 + 0.25·(CC − media)/media` y el peso de uso. El factor y los umbrales son decisiones propias, no parte de los modelos originales.

## CI

`.github/workflows/testing-pipeline.yml` instala Node y Python, ejecuta `p2s2_pipeline.py` y publica los resultados.
