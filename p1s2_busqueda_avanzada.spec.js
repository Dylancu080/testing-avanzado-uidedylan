// Parte 1 · Sección 2: búsqueda binaria con pruebas basadas en propiedades, de contrato y de mutación.
// Ejecutar: npx jasmine p1s2_busqueda_avanzada.spec.js
// Mutación: npx stryker run   ·   motor propio: node src/binary-search/mutationRunner.js
const fc = require('fast-check'); // librería de pruebas basadas en propiedades
const { withContract, ContractViolationError } = require('./src/binary-search/contractValidator'); // contratos
const { generateTypeBasedTests } = require('./src/hybrid-framework/HybridJasmine'); // casos por tipo
const evidence = require('./src/utils/evidence'); // evidencia para el dashboard

function busquedaBinaria(lista, valor) { // búsqueda binaria iterativa: O(log n) en tiempo, O(1) en memoria
  if (!Array.isArray(lista)) { // la colección debe ser un arreglo
    throw new TypeError('lista debe ser un arreglo'); // falla rápido con un mensaje claro
  }
  if (typeof valor !== 'number' || Number.isNaN(valor)) { // el objetivo debe ser un número real
    throw new TypeError('valor debe ser un número'); // NaN nunca podría encontrarse
  }
  let izquierda = 0; // límite inferior del intervalo (incluido)
  let derecha = lista.length - 1; // límite superior del intervalo (incluido)
  while (izquierda <= derecha) { // mientras quede al menos un elemento por revisar
    const medio = izquierda + Math.floor((derecha - izquierda) / 2); // punto medio sin desbordamiento
    const actual = lista[medio]; // una sola lectura del arreglo por vuelta
    if (typeof actual !== 'number' || Number.isNaN(actual)) { // cada elemento visitado debe ser numérico
      throw new TypeError(`lista[${medio}] no es un número`); // indica la posición defectuosa
    }
    if (actual === valor) { // coincidencia exacta
      return medio; // devuelve su posición
    }
    if (actual < valor) { // el valor solo puede estar a la derecha
      izquierda = medio + 1; // descarta la mitad izquierda, incluido el medio
    } else { // el valor solo puede estar a la izquierda
      derecha = medio - 1; // descarta la mitad derecha, incluido el medio
    }
  }
  return -1; // el intervalo quedó vacío: el valor no está
}
// Stryker disable all : desde aquí son pruebas; Stryker solo muta la función de arriba

// ---------------- Contrato: precondiciones, postcondiciones e invariantes ----------------
function conContrato(lista, valor) { // envuelve la función y verifica el contrato
  return withContract(busquedaBinaria)(lista, valor); // valida entrada, ejecuta y valida salida
}

const listaOrdenada = fc.array(fc.integer({ min: -50, max: 50 }), { maxLength: 100 }) // arreglos al azar
  .map((l) => l.sort((a, b) => a - b)); // ordenados de menor a mayor
const objetivo = fc.integer({ min: -60, max: 60 }); // valores dentro y fuera del rango
const CONFIG = { numRuns: 100, seed: 20261214 }; // 100 ejecuciones reproducibles

function propiedad(nombre, predicado) { // ejecuta una propiedad y deja evidencia
  const resultado = fc.check(predicado, CONFIG); // fast-check busca un contraejemplo
  evidence.record('property', { name: nombre, runs: resultado.numRuns, passed: !resultado.failed }); // registro
  expect(resultado.failed).withContext(JSON.stringify(resultado.counterexample)).toBeFalse(); // veredicto
}

describe('Búsqueda binaria · ejemplos y bordes', () => {
  it('encuentra cada posición de un arreglo', () => {
    const lista = [-8, -3, 0, 4, 9, 15, 21]; // arreglo ordenado
    lista.forEach((v, i) => expect(busquedaBinaria(lista, v)).toBe(i)); // cada elemento en su índice
  });

  it('devuelve -1 en ausentes, extremos y arreglo vacío', () => {
    [-100, 2, 100].forEach((v) => expect(busquedaBinaria([1, 3, 5], v)).toBe(-1)); // fuera y en medio
    expect(busquedaBinaria([], 1)).toBe(-1); // sin elementos
  });

  it('rechaza tipos inválidos con un mensaje específico', () => {
    expect(() => busquedaBinaria(null, 1)).toThrowError(TypeError, 'lista debe ser un arreglo'); // no es arreglo
    ['1', null, undefined, NaN].forEach((v) => { // objetivos no válidos
      expect(() => busquedaBinaria([1, 2], v)).toThrowError(TypeError, 'valor debe ser un número'); // mensaje exacto
    });
    expect(() => busquedaBinaria([NaN], 1)).toThrowError(TypeError, 'lista[0] no es un número'); // elemento NaN
    expect(() => busquedaBinaria(['1'], 1)).toThrowError(TypeError, 'lista[0] no es un número'); // elemento texto
  });
});

