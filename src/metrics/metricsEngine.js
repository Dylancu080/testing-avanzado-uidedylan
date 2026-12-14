'use strict';
/**
 * Métricas avanzadas → data/metrics.json
 *   1) complejidad ciclomática por módulo y por prueba,
 *   2) flaky tests (10 ejecuciones seguidas),
 *   3) tiempos por suite y por caso,
 *   4) cobertura de ramas frente a mutantes detectados.
 */
const fs = require('node:fs');
const path = require('node:path');
const { ROOT, DATA_DIR, writeJson, readJson, round } = require('../utils/io');
const { runNode, runCoverage } = require('../utils/runNode');
const { analyzeTests, analyzeFile, listJsFiles } = require('./complexity');
const { runMutationAnalysis } = require('../binary-search/mutationRunner');

const SRC = path.join(ROOT, 'src');
const RUNS = 10;
const relative = (file) => path.relative(ROOT, file).split(path.sep).join('/');

function complexityReport() {
  const files = listJsFiles(SRC);
  const modules = files
    .filter((f) => !/\.(spec|flaky)\.js$/.test(f))
    .map((f) => ({ file: relative(f), ...analyzeFile(f) }))
    .sort((a, b) => b.complexity - a.complexity);
  const tests = files
    .filter((f) => /\.spec\.js$/.test(f))
    .flatMap((f) => analyzeTests(fs.readFileSync(f, 'utf8')).map((t) => ({ file: relative(f), ...t })))
    .sort((a, b) => b.complexity - a.complexity);
  return { modules, tests };
}

function average(values) {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** Ejecuta la suite `runs` veces y marca como flaky lo que pasa y falla sin cambios de código. */
function flakyAnalysis(runs = RUNS) {
  const history = new Map();
  const suiteTimes = new Map();
  const runSummaries = [];

  for (let run = 1; run <= runs; run += 1) {
    const output = path.join(DATA_DIR, '.tmp', `run-${run}.json`);
    runNode([path.join('src', 'utils', 'runTests.js')], {
      env: {
        TEST_SPECS: '**/*.spec.js,metrics/**/*.flaky.js', TEST_OUTPUT: output, TEST_QUIET: '1',
        FLAKY_SEED: String(run), NODE_V8_COVERAGE: '',
      },
    });
    const report = JSON.parse(fs.readFileSync(output, 'utf8'));
    runSummaries.push({ run, ...report.totals, durationMs: report.durationMs });
    for (const c of report.cases) {
      if (!history.has(c.name)) history.set(c.name, { statuses: [], times: [] });
      history.get(c.name).statuses.push(c.status);
      history.get(c.name).times.push(c.durationMs);
    }
    for (const s of report.suites) {
      if (!suiteTimes.has(s.name)) suiteTimes.set(s.name, []);
      suiteTimes.get(s.name).push(s.durationMs);
    }
  }
  fs.rmSync(path.join(DATA_DIR, '.tmp'), { recursive: true, force: true });

  const cases = [...history].map(([name, { statuses, times }]) => {
    const failures = statuses.filter((s) => s === 'failed').length;
    return {
      name,
      failures,
      failureRate: round((failures / statuses.length) * 100),
      flaky: failures > 0 && failures < statuses.length,
      avgMs: round(average(times), 3),
      maxMs: round(Math.max(...times), 3),
    };
  });
  const flakyTests = cases.filter((c) => c.flaky);

  return {
    flaky: {
      runs,
      totalTests: cases.length,
      flakyCount: flakyTests.length,
      flakinessRate: round((flakyTests.length / cases.length) * 100),
      tests: flakyTests.map(({ name, failures, failureRate }) => ({ name, failures, failureRate })),
      history: runSummaries,
      note: 'La prueba [flaky-simulada] es artificial y existe para validar el detector.',
    },
    timing: {
      suites: [...suiteTimes].map(([name, t]) => ({ name, avgMs: round(average(t), 3), maxMs: round(Math.max(...t), 3) }))
        .sort((a, b) => b.avgMs - a.avgMs),
      cases: cases.map(({ name, avgMs, maxMs }) => ({ name, avgMs, maxMs })).sort((a, b) => b.avgMs - a.avgMs),
      avgRunMs: round(average(runSummaries.map((r) => r.durationMs))),
    },
  };
}

/** `refresh` regenera cobertura y mutación para no cruzar datos obsoletos. */
function readCoverage(refresh) {
  const file = path.join(ROOT, 'coverage', 'coverage-summary.json');
  if (refresh || !fs.existsSync(file)) runCoverage({ stdio: 'pipe' });
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function coverageVsDefects(refresh) {
  const coverage = readCoverage(refresh);
  const mutation = (!refresh && readJson('mutation.json')) || runMutationAnalysis();
  const modules = Object.entries(coverage)
    .filter(([key]) => key !== 'total')
    .map(([file, c]) => ({ file: relative(file), lines: c.lines.pct, branches: c.branches.pct, functions: c.functions.pct }));
  const target = modules.find((m) => m.file === mutation.target);
  return {
    total: { lines: coverage.total.lines.pct, branches: coverage.total.branches.pct },
    modules,
    target: {
      file: mutation.target,
      branchCoverage: target ? target.branches : null,
      defectsSeeded: mutation.total,
      defectsDetected: mutation.killed,
      defectDetection: mutation.mutationScore,
      // Puntos de detección obtenidos por cada punto de cobertura de ramas.
      detectionEfficiency: target ? round(mutation.mutationScore / target.branches, 3) : null,
    },
  };
}

/** El pipeline pasa refresh=false porque acaba de generar ambos insumos. */
function buildMetrics({ refresh = true } = {}) {
  const { flaky, timing } = flakyAnalysis();
  const report = {
    generatedAt: new Date().toISOString(),
    complexity: complexityReport(),
    flaky,
    timing,
    coverageVsDefects: coverageVsDefects(refresh),
  };
  writeJson('metrics.json', report);
  return report;
}

if (require.main === module) {
  const { flaky, coverageVsDefects: cvd } = buildMetrics();
  console.log(`Flakiness: ${flaky.flakinessRate}% (${flaky.flakyCount}/${flaky.totalTests})`);
  console.log(`Ramas: ${cvd.total.branches}%  Mutantes detectados: ${cvd.target.defectDetection}%`);
}

module.exports = { buildMetrics };
