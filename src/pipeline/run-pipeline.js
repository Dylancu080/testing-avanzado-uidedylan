'use strict';
/**
 * Pipeline de extremo a extremo (5 etapas) → data/pipeline.json
 * PASS: cumple los umbrales · WARN: requiere revisión · FAIL: error (código de salida 1).
 */
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { ESLint } = require('eslint');
const { ROOT, writeJson, readJson, round } = require('../utils/io');
const { runCoverage } = require('../utils/runNode');
const { runMutationAnalysis } = require('../binary-search/mutationRunner');
const { buildMetrics } = require('../metrics/metricsEngine');
const { runOrchestrator } = require('../orchestrator/combinatorialOrchestrator');
const { runCodeless } = require('./codelessRunner');
const { runReliability } = require('../reliability/reliabilityModel');
const { runStatistics } = require('../research/statisticalComparison');

const THRESHOLDS = { mutationScore: 80, branchCoverage: 80, auc: 0.65 };
const status = (fail, warn) => {
  if (fail) return 'FAIL';
  return warn ? 'WARN' : 'PASS';
};

async function staticAnalysis() {
  const results = await new ESLint({ cwd: ROOT }).lintFiles(['.']);
  const issues = results.flatMap((r) => r.messages.map((m) => ({
    file: path.relative(ROOT, r.filePath).split(path.sep).join('/'),
    line: m.line, rule: m.ruleId, severity: m.severity === 2 ? 'error' : 'warning', message: m.message,
  })));
  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  writeJson('lint.json', { generatedAt: new Date().toISOString(), filesAnalyzed: results.length, errors, warnings, issues });
  return {
    status: status(errors > 0, warnings > 0),
    metrics: { archivos: results.length, errores: errors, advertencias: warnings },
  };
}

function unitCoverageMutation() {
  // Se borran los reportes previos para que un fallo no deje pasar datos obsoletos.
  fs.rmSync(path.join(ROOT, 'coverage'), { recursive: true, force: true });
  fs.rmSync(path.join(ROOT, 'data', 'tests.json'), { force: true });
  const run = runCoverage();
  const tests = readJson('tests.json');
  if (run.status !== 0 || !tests) throw new Error(`Las pruebas unitarias fallaron (código ${run.status})`);
  const mutation = runMutationAnalysis();
  const metrics = buildMetrics({ refresh: false });
  const coverage = metrics.coverageVsDefects.total;
  return {
    status: status(
      tests.totals.failed > 0,
      mutation.mutationScore < THRESHOLDS.mutationScore
        || coverage.branches < THRESHOLDS.branchCoverage
        || metrics.flaky.flakyCount > 0,
    ),
    metrics: {
      pruebas: `${tests.totals.passed}/${tests.totals.total}`,
      coberturaLineas: coverage.lines,
      coberturaRamas: coverage.branches,
      mutationScore: mutation.mutationScore,
      flakyTests: metrics.flaky.flakyCount,
    },
    notes: metrics.flaky.flakyCount > 0 ? metrics.flaky.tests.map((t) => `Flaky: ${t.name} (${t.failureRate}%)`) : [],
  };
}

function combinatorial() {
  const report = runOrchestrator();
  const { auc, accuracy } = report.model.evaluation;
  return {
    status: status(report.pairCoveragePct < 100, auc < THRESHOLDS.auc),
    metrics: { casos: report.pairwiseCases, coberturaPares: report.pairCoveragePct, auc, accuracy },
  };
}

async function codeless() {
  const report = await runCodeless();
  return {
    status: status(report.failed > 0, false),
    metrics: { flujos: `${report.passed}/${report.totalFlows}`, pasos: report.totalSteps },
  };
}

function reliabilityAndResearch() {
  const reliability = runReliability();
  const statistics = runStatistics();
  const risky = reliability.modules.filter((m) => m.hybrid.release !== 'VERDE');
  return {
    status: status(false, risky.length > 0),
    metrics: {
      ...Object.fromEntries(reliability.modules.map((m) => [m.module, m.hybrid.release])),
      pearsonMantenimientoROI: statistics.correlation.pooled.r,
    },
    notes: risky.map((m) => `${m.module}: R(24h) = ${m.hybrid.reliability24h}`),
  };
}

const STAGES = [
  { id: 'static', name: '1. Análisis estático (ESLint)', run: staticAnalysis },
  { id: 'unit', name: '2. Unitarias + cobertura + mutación', run: unitCoverageMutation },
  { id: 'combinatorial', name: '3. Combinatorias con ML', run: combinatorial },
  { id: 'codeless', name: '4. Automatización codeless', run: codeless },
  { id: 'reliability', name: '5. Confiabilidad predictiva y estadística', run: reliabilityAndResearch },
];

async function runPipeline() {
  const startedAt = performance.now();
  const stages = [];
  for (const stage of STAGES) {
    console.log(`\n▶ ${stage.name}`);
    const start = performance.now();
    let result;
    try {
      result = await stage.run();
    } catch (error) {
      console.error(error);
      result = { status: 'FAIL', metrics: {}, notes: [error.message] };
    }
    const entry = { id: stage.id, name: stage.name, durationMs: round(performance.now() - start), notes: [], ...result };
    stages.push(entry);
    console.log(`  ${entry.status} (${entry.durationMs} ms)`, entry.metrics);
  }

  let overall = 'PASS';
  if (stages.some((s) => s.status === 'WARN')) overall = 'WARN';
  if (stages.some((s) => s.status === 'FAIL')) overall = 'FAIL';
  const report = { generatedAt: new Date().toISOString(), overall, durationMs: round(performance.now() - startedAt), stages };
  writeJson('pipeline.json', report);

  console.log('\n══════════ RESUMEN DEL PIPELINE ══════════');
  console.table(stages.map((s) => ({ etapa: s.name, estado: s.status, ms: s.durationMs })));
  stages.forEach((s) => s.notes.forEach((n) => console.log(`  [${s.status}] ${n}`)));
  console.log(`Resultado global: ${overall} en ${(report.durationMs / 1000).toFixed(1)} s · JSON en data/`);
  return report;
}

if (require.main === module) {
  runPipeline().then((report) => {
    process.exitCode = report.overall === 'FAIL' ? 1 : 0;
  });
}

module.exports = { runPipeline };
