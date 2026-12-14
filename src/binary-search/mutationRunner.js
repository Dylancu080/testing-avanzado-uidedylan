'use strict';
/**
 * Motor propio de mutation testing: crea mutantes reales de la función busquedaBinaria de
 * p1s2_busqueda_avanzada.spec.js, ejecuta su suite contra cada uno y calcula el Mutation Score.
 */
const fs = require('node:fs');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { ROOT, writeJson, round } = require('../utils/io');
const { runNode } = require('../utils/runNode');

const TARGET = 'p1s2_busqueda_avanzada.spec.js';
const SOURCE = path.join(ROOT, TARGET);
const WORK_DIR = path.join(ROOT, '.mutants'); // copias temporales de cada mutante
const END_MARK = 'Stryker disable all'; // todo lo posterior son pruebas y no se muta
const TIMEOUT_MS = 10000; // un mutante con bucle infinito se considera detectado

const OPERATORS = [
  { id: 'LE_TO_LT', pattern: /<=/g, replacement: '<' },
  { id: 'LT_TO_LE', pattern: /(?<![<=])<(?![<=])/g, replacement: '<=' },
  { id: 'PLUS1_TO_MINUS1', pattern: /\+ 1\b/g, replacement: '- 1' },
  { id: 'MINUS1_TO_PLUS1', pattern: /(?<=\S )- 1\b/g, replacement: '+ 1' },
  { id: 'EQ_TO_NEQ', pattern: /===/g, replacement: '!==' },
  { id: 'NEQ_TO_EQ', pattern: /!==/g, replacement: '===' },
  { id: 'OR_TO_AND', pattern: /\|\|/g, replacement: '&&' },
  { id: 'RETURN_NEG1_TO_0', pattern: /return -1\b/g, replacement: 'return 0' },
  { id: 'RETURN_MID_TO_NEG1', pattern: /return mid\b/g, replacement: 'return -1' },
];

/** Separa el código del comentario de línea para no mutar texto documental. */
function codeOf(line) {
  const trimmed = line.trim();
  if (trimmed.startsWith('*') || trimmed.startsWith('/*') || trimmed.startsWith('//')) return '';
  const comment = line.indexOf('//');
  return comment === -1 ? line : line.slice(0, comment);
}

/** Genera un mutante por cada aparición de cada operador. */
function generateMutants(source) {
  const lines = source.split(/\r?\n/);
  const mutants = [];
  const start = lines.findIndex((l) => l.startsWith('function busquedaBinaria')); // inicio de la función
  const end = lines.findIndex((l) => l.includes(END_MARK)); // fin de la zona mutable
  lines.forEach((line, lineIndex) => {
    if (start !== -1 && (lineIndex < start || lineIndex >= end)) return; // fuera de la función
    const code = codeOf(line);
    for (const { id, pattern, replacement } of OPERATORS) {
      for (const match of code.matchAll(pattern)) {
        const mutated = line.slice(0, match.index) + replacement + line.slice(match.index + match[0].length);
        mutants.push({
          id: mutants.length + 1,
          operator: id,
          line: lineIndex + 1,
          original: code.trim(),
          mutated: codeOf(mutated).trim(),
          source: lines.map((l, i) => (i === lineIndex ? mutated : l)).join('\n'),
        });
      }
    }
  });
  return mutants;
}

function runSuiteAgainst(spec) {
  return runNode([path.join('src', 'utils', 'runTests.js')], {
    timeout: TIMEOUT_MS,
    env: {
      TEST_SPECS: spec, TEST_OUTPUT: 'none', TEST_QUIET: '1', TEST_STOP: '1',
      NODE_V8_COVERAGE: '',
    },
  });
}

function runMutationAnalysis() {
  const startedAt = performance.now();
  const source = fs.readFileSync(SOURCE, 'utf8');
  if (runSuiteAgainst(TARGET).status !== 0) {
    throw new Error('La suite falla con el código original: no se puede mutar');
  }

  fs.mkdirSync(WORK_DIR, { recursive: true });
  const results = [];
  try {
    for (const { source: mutantSource, ...mutant } of generateMutants(source)) {
      const name = `mutant-${mutant.id}.spec.js`;
      // La copia vive un nivel más abajo: se ajustan sus rutas relativas.
      fs.writeFileSync(path.join(WORK_DIR, name), mutantSource.replaceAll("require('./src/", "require('../src/"));
      const run = runSuiteAgainst(`.mutants/${name}`);
      const timedOut = run.error?.code === 'ETIMEDOUT';
      const killed = timedOut || run.status !== 0;
      let reason = '-';
      if (killed) reason = timedOut ? 'timeout' : 'test failure';
      // `actual < valor` → `<=` es equivalente: la igualdad ya retornó antes, ninguna prueba puede distinguirlo.
      const equivalent = mutant.operator === 'LT_TO_LE' && mutant.original === 'if (actual < valor) {';
      results.push({ ...mutant, status: killed ? 'killed' : 'survived', reason, equivalent });
    }
  } finally {
    fs.rmSync(WORK_DIR, { recursive: true, force: true });
  }

  const killed = results.filter((r) => r.status === 'killed').length;
  const equivalents = results.filter((r) => r.equivalent && r.status === 'survived').length;
  const report = {
    generatedAt: new Date().toISOString(),
    target: TARGET,
    total: results.length,
    killed,
    survived: results.length - killed,
    mutationScore: round((killed / results.length) * 100),
    equivalentSurvivors: equivalents,
    scoreExcludingEquivalents: round((killed / (results.length - equivalents)) * 100),
    durationMs: round(performance.now() - startedAt),
    mutants: results,
  };
  writeJson('mutation.json', report);
  return report;
}

if (require.main === module) {
  const report = runMutationAnalysis();
  console.table(report.mutants.map(({ id, operator, line, status, reason }) => ({ id, operator, line, status, reason })));
  console.log(`Mutation Score: ${report.mutationScore}% (${report.killed}/${report.total})`);
}

module.exports = { generateMutants, runMutationAnalysis };
