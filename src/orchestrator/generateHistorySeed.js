'use strict';
/**
 * Genera data/history-seed.json: historial SINTÉTICO de ejecuciones con patrones conocidos
 * (incluidas interacciones) para entrenar el predictor.
 */
const { writeJson } = require('../utils/io');
const { createRandom, pick } = require('../utils/random');
const { FACTORS } = require('./factors');

const EFFECTS = {
  'envio=Internacional': 1.4, 'envio=MismoDia': 1.0, 'pago=Cripto': 1.5, 'pago=Transferencia': 0.6,
  'peso=Pesado': 0.9, 'cliente=Invitado': 0.8, 'cliente=Mayorista': 0.5, 'region=Latinoamerica': 0.7,
};

function trueProbability(run) {
  let z = -2.6;
  for (const [factor, level] of Object.entries(run)) z += EFFECTS[`${factor}=${level}`] || 0;
  if (run.pago === 'Cripto' && run.envio === 'Internacional') z += 1.0;
  if (run.peso === 'Pesado' && run.envio === 'MismoDia') z += 1.0;
  return 1 / (1 + Math.exp(-z));
}

function buildHistory(size = 800, seed = 2026) {
  const random = createRandom(seed);
  const runs = Array.from({ length: size }, (_, i) => {
    const run = Object.fromEntries(Object.entries(FACTORS).map(([f, levels]) => [f, pick(random, levels)]));
    return { id: `H-${i + 1}`, ...run, failed: random() < trueProbability(run) ? 1 : 0 };
  });
  return { synthetic: true, seed, description: 'Historial simulado de ejecuciones previas', runs };
}

if (require.main === module) {
  writeJson('history-seed.json', buildHistory());
  console.log('data/history-seed.json generado');
}

module.exports = { buildHistory };
