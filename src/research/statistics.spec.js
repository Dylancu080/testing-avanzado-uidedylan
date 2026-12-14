'use strict';
const { variance, tPValue, fPValue, anova, studentT, pearson } = require('./statistics');
const { buildDataset, analyze } = require('./statisticalComparison');

describe('[estadística] contra valores de tablas', () => {
  it('varianza muestral', () => {
    expect(variance([2, 4, 4, 4, 5, 5, 7, 9])).toBeCloseTo(32 / 7, 10);
  });

  it('valores críticos de t y F al 5%', () => {
    expect(tPValue(2.086, 20)).toBeCloseTo(0.05, 3);
    expect(tPValue(0, 10)).toBeCloseTo(1, 10);
    expect(fPValue(4.2565, 2, 9)).toBeCloseTo(0.05, 3);
  });

  it('ANOVA, t y Pearson en casos calculables a mano', () => {
    const test = anova([[1, 2, 3], [2, 3, 4], [5, 6, 7]]);
    expect(test.F).toBeCloseTo(13, 10);
    const t = studentT([1, 2, 3], [4, 5, 6]);
    expect(t.t).toBeCloseTo(-3.6742, 3);
    expect(t.df).toBe(4);
    expect(pearson([1, 2, 3], [2, 4, 6]).r).toBeCloseTo(1, 10);
    expect(pearson([1, 2, 3], [6, 4, 2]).r).toBeCloseTo(-1, 10);
  });

  it('analiza 24 sprints por herramienta', () => {
    const dataset = buildDataset();
    expect(dataset.length).toBe(72);
    const report = analyze(dataset);
    expect(report.hypothesis.length).toBe(4);
    expect(Object.keys(report.descriptive).length).toBe(3);
    expect(Math.abs(report.correlation.pooled.r)).toBeLessThanOrEqual(1);
  });
});
