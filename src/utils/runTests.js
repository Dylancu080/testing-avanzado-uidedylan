'use strict';
/**
 * Ejecutor programático de Jasmine que además genera un reporte JSON.
 * Variables de entorno:
 *   TEST_SPECS   rutas o patrones desde la raíz, separados por coma (por defecto los de jasmine.json)
 *   TEST_OUTPUT  nombre o ruta del JSON ('none' para no escribir; por defecto data/tests.json)
 *   TEST_QUIET   '1' silencia la salida en consola
 *   TEST_STOP    '1' detiene la suite en el primer fallo
 */
const { performance } = require('node:perf_hooks');
const Jasmine = require('jasmine');
const { ROOT, writeJson, round } = require('./io');
const evidence = require('./evidence');

async function runTests({ specs, quiet = false, stopOnFailure = false } = {}) {
  const jasmine = new Jasmine({ projectBaseDir: ROOT });
  jasmine.loadConfig({
    spec_dir: '.',
    spec_files: specs && specs.length ? specs : require('../../jasmine.json').spec_files,
    env: { random: false, stopOnSpecFailure: stopOnFailure },
  });
  jasmine.exitOnCompletion = false;

  const cases = [];
  const suites = [];
  const starts = new Map();
  const collector = {
    suiteStarted: (s) => starts.set(s.id, performance.now()),
    specStarted: (s) => starts.set(s.id, performance.now()),
    specDone: (result) => {
      cases.push({
        name: result.fullName,
        status: result.status,
        durationMs: round(performance.now() - starts.get(result.id), 3),
        failures: result.failedExpectations.map((f) => f.message),
      });
    },
    suiteDone: (result) => {
      suites.push({ name: result.fullName, durationMs: round(performance.now() - starts.get(result.id), 3) });
    },
  };

  if (quiet) jasmine.env.clearReporters();
  else jasmine.configureDefaultReporter({ showColors: true });
  jasmine.addReporter(collector);

  const startedAt = performance.now();
  const done = await jasmine.execute();
  const count = (status) => cases.filter((c) => c.status === status).length;

  return {
    generatedAt: new Date().toISOString(),
    overallStatus: done.overallStatus,
    totals: { total: cases.length, passed: count('passed'), failed: count('failed') },
    durationMs: round(performance.now() - startedAt),
    suites,
    cases,
    evidence: evidence.all(),
  };
}

if (require.main === module) {
  const { TEST_SPECS, TEST_OUTPUT, TEST_QUIET, TEST_STOP } = process.env;
  runTests({
    specs: TEST_SPECS ? TEST_SPECS.split(',') : undefined,
    quiet: TEST_QUIET === '1',
    stopOnFailure: TEST_STOP === '1',
  })
    .then((report) => {
      if (TEST_OUTPUT !== 'none') writeJson(TEST_OUTPUT || 'tests.json', report);
      process.exitCode = report.overallStatus === 'passed' ? 0 : 1;
    })
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}

module.exports = { runTests };
