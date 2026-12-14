'use strict';
/** Lanza procesos Node hijos de forma portable (sin depender de los .cmd de Windows). */
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const { ROOT } = require('./io');

function runNode(args, { env = {}, timeout = 120000, stdio = 'pipe' } = {}) {
  return spawnSync(process.execPath, args, {
    cwd: ROOT, env: { ...process.env, ...env }, timeout, stdio, encoding: 'utf8',
  });
}

/** Ejecuta las pruebas bajo c8 y genera coverage/coverage-summary.json. */
function runCoverage({ stdio = 'inherit' } = {}) {
  const c8 = path.join(ROOT, 'node_modules', 'c8', 'bin', 'c8.js');
  return runNode([c8, process.execPath, path.join('src', 'utils', 'runTests.js')], { stdio });
}

module.exports = { runNode, runCoverage };
