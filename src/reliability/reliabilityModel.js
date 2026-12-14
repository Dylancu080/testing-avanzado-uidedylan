'use strict';
/**
 * Modelo de confiabilidad por módulo → data/reliability.json
 *   Logarítmico (Musa-Okumoto):  μ(t) = (1/θ) ln(λ0·θ·t + 1)
 *   NHPP (Goel-Okumoto):         m(t) = a (1 − e^(−b·t))
 *   Híbrido: promedio ponderado por 1/RMSE², corregido por complejidad y perfil operacional.
 * El historial de fallos es SINTÉTICO.
 */
const path = require('node:path');
const { ROOT, writeJson, round } = require('../utils/io');
const { createRandom } = require('../utils/random');
const { analyzeFile } = require('../metrics/complexity');

const WEEKS = 20;
const HOURS_PER_WEEK = 10;
const HORIZON_HOURS = 24;
const COMPLEXITY_ALPHA = 0.25; // sensibilidad a la complejidad (supuesto del modelo)

const MODULES = [
  { name: 'Auth', file: 'src/hybrid-framework/services/AuthService.js', usage: 0.3, a: 26, b: 0.016 },
  { name: 'Checkout', file: 'src/hybrid-framework/services/CheckoutService.js', usage: 0.35, a: 48, b: 0.011 },
  { name: 'BusquedaBinaria', file: 'src/binary-search/busquedaBinaria.js', usage: 0.15, a: 14, b: 0.03 },
  { name: 'Pagos', file: 'src/hybrid-framework/services/PaymentGateway.js', usage: 0.2, a: 36, b: 0.008 },
];

const musaOkumoto = (t, { lambda0, theta }) => Math.log(lambda0 * theta * t + 1) / theta;
const goelOkumoto = (t, { a, b }) => a * (1 - Math.exp(-b * t));
const musaIntensity = (t, { lambda0, theta }) => lambda0 / (lambda0 * theta * t + 1);
const goelIntensity = (t, { a, b }) => a * b * Math.exp(-b * t);

const rmse = (data, fn) => Math.sqrt(data.reduce((s, d) => s + (d.cumulative - fn(d.t)) ** 2, 0) / data.length);

/** Malla logarítmica para un parámetro no lineal; el otro se resuelve por mínimos cuadrados. */
function fitByGrid(data, basis, min, max) {
  let best = { sse: Infinity };
  const steps = 2000;
  for (let i = 0; i <= steps; i += 1) {
    const x = min * (max / min) ** (i / steps);
    const g = data.map((d) => basis(d.t, x));
    const scale = data.reduce((s, d, j) => s + d.cumulative * g[j], 0) / g.reduce((s, v) => s + v * v, 0);
    const sse = data.reduce((s, d, j) => s + (d.cumulative - scale * g[j]) ** 2, 0);
    if (sse < best.sse) best = { sse, x, scale };
  }
  return best;
}

function fitGoelOkumoto(data) {
  const { x: b, scale: a } = fitByGrid(data, (t, k) => 1 - Math.exp(-k * t), 1e-4, 1);
  return { a, b };
}

function fitMusaOkumoto(data) {
  // Con k = λ0·θ se tiene μ(t) = (1/θ)·ln(k·t + 1).
  const { x: k, scale } = fitByGrid(data, (t, v) => Math.log(v * t + 1), 1e-5, 10);
  return { theta: 1 / scale, lambda0: k * scale };
}

/** Muestrea un proceso de Poisson no homogéneo con media acumulada Goel-Okumoto. */
function simulateHistory({ a, b }, seed) {
  const random = createRandom(seed);
  const poisson = (mean) => {
    const limit = Math.exp(-mean);
    let k = 0;
    for (let p = random(); p > limit; p *= random()) k += 1;
    return k;
  };
  let cumulative = 0;
  return Array.from({ length: WEEKS }, (_, i) => {
    const t = (i + 1) * HOURS_PER_WEEK;
    const failures = poisson(goelOkumoto(t, { a, b }) - goelOkumoto(t - HOURS_PER_WEEK, { a, b }));
    cumulative += failures;
    return { week: i + 1, t, failures, cumulative };
  });
}

function semaphore(reliability) {
  if (reliability >= 0.9) return 'VERDE';
  return reliability >= 0.75 ? 'AMARILLO' : 'ROJO';
}

