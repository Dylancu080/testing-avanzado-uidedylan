'use strict';
/**
 * Orquestador combinatorio → data/orchestrator.json
 *   1) matriz pairwise (algoritmo voraz), 2) RiskScore = probabilidad × impacto,
 *   3) regresión logística entrenada con el historial para re-priorizar la cola.
 */
const { writeJson, readJson, round } = require('../utils/io');
const { createRandom, pick } = require('../utils/random');
const { PROFILE, FACTORS } = require('./factors');
const { createEncoder, train, predict, logLoss, auc } = require('./mlPredictor');
const { buildHistory } = require('./generateHistorySeed');

const pairKey = (f1, v1, f2, v2) => `${f1}=${v1}|${f2}=${v2}`;

/** Todos los pares (factor, valor) que la suite debe cubrir. */
function allPairs(factors) {
  const names = Object.keys(factors);
  const pairs = new Map();
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      for (const a of factors[names[i]]) {
        for (const b of factors[names[j]]) {
          pairs.set(pairKey(names[i], a, names[j], b), [[names[i], a], [names[j], b]]);
        }
      }
    }
  }
  return pairs;
}

function pairsOfCase(testCase, names) {
  const keys = [];
  for (let i = 0; i < names.length; i += 1) {
    for (let j = i + 1; j < names.length; j += 1) {
      keys.push(pairKey(names[i], testCase[names[i]], names[j], testCase[names[j]]));
    }
  }
  return keys;
}

/** Construye un candidato que parte de un par sin cubrir y completa el resto de forma voraz. */
function buildCandidate(factors, uncovered, random) {
  const names = Object.keys(factors);
  const seedPair = uncovered.get(pick(random, [...uncovered.keys()]));
  const testCase = Object.fromEntries(seedPair);
  const pending = names.filter((n) => !(n in testCase)).sort(() => random() - 0.5);
  for (const factor of pending) {
    let best = [];
    let bestGain = -1;
    for (const level of factors[factor]) {
      const gain = Object.entries(testCase).filter(([other, value]) => {
        const [a, b] = names.indexOf(factor) < names.indexOf(other)
          ? [[factor, level], [other, value]] : [[other, value], [factor, level]];
        return uncovered.has(pairKey(...a, ...b));
      }).length;
      if (gain > bestGain) { best = [level]; bestGain = gain; } else if (gain === bestGain) best.push(level);
    }
    testCase[factor] = pick(random, best);
  }
  return Object.fromEntries(names.map((n) => [n, testCase[n]]));
}

function generatePairwise(factors, { seed = 7, candidates = 60 } = {}) {
  const random = createRandom(seed);
  const names = Object.keys(factors);
  const uncovered = allPairs(factors);
  const cases = [];
  while (uncovered.size > 0) {
    let best;
    let bestGain = 0;
    for (let i = 0; i < candidates; i += 1) {
      const candidate = buildCandidate(factors, uncovered, random);
      const gain = pairsOfCase(candidate, names).filter((k) => uncovered.has(k)).length;
      if (gain > bestGain) { best = candidate; bestGain = gain; }
    }
    pairsOfCase(best, names).forEach((k) => uncovered.delete(k));
    cases.push(best);
  }
  return cases;
}

/** Probabilidad previa: al menos un factor falla. Impacto: media de los impactos de sus niveles. */
function riskOf(testCase) {
  const entries = Object.entries(testCase).map(([factor, level]) => PROFILE[factor][level]);
  const probability = 1 - entries.reduce((acc, [p]) => acc * (1 - p), 1);
  const impact = entries.reduce((acc, [, i]) => acc + i, 0) / entries.length;
  return { probability: round(probability, 4), impact: round(impact), riskScore: round(probability * impact, 4) };
}

function trainFromHistory(history) {
  const encoder = createEncoder(FACTORS);
  const X = history.runs.map(encoder.encode);
  const y = history.runs.map((r) => r.failed);
  const split = Math.floor(X.length * 0.8);
  const model = train(X.slice(0, split), y.slice(0, split));
  const testY = y.slice(split);
  const probabilities = X.slice(split).map((x) => predict(model, x));
  const baseRate = y.slice(0, split).reduce((a, b) => a + b, 0) / split;

  return {
    model,
    encoder,
    evaluation: {
      trainSize: split,
      testSize: testY.length,
      accuracy: round(probabilities.filter((p, i) => (p >= 0.5 ? 1 : 0) === testY[i]).length / testY.length, 3),
      majorityBaselineAccuracy: round(testY.filter((v) => v === (baseRate >= 0.5 ? 1 : 0)).length / testY.length, 3),
      auc: round(auc(probabilities, testY), 3),
      logLoss: round(logLoss(probabilities, testY), 3),
      baselineLogLoss: round(logLoss(testY.map(() => baseRate), testY), 3),
    },
  };
}

function orchestrate(history) {
  const pairwise = generatePairwise(FACTORS);
  const { model, encoder, evaluation } = trainFromHistory(history);

  const cases = pairwise.map((factors, i) => ({ id: `PW-${String(i + 1).padStart(2, '0')}`, factors, ...riskOf(factors) }));
  [...cases].sort((a, b) => b.riskScore - a.riskScore).forEach((c, i) => { c.staticRank = i + 1; });
  cases.forEach((c) => {
    c.predictedFailure = round(predict(model, encoder.encode(c.factors)), 4);
    c.mlRiskScore = round(c.predictedFailure * c.impact, 4);
  });
  cases.sort((a, b) => b.mlRiskScore - a.mlRiskScore);
  cases.forEach((c, i) => { c.priority = i + 1; });

  const covered = new Set(pairwise.flatMap((c) => pairsOfCase(c, Object.keys(FACTORS))));
  const exhaustive = Object.values(FACTORS).reduce((acc, levels) => acc * levels.length, 1);
  const totalPairs = allPairs(FACTORS).size;

  return {
    generatedAt: new Date().toISOString(),
    factors: FACTORS,
    exhaustiveCombinations: exhaustive,
    pairwiseCases: cases.length,
    reductionPct: round((1 - cases.length / exhaustive) * 100),
    totalPairs,
    pairCoveragePct: round((covered.size / totalPairs) * 100),
    model: {
      type: 'Regresión logística (descenso de gradiente, L2)',
      evaluation,
      lossCurve: model.lossCurve.map((p) => ({ epoch: p.epoch, loss: round(p.loss, 4) })),
      topWeights: encoder.columns.map((feature, i) => ({ feature, weight: round(model.weights[i], 3) }))
        .sort((a, b) => b.weight - a.weight).slice(0, 8),
    },
    dataSource: 'data/history-seed.json (sintético)',
    queue: cases,
  };
}

function runOrchestrator() {
  let history = readJson('history-seed.json');
  if (!history) {
    history = buildHistory();
    writeJson('history-seed.json', history);
  }
  const report = orchestrate(history);
  writeJson('orchestrator.json', report);
  return report;
}

if (require.main === module) {
  const report = runOrchestrator();
  console.log(`${report.exhaustiveCombinations} combinaciones → ${report.pairwiseCases} casos (pares ${report.pairCoveragePct}%)`);
  console.table(report.queue.slice(0, 10).map((c) => ({ prio: c.priority, id: c.id, ...c.factors, p: c.predictedFailure, score: c.mlRiskScore })));
}

module.exports = { allPairs, pairsOfCase, generatePairwise, riskOf, orchestrate, runOrchestrator };