describe('Búsqueda binaria · pruebas basadas en propiedades', () => {
  it('si devuelve una posición, en esa posición está el valor', () => {
    propiedad('idx >= 0 ⇒ lista[idx] === valor', fc.property(listaOrdenada, objetivo, (l, v) => {
      const r = busquedaBinaria(l, v); // se ejecuta con listas generadas
      return r === -1 || l[r] === v; // invariante
    }));
  });

  it('si devuelve -1, el valor no está en la lista', () => {
    propiedad('-1 ⇒ valor ∉ lista', fc.property(listaOrdenada, objetivo, (l, v) => (
      busquedaBinaria(l, v) !== -1 || !l.includes(v) // o lo encontró o de verdad no está
    )));
  });

  it('es determinista y no modifica la lista', () => {
    propiedad('determinismo e inmutabilidad', fc.property(listaOrdenada, objetivo, (l, v) => {
      const copia = [...l]; // foto previa
      const primero = busquedaBinaria(l, v); // primera llamada
      return primero === busquedaBinaria(l, v) && JSON.stringify(l) === JSON.stringify(copia); // mismo resultado
    }));
  });

  it('lee como máximo floor(log2 n) + 1 elementos', () => {
    propiedad('complejidad O(log n)', fc.property(listaOrdenada, objetivo, (l, v) => {
      let lecturas = 0; // contador de accesos
      const observada = new Proxy(l, { // intercepta las lecturas del arreglo
        get(obj, clave) {
          if (typeof clave === 'string' && /^\d+$/.test(clave)) lecturas += 1; // solo índices numéricos
          return Reflect.get(obj, clave); // comportamiento normal
        },
      });
      busquedaBinaria(observada, v); // ejecuta sobre el arreglo observado
      return lecturas <= (l.length === 0 ? 0 : Math.floor(Math.log2(l.length)) + 1); // cota logarítmica
    }));
  });
});

describe('Búsqueda binaria · pruebas de contrato', () => {
  function violacion(clausula, tipo, llamada) { // comprueba que se viole la cláusula esperada
    let error; // aquí quedará la excepción
    try { llamada(); } catch (e) { error = e; } // captura
    const cumple = error instanceof ContractViolationError && error.kind === tipo; // clase y tipo correctos
    evidence.record('contract', { clause: clausula, kind: tipo, expected: 'violación detectada', passed: cumple }); // evidencia
    expect(cumple).withContext(String(error)).toBeTrue(); // veredicto
  }

  it('acepta entradas válidas', () => {
    expect(conContrato([1, 2, 3], 3)).toBe(2); // encontrado
    expect(conContrato([1, 2, 3], 9)).toBe(-1); // ausente
    evidence.record('contract', { clause: 'entradas válidas', kind: 'cumplimiento', expected: 'sin violaciones', passed: true });
  });

  it('detecta violaciones de precondición', () => {
    violacion('arreglo desordenado', 'precondition', () => conContrato([3, 1, 2], 1)); // orden
    violacion('elemento no numérico', 'precondition', () => conContrato([1, 'x'], 1)); // contenido
    violacion('entrada no es arreglo', 'precondition', () => conContrato('123', 1)); // forma
  });

  it('detecta violaciones de postcondición e invariante', () => {
    violacion('índice que no corresponde', 'postcondition', () => withContract(() => 0)([1, 2], 2)); // índice falso
    violacion('falso -1', 'postcondition', () => withContract(() => -1)([1, 2], 2)); // ausencia falsa
    violacion('índice fuera de rango', 'postcondition', () => withContract(() => 7)([1, 2], 2)); // fuera
    violacion('mutación del arreglo', 'invariant', () => withContract((a) => { a[0] = 99; return -1; })([1, 2], 5));
  });
});

generateTypeBasedTests( // casos válidos, de borde e inválidos a partir de la firma
  busquedaBinaria,
  { params: ['number[]', 'number'], returnType: 'number' },
  { name: 'busquedaBinaria', oracle: ([l, v], r) => (r === -1 ? !l.includes(v) : l[r] === v) }, // oráculo
);

module.exports = { busquedaBinaria, conContrato };
