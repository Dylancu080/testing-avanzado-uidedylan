'use strict';
const {
  musaOkumoto, goelOkumoto, fitMusaOkumoto, fitGoelOkumoto, semaphore, buildReliability,
} = require('./reliabilityModel');

const sample = (fn) => Array.from({ length: 20 }, (_, i) => ({ t: (i + 1) * 10, cumulative: fn((i + 1) * 10) }));

describe('[confiabilidad] modelos', () => {
  it('recupera los parámetros Goel-Okumoto de datos sin ruido', () => {
    const fit = fitGoelOkumoto(sample((t) => goelOkumoto(t, { a: 50, b: 0.02 })));
    expect(fit.a).toBeCloseTo(50, 0);
    expect(fit.b).toBeCloseTo(0.02, 3);
  });

  it('recupera los parámetros Musa-Okumoto de datos sin ruido', () => {
    const fit = fitMusaOkumoto(sample((t) => musaOkumoto(t, { lambda0: 0.5, theta: 0.05 })));
    expect(fit.lambda0).toBeCloseTo(0.5, 2);
    expect(fit.theta).toBeCloseTo(0.05, 3);
  });

  it('asigna semáforo y predice los cuatro módulos', () => {
    expect([semaphore(0.95), semaphore(0.8), semaphore(0.2)]).toEqual(['VERDE', 'AMARILLO', 'ROJO']);
    const { modules } = buildReliability();
    expect(modules.map((m) => m.module)).toEqual(['Auth', 'Checkout', 'BusquedaBinaria', 'Pagos']);
    for (const m of modules) {
      expect(m.hybrid.reliability24h).toBeGreaterThan(0);
      expect(m.hybrid.reliability24h).toBeLessThanOrEqual(1);
      expect(m.hybrid.mtbfHours).toBeGreaterThan(0);
    }
  });
});
