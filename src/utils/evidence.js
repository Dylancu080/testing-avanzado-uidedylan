'use strict';
/** Registro en memoria para que las specs aporten evidencia (property, contract...) al reporte JSON. */
const records = [];

module.exports = {
  record(category, detail) {
    records.push({ category, ...detail });
  },
  all() {
    return records.slice();
  },
};
