'use strict';
const { allPairs, pairsOfCase, generatePairwise, orchestrate } = require('./combinatorialOrchestrator');
const { train, predict, auc } = require('./mlPredictor');
const { buildHistory } = require('./generateHistorySeed');
const { FACTORS } = require('./factors');

describe('[orquestador] pairwise y ML', () => {
  it('cubre el 100% de los pares con muchos menos casos que la combinatoria total', () => {
    const cases = generatePairwise(FACTORS);
    const covered = new Set(cases.flatMap((c) => pairsOfCase(c, Object.keys(FACTORS))));
    expect(covered.size).toBe(allPairs(FACTORS).size);
    expect(cases.length).toBeGreaterThanOrEqual(25); // cota inferior: 5 × 5
    expect(cases.length).toBeLessThanOrEqual(40);
  });

  it('la regresión logística aprende una señal simple', () => {
    const X = [[1, 0], [1, 0], [0, 1], [0, 1]];
    const model = train(X, [1, 1, 0, 0], { epochs: 200 });
    expect(predict(model, [1, 0])).toBeGreaterThan(0.8);
    expect(predict(model, [0, 1])).toBeLessThan(0.2);
    expect(auc([0.9, 0.1], [1, 0])).toBe(1);
    expect(auc([0.5, 0.5], [1, 0])).toBe(0.5);
    expect(auc([0.5], [1])).toBe(0.5);
  });

  it('ordena la cola de mayor a menor riesgo predicho', () => {
    const report = orchestrate(buildHistory());
    const scores = report.queue.map((c) => c.mlRiskScore);
    expect(scores).toEqual([...scores].sort((a, b) => b - a));
    expect(report.exhaustiveCombinations).toBe(1875);
    expect(report.model.evaluation.auc).toBeGreaterThan(0.6);
  });
});
