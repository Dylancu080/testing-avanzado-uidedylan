'use strict';
/** Utilidades de E/S compartidas: todo resultado del proyecto se guarda en data/. */
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const DATA_DIR = path.join(ROOT, 'data');

/** Escribe `payload` como JSON legible en data/<name> y devuelve la ruta. */
function writeJson(name, payload) {
  const file = path.resolve(DATA_DIR, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return file;
}

/** Lee data/<name>; devuelve `fallback` si el archivo no existe. */
function readJson(name, fallback = null) {
  const file = path.resolve(DATA_DIR, name);
  if (!fs.existsSync(file)) return fallback;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** Redondeo numérico para reportes. */
function round(value, decimals = 2) {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

module.exports = { ROOT, DATA_DIR, writeJson, readJson, round };
