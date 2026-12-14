# Expansión y Síntesis de Testing Avanzado

Proyecto Node.js que integra un framework híbrido sobre Jasmine, técnicas avanzadas sobre búsqueda binaria, métricas, pruebas combinatorias con ML, un pipeline de 5 etapas, un estudio estadístico, modelos de confiabilidad y un dashboard web.

> **Sobre los datos.** El estudio TestCraft/Jasmine/Selenium, el historial de ejecuciones del predictor, el historial de fallos de los modelos de confiabilidad y la prueba flaky son **simulados** con semilla fija. Sirven para demostrar los métodos; no son evidencia sobre herramientas ni sistemas reales. Las métricas de cobertura, mutación, complejidad, lint y tiempos sí se miden sobre este código.

## Requisitos y uso

Node.js 22 o superior recomendado.

```bash
npm install            # si hay errores de certificado: npm install --strict-ssl=false
npm test               # pruebas unitarias e híbridas        → data/tests.json
npm run pipeline       # flujo completo de 5 etapas          → data/*.json
npm run dashboard      # http://localhost:3000 (PORT=xxxx para cambiar)
npm run lint
```

`--strict-ssl=false` desactiva la verificación TLS: úselo solo si el comando normal falla. El dashboard carga Chart.js desde CDN, así que los gráficos requieren internet (las tablas no).

Módulos ejecutables por separado:

| Comando | Salida |
|---|---|
| `node src/binary-search/mutationRunner.js` | `data/mutation.json` |
| `node src/metrics/metricsEngine.js` | `data/metrics.json` |
| `node src/orchestrator/combinatorialOrchestrator.js` | `data/orchestrator.json` |
| `node src/pipeline/codelessRunner.js` | `data/codeless.json` |
| `node src/reliability/reliabilityModel.js` | `data/reliability.json` |
| `node src/research/statisticalComparison.js` | `data/statistics.json` |

## Estructura

```
src/
  hybrid-framework/  HybridJasmine.js, hybrid.spec.js, services/
  binary-search/     busquedaBinaria.js, contractValidator.js, mutationRunner.js, spec avanzada
  metrics/           metricsEngine.js, complexity.js, prueba flaky simulada
  orchestrator/      pairwise, riesgo, regresión logística, historial semilla
  pipeline/          run-pipeline.js, codelessRunner.js, steps.json, demoShop.js
  reliability/       reliabilityModel.js
  research/          statistics.js, statisticalComparison.js
  utils/             ejecución de pruebas, E/S, PRNG
dashboard/           index.html, app.js, server.js
data/                resultados JSON
.github/workflows/   testing-pipeline.yml
```

## Parte 1: framework híbrido y búsqueda binaria

**HybridJasmine**
- `IntegrationRegistry` + `describeIntegration`: construye los servicios según sus dependencias antes de cada caso y los libera en orden inverso.
- `createAdvancedSpy`: historial, argumentos, latencia simulada, `returnSequence`, `failOn` / `failRate`.
- `generateTypeBasedTests(fn, { params, returnType })`: casos válidos, de borde e inválidos (se espera `TypeError`). Tipos soportados: `number`, `number[]`, `string`, `boolean`.

**Técnicas sobre búsqueda binaria**
- *Property-based* (fast-check, 100 ejecuciones): índice correcto, `-1` implica ausencia, presentes encontrados, máximo `floor(log2 n)+1` lecturas.
- *Mutation*: mutantes reales en archivos temporales, cada uno en un proceso aislado con timeout de 10 s. `value < target` → `<=` es un mutante equivalente: se cuenta como sobreviviente en el score y se informa aparte.
- *Contract*: precondiciones, postcondiciones e invariantes en `contractValidator.js`. La verificación de orden (O(n)) vive ahí para no romper el O(log n) del algoritmo.

## Métricas

- **Complejidad ciclomática** (McCabe sobre AST): 1 + `if`, bucles, `? :`, `&&`, `||`, `??`, `case`, `catch`. `else` no suma porque no crea un camino adicional.
- **Flakiness**: 10 ejecuciones seguidas; es flaky lo que pasa y falla sin cambios de código.
- **Tiempos**: `performance.now()` por suite y por caso.
- **Cobertura vs. defectos**: cobertura de ramas (c8) frente a mutantes detectados. c8 mide los módulos listados en `.c8rc.json` (no los scripts de orquestación del pipeline).

## Parte 2: orquestador y pipeline

- **Pairwise** voraz: de 1.875 combinaciones a ~30 casos con 100 % de pares.
- **Riesgo**: `RiskScore = P(fallo) × impacto`; las probabilidades e impactos por nivel (`factors.js`) son supuestos.
- **ML**: regresión logística one-hot con descenso de gradiente, 80/20 entrenamiento/prueba; la cola se reordena por `P predicha × impacto`.
- **Codeless**: flujos declarativos en `steps.json` (acciones `request`, `save`, `expectStatus`, `expectJson`, `expectText`, `expectElement`). Valida API y HTML servido, sin navegador real.

| Etapa | WARN | FAIL |
|---|---|---|
| 1. ESLint (reglas estilo SonarQube) | advertencias | errores |
| 2. Unitarias + cobertura + mutación | score < 80, ramas < 80 % o flaky | pruebas fallidas |
| 3. Combinatorias + ML | AUC < 0.65 | pares sin cubrir |
| 4. Codeless | — | algún flujo falla |
| 5. Confiabilidad + estadística | algún módulo no VERDE | error de ejecución |

El proceso termina con código 1 solo si hay FAIL. Con los datos incluidos el resultado esperado es **WARN**: la prueba flaky simulada y módulos con confiabilidad baja activan avisos a propósito.

## Parte 3: estadística y confiabilidad

- Media, varianza muestral, ANOVA de un factor, t de Student (varianza combinada, Bonferroni) y Pearson, con valores p vía beta incompleta. Probados contra valores de tablas.
- Supuestos: muestras independientes, normalidad y homocedasticidad. El ROI se calcula a partir de las horas de mantenimiento, por lo que su correlación es en parte estructural.
- **Confiabilidad**: Musa-Okumoto `μ(t) = (1/θ)·ln(λ0·θ·t + 1)` y Goel-Okumoto `m(t) = a(1 − e^(−bt))`, ajustados por mínimos cuadrados. El híbrido pondera por `1/RMSE²`, aplica un factor de complejidad `1 + 0.25·(CC − media)/media` y un factor de uso operacional. `R(24h) = exp(−fallos esperados)`; VERDE ≥ 0.90, AMARILLO ≥ 0.75, ROJO < 0.75. El factor de complejidad y los umbrales son decisiones de este proyecto, no parte de los modelos originales.

## CI

`.github/workflows/testing-pipeline.yml` ejecuta `npm ci` y `npm run pipeline` en cada push y pull request, y publica los JSON como artefacto.