/** Error relativo al predecir las últimas 4 semanas habiendo ajustado sin ellas. */
function backtest(data) {
  const train = data.slice(0, -4);
  const go = fitGoelOkumoto(train);
  const mo = fitMusaOkumoto(train);
  const last = data[data.length - 1];
  const error = (predicted) => round((Math.abs(predicted - last.cumulative) / last.cumulative) * 100);
  return { holdoutWeeks: 4, logarithmicErrorPct: error(musaOkumoto(last.t, mo)), nhppErrorPct: error(goelOkumoto(last.t, go)) };
}

function analyzeModule(module, complexity, meanComplexity, seed) {
  const data = simulateHistory(module, seed);
  const mo = fitMusaOkumoto(data);
  const go = fitGoelOkumoto(data);
  const errors = { mo: rmse(data, (t) => musaOkumoto(t, mo)), go: rmse(data, (t) => goelOkumoto(t, go)) };
  const inverse = { mo: 1 / (errors.mo ** 2 + 1e-6), go: 1 / (errors.go ** 2 + 1e-6) };
  const wMo = inverse.mo / (inverse.mo + inverse.go);
  const wGo = 1 - wMo;

  const complexityFactor = 1 + COMPLEXITY_ALPHA * ((complexity - meanComplexity) / meanComplexity);
  const usageFactor = module.usage * MODULES.length; // 1 = uso promedio
  const T = WEEKS * HOURS_PER_WEEK;

  // Fallos esperados durante `hours` horas de operación.
  const expectedIn = (hours) => {
    const end = T + hours * usageFactor;
    const logarithmic = musaOkumoto(end, mo) - musaOkumoto(T, mo);
    const nhpp = goelOkumoto(end, go) - goelOkumoto(T, go);
    return (wMo * logarithmic + wGo * nhpp) * complexityFactor;
  };

  const intensity = (wMo * musaIntensity(T, mo) + wGo * goelIntensity(T, go)) * complexityFactor * usageFactor;
  const reliability = Math.exp(-expectedIn(HORIZON_HOURS));

  const curve = [];
  for (let t = HOURS_PER_WEEK; t <= T + 100; t += HOURS_PER_WEEK) {
    curve.push({
      t,
      observed: data.find((d) => d.t === t)?.cumulative ?? null,
      logarithmic: round(musaOkumoto(t, mo), 3),
      nhpp: round(goelOkumoto(t, go), 3),
    });
  }

  return {
    module: module.name,
    file: module.file,
    cyclomaticComplexity: complexity,
    usageWeight: module.usage,
    observedFailures: data[data.length - 1].cumulative,
    logarithmic: { lambda0: round(mo.lambda0, 4), theta: round(mo.theta, 4), rmse: round(errors.mo, 3) },
    nhpp: { a: round(go.a, 3), b: round(go.b, 5), rmse: round(errors.go, 3) },
    hybrid: {
      weightLogarithmic: round(wMo, 3),
      weightNhpp: round(wGo, 3),
      complexityFactor: round(complexityFactor, 3),
      residualFailuresNhpp: round(Math.max(0, go.a - goelOkumoto(T, go)) * complexityFactor, 2),
      expectedFailuresNext100h: round(expectedIn(100), 2),
      mtbfHours: round(1 / intensity, 1),
      reliability24h: round(reliability, 4),
      release: semaphore(reliability),
    },
    backtest: backtest(data),
    curve,
  };
}

function buildReliability() {
  const complexities = MODULES.map((m) => analyzeFile(path.join(ROOT, m.file)).complexity);
  const mean = complexities.reduce((a, b) => a + b, 0) / complexities.length;
  return {
    generatedAt: new Date().toISOString(),
    dataSource: 'Historial de fallos SINTÉTICO (proceso de Poisson no homogéneo con semilla)',
    testingHours: WEEKS * HOURS_PER_WEEK,
    horizonHours: HORIZON_HOURS,
    thresholds: { VERDE: 'R(24h) ≥ 0.90', AMARILLO: 'R(24h) ≥ 0.75', ROJO: 'R(24h) < 0.75' },
    modules: MODULES.map((m, i) => analyzeModule(m, complexities[i], mean, 100 + i)),
  };
}

function runReliability() {
  const report = buildReliability();
  writeJson('reliability.json', report);
  return report;
}

if (require.main === module) {
  console.table(runReliability().modules.map((m) => ({ module: m.module, CC: m.cyclomaticComplexity, ...m.hybrid })));
}

module.exports = {
  musaOkumoto, goelOkumoto, fitMusaOkumoto, fitGoelOkumoto, semaphore, buildReliability, runReliability,
};
