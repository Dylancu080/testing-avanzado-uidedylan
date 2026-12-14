'use strict';
/**
 * Complejidad ciclomática de McCabe calculada sobre el AST (espree), así los comentarios
 * y las cadenas no cuentan. Complejidad = 1 + nodos de decisión.
 * `else` no abre un camino nuevo, por eso se informa aparte y no suma.
 */
const fs = require('node:fs');
const path = require('node:path');
const espree = require('espree');

const DECISIONS = {
  IfStatement: 'if',
  WhileStatement: 'while',
  DoWhileStatement: 'while',
  ForStatement: 'for',
  ForInStatement: 'for',
  ForOfStatement: 'for',
  ConditionalExpression: '?:',
  CatchClause: 'catch',
};

function walk(node, visit) {
  if (!node || typeof node.type !== 'string') return;
  visit(node);
  for (const value of Object.values(node)) {
    if (Array.isArray(value)) value.forEach((child) => walk(child, visit));
    else if (value && typeof value.type === 'string') walk(value, visit);
  }
}

function parse(source) {
  return espree.parse(source, { ecmaVersion: 'latest', sourceType: 'script', loc: true });
}

/** Desglose de decisiones de un subárbol. */
function analyzeNode(root) {
  const breakdown = {};
  let elseCount = 0;
  const add = (key) => { breakdown[key] = (breakdown[key] || 0) + 1; };
  walk(root, (node) => {
    if (DECISIONS[node.type]) add(DECISIONS[node.type]);
    if (node.type === 'LogicalExpression') add(node.operator);
    if (node.type === 'SwitchCase' && node.test) add('case');
    if (node.type === 'IfStatement' && node.alternate && node.alternate.type !== 'IfStatement') elseCount += 1;
  });
  const complexity = 1 + Object.values(breakdown).reduce((a, b) => a + b, 0);
  return { complexity, breakdown, elseCount };
}

function analyzeSource(source) {
  return analyzeNode(parse(source));
}

/** Complejidad de cada bloque `it(...)` de un archivo de pruebas. */
function analyzeTests(source) {
  const tests = [];
  walk(parse(source), (node) => {
    if (node.type !== 'CallExpression' || node.callee.name !== 'it' || node.arguments.length < 2) return;
    const [title, body] = node.arguments;
    const name = title.type === 'Literal' ? String(title.value) : `(generada) línea ${node.loc.start.line}`;
    tests.push({ name, line: node.loc.start.line, ...analyzeNode(body) });
  });
  return tests;
}

/** Complejidad de una sola función declarada en un archivo. */
function analyzeFunction(source, name) {
  let found;
  walk(parse(source), (node) => {
    if (node.type === 'FunctionDeclaration' && node.id.name === name) found = node;
  });
  if (!found) throw new Error(`Función no encontrada: ${name}`);
  return analyzeNode(found);
}

/** Lista recursiva de archivos .js de un directorio. */
function listJsFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return listJsFiles(full);
    return entry.name.endsWith('.js') ? [full] : [];
  });
}

function analyzeFile(file) {
  return analyzeSource(fs.readFileSync(file, 'utf8'));
}

module.exports = { analyzeSource, analyzeFunction, analyzeTests, analyzeFile, listJsFiles };
