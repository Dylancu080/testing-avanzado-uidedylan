'use strict';
/**
 * Comparación TestCraft vs Jasmine vs Selenium (24 sprints, 6 meses) → data/statistics.json
 *
 * IMPORTANTE: el dataset es SIMULADO con semilla. Las diferencias reflejan los parámetros
 * PROFILES de este archivo; no son evidencia empírica sobre las herramientas. Para un estudio
 * real, reemplace buildDataset() por mediciones propias.
 */
const { writeJson, round } = require('../utils/io');
const { createRandom, gaussian } = require('../utils/random');
const { mean, variance, anova, studentT, pearson } = require('./statistics');

const SPRINTS = 24;
const HOUR_COST = 25; // USD por hora
const DEFECT_VALUE = 55; // USD de beneficio por punto de detección y sprint

// [media, desviación] por sprint. Supuestos del escenario simulado.
const PROFILES = {
  TestCraft: { devHours: [28, 5], maintenanceHours: [14, 3], maintainability: [68, 7], defectDetection: [71, 6], license: 350 },
  Jasmine: { devHours: [40, 6], maintenanceHours: [9, 2], maintainability: [82, 5], defectDetection: [79, 5], license: 0 },
  'Selenium WebDriver': { devHours: [55, 8], maintenanceHours: [18, 4], maintainability: [61, 8], defectDetection: [83, 5], license: 0 },
};

const METRICS = {
  devHours: 'Tiempo de desarrollo (h)',
  maintainability: 'Mantenibilidad (0-100)',
  defectDetection: 'Detección de defectos (%)',
  roi: 'ROI a 6 meses (%)',
};

function buildDataset(seed = 612) {
  const random = createRandom(seed);
  const rows = [];
  for (let sprint = 1; sprint <= SPRINTS; sprint += 1) {
    for (const [tool, profile] of Object.entries(PROFILES)) {
      const sample = ([m, sd], min, max) => round(Math.min(max, Math.max(min, gaussian(random, m, sd))), 1);
      const row = {
        sprint,
        tool,
        devHours: sample(profile.devHours, 5, 120),
        maintenanceHours: sample(profile.maintenanceHours, 1, 60),
        maintainability: sample(profile.maintainability, 0, 100),
        defectDetection: sample(profile.defectDetection, 0, 100),
      };
      // ROI = (beneficio − costo) / costo. El mantenimiento recurrente pesa el triple.
      const cost = HOUR_COST * (row.devHours + 3 * row.maintenanceHours) + profile.license;
      const benefit = DEFECT_VALUE * row.defectDetection * (1 + gaussian(random, 0, 0.08));
      row.roi = round(((benefit - cost) / cost) * 100, 1);
      rows.push(row);
    }
  }
  return rows;
}

const fmtP = (p) => (p < 0.0001 ? '< 0.0001' : p.toFixed(4));

function analyze(dataset) {
  const tools = Object.keys(PROFILES);
  const column = (tool, key) => dataset.filter((r) => r.tool === tool).map((r) => r[key]);
  const pairs = tools.flatMap((a, i) => tools.slice(i + 1).map((b) => [a, b]));

  const descriptive = Object.fromEntries(tools.map((tool) => [tool, Object.fromEntries(
    [...Object.keys(METRICS), 'maintenanceHours'].map((key) => [key, {
      mean: round(mean(column(tool, key))),
      variance: round(variance(column(tool, key))),
      sd: round(Math.sqrt(variance(column(tool, key)))),
    }]),
  )]));

  const hypothesis = Object.entries(METRICS).map(([key, label]) => {
    const test = anova(tools.map((t) => column(t, key)));
    return {
      metric: key,
      label,
      nullHypothesis: 'Las medias de las tres herramientas son iguales',
      anova: {
        F: round(test.F, 3), dfBetween: test.dfBetween, dfWithin: test.dfWithin,
        p: test.p, pText: fmtP(test.p), etaSquared: round(test.etaSquared, 3), rejectH0: test.p < 0.05,
      },
      tTests: pairs.map(([a, b]) => {
        const r = studentT(column(a, key), column(b, key));
        const pAdjusted = Math.min(1, r.p * pairs.length); // Bonferroni
        return {
          pair: `${a} vs ${b}`, t: round(r.t, 3), df: r.df, p: r.p, pText: fmtP(r.p),
          pBonferroni: pAdjusted, significant: pAdjusted < 0.05,
        };
      }),
    };
  });

  const correlate = (rows) => {
    const c = pearson(rows.map((r) => r.maintenanceHours), rows.map((r) => r.roi));
    return { r: round(c.r, 3), rSquared: round(c.rSquared, 3), n: c.n, p: c.p, pText: fmtP(c.p) };
  };

  return {
    descriptive,
    hypothesis,
    correlation: {
      x: 'maintenanceHours',
      y: 'roi',
      pooled: correlate(dataset),
      byTool: Object.fromEntries(tools.map((t) => [t, correlate(dataset.filter((r) => r.tool === t))])),
    },
  };
}

function runStatistics() {
  const dataset = buildDataset();
  const report = {
    generatedAt: new Date().toISOString(),
    synthetic: true,
    disclaimer: 'Datos simulados: los resultados reflejan los supuestos del generador, no mediciones reales.',
    assumptions: [
      'Muestras independientes (un proyecto distinto por observación)',
      'ANOVA y t de Student suponen normalidad y varianzas homogéneas',
      'El ROI se calcula a partir de las horas de mantenimiento, por lo que su correlación es en parte estructural',
    ],
    sprints: SPRINTS,
    metrics: METRICS,
    ...analyze(dataset),
    dataset,
  };
  writeJson('statistics.json', report);
  return report;
}

if (require.main === module) {
  const report = runStatistics();
  console.table(report.hypothesis.map((h) => ({ metric: h.label, F: h.anova.F, p: h.anova.pText, eta2: h.anova.etaSquared })));
  console.log(`Pearson mantenimiento↔ROI: r = ${report.correlation.pooled.r}`);
}

module.exports = { buildDataset, analyze, runStatistics };
