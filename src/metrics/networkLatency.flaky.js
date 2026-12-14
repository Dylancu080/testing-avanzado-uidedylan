'use strict';
/**
 * Prueba DELIBERADAMENTE inestable (simulada) para validar el detector de flakiness.
 * No forma parte de `npm test`: la latencia sale de un PRNG sembrado con FLAKY_SEED,
 * de modo que la variabilidad es controlada y reproducible.
 */
const { createRandom } = require('../utils/random');

const random = createRandom(Number(process.env.FLAKY_SEED || 1) * 7919);
const TIMEOUT_MS = 150;

describe('[flaky-simulada] red', () => {
  it('responde antes del timeout (latencia variable 20-180 ms)', () => {
    const latency = 20 + random() * 160;
    expect(latency).toBeLessThanOrEqual(TIMEOUT_MS);
  });
});
