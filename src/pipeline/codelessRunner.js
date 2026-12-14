'use strict';
/**
 * Motor codeless estilo TestCraft → data/codeless.json. Dos fuentes, ninguna requiere programar:
 *   1) casos_sin_codigo.csv: una fila por caso de búsqueda binaria,
 *   2) steps.json: flujos de API y del HTML servido (no abre un navegador real).
 */
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { writeJson, round } = require('../utils/io');
const { createShop } = require('./demoShop');
const { createApp } = require('../../dashboard/server');

const getPath = (object, dotted) => dotted.split('.').reduce((o, key) => o?.[key], object);

/** Sustituye {{variable}} en cualquier cadena de la estructura. */
function interpolate(value, variables) {
  return JSON.parse(JSON.stringify(value).replace(/\{\{(\w+)\}\}/g, (_, name) => variables[name] ?? ''));
}

function check(condition, message) {
  if (!condition) throw new Error(message);
}

/** Catálogo de acciones disponibles para quien escribe el JSON. */
const ACTIONS = {
  async request(step, context) {
    const response = await fetch(context.baseUrl + step.path, {
      method: step.method,
      headers: { 'content-type': 'application/json', ...step.headers },
      body: step.body ? JSON.stringify(step.body) : undefined,
      signal: AbortSignal.timeout(5000),
    });
    context.status = response.status;
    context.text = await response.text();
    try {
      context.json = JSON.parse(context.text);
    } catch {
      context.json = null;
    }
  },
  expectStatus: (step, c) => check(c.status === step.value, `estado ${c.status}, se esperaba ${step.value}`),
  expectText: (step, c) => check(c.text.includes(step.value), `no aparece el texto "${step.value}"`),
  expectElement: (step, c) => check(c.text.includes(`id="${step.id}"`), `falta el elemento #${step.id}`),
  expectJson: (step, c) => check(
    getPath(c.json, step.path) === step.equals,
    `${step.path} = ${JSON.stringify(getPath(c.json, step.path))}, se esperaba ${JSON.stringify(step.equals)}`,
  ),
  save: (step, c) => { c.variables[step.as] = getPath(c.json, step.from); },
};

async function runFlow(flow, baseUrl) {
  const context = { baseUrl, variables: {} };
  const startedAt = performance.now();
  const steps = [];
  let failed = false;
  for (const rawStep of flow.steps) {
    if (failed) {
      steps.push({ action: rawStep.action, status: 'SKIPPED' });
      continue;
    }
    try {
      const action = ACTIONS[rawStep.action];
      check(action, `acción desconocida: ${rawStep.action}`);
      await action(interpolate(rawStep, context.variables), context);
      steps.push({ action: rawStep.action, status: 'PASS' });
    } catch (error) {
      failed = true;
      steps.push({ action: rawStep.action, status: 'FAIL', error: error.message });
    }
  }
  return { name: flow.name, status: failed ? 'FAIL' : 'PASS', durationMs: round(performance.now() - startedAt), steps };
}

const listen = (app) => new Promise((resolve, reject) => {
  const server = app.listen(0, '127.0.0.1', (error) => (error ? reject(error) : resolve(server)));
});

/** Carga la función de p1s2 sin registrar sus pruebas (fuera de Jasmine no existe `describe`). */
function loadBinarySearch() {
  globalThis.describe ??= () => {}; // sustituto vacío: aquí solo interesa la función
  return require('../../p1s2_busqueda_avanzada.spec.js').busquedaBinaria;
}

/** Ejecuta cada fila de la tabla `descripcion;lista;valor;esperado`. */
function runTable(csvFile = path.join(__dirname, '..', '..', 'casos_sin_codigo.csv')) {
  const search = loadBinarySearch(); // función bajo prueba
  const rows = fs.readFileSync(csvFile, 'utf8').split(/\r?\n/).slice(1).filter((l) => l.trim()); // sin encabezado
  return rows.map((row) => {
    const [description, list, value, expected] = row.split(';'); // columnas separadas por ;
    const numbers = list.trim() ? list.trim().split(/\s+/).map(Number) : []; // "1 3 5" → [1, 3, 5]
    const startedAt = performance.now();
    let step;
    try {
      const actual = search(numbers, Number(value)); // ejecuta el caso
      check(actual === Number(expected), `devolvió ${actual}, se esperaba ${expected}`);
      step = { action: 'buscar', status: 'PASS' };
    } catch (error) {
      step = { action: 'buscar', status: 'FAIL', error: error.message };
    }
    return { name: `CSV: ${description}`, status: step.status, durationMs: round(performance.now() - startedAt, 3), steps: [step] };
  });
}

async function runCodeless(definitionFile = path.join(__dirname, 'steps.json')) {
  const { flows } = JSON.parse(fs.readFileSync(definitionFile, 'utf8'));
  const servers = { shop: await listen(createShop()), dashboard: await listen(createApp()) };
  const results = runTable(); // primero la tabla CSV
  try {
    for (const flow of flows) {
      results.push(await runFlow(flow, `http://127.0.0.1:${servers[flow.target].address().port}`));
    }
  } finally {
    Object.values(servers).forEach((s) => s.close());
  }

  const passed = results.filter((r) => r.status === 'PASS').length;
  const report = {
    generatedAt: new Date().toISOString(),
    totalFlows: results.length,
    passed,
    failed: results.length - passed,
    totalSteps: results.reduce((sum, r) => sum + r.steps.length, 0),
    flows: results,
  };
  writeJson('codeless.json', report);
  return report;
}

if (require.main === module) {
  runCodeless().then((report) => {
    console.table(report.flows.map(({ name, status, durationMs }) => ({ name, status, durationMs })));
    process.exitCode = report.failed ? 1 : 0;
  });
}

module.exports = { runCodeless, runTable };
