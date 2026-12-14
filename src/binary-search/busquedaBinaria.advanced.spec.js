'use strict';
const fc = require('fast-check');
const { withContract, ContractViolationError } = require('./contractValidator');
const { generateTypeBasedTests } = require('../hybrid-framework/HybridJasmine');
const evidence = require('../utils/evidence');

// El mutation runner sustituye el módulo bajo prueba mediante BB_TARGET.
const { busquedaBinaria } = require(process.env.BB_TARGET || './busquedaBinaria');

const PROPERTY_CONFIG = { numRuns: 100, seed: 20261214 };
const sortedArray = fc
  .array(fc.integer({ min: -1000, max: 1000 }), { maxLength: 200 })
  .map((a) => a.sort((x, y) => x - y));

/** Ejecuta una propiedad y deja constancia para el dashboard. */
function checkProperty(name, property) {
  const details = fc.check(property, PROPERTY_CONFIG);
  evidence.record('property', { name, runs: details.numRuns, passed: !details.failed });
  expect(details.failed).withContext(`contraejemplo: ${JSON.stringify(details.counterexample)}`).toBeFalse();
}

describe('[busquedaBinaria] ejemplos y bordes', () => {
  it('encuentra cada posición de un arreglo', () => {
    const arr = [-8, -3, 0, 4, 9, 15, 21];
    arr.forEach((value, index) => expect(busquedaBinaria(arr, value)).toBe(index));
  });

  it('devuelve -1 en ausentes, extremos y arreglo vacío', () => {
    for (const target of [-100, 2, 100]) expect(busquedaBinaria([1, 3, 5], target)).toBe(-1);
    expect(busquedaBinaria([], 1)).toBe(-1);
  });

  it('rechaza tipos inválidos', () => {
    expect(() => busquedaBinaria(null, 1)).toThrowError(TypeError);
    for (const target of ['1', null, undefined, Number.NaN]) {
      expect(() => busquedaBinaria([1, 2], target)).toThrowError(TypeError);
    }
    expect(() => busquedaBinaria([Number.NaN], 1)).toThrowError(TypeError);
    expect(() => busquedaBinaria(['1'], 1)).toThrowError(TypeError);
  });
});

describe('[busquedaBinaria] property-based testing (fast-check, 100 ejecuciones)', () => {
  const anyTarget = fc.integer({ min: -1100, max: 1100 });

  it('índice >= 0 implica arr[idx] === target', () => {
    checkProperty('idx >= 0 ⇒ arr[idx] === target', fc.property(sortedArray, anyTarget, (arr, target) => {
      const idx = busquedaBinaria(arr, target);
      return idx < 0 || arr[idx] === target;
    }));
  });

  it('-1 implica que target no está en el arreglo', () => {
    checkProperty('-1 ⇒ target ∉ arr', fc.property(sortedArray, anyTarget, (arr, target) => (
      busquedaBinaria(arr, target) !== -1 || !arr.includes(target)
    )));
  });

  it('todo elemento presente es encontrado', () => {
    const nonEmpty = sortedArray.filter((a) => a.length > 0);
    checkProperty('x ∈ arr ⇒ se encuentra', fc.property(nonEmpty, fc.nat(), (arr, n) => {
      const target = arr[n % arr.length];
      return arr[busquedaBinaria(arr, target)] === target;
    }));
  });

  it('lee como máximo floor(log2 n) + 1 elementos', () => {
    checkProperty('complejidad O(log n)', fc.property(sortedArray, anyTarget, (arr, target) => {
      let reads = 0;
      const observed = new Proxy(arr, {
        get(object, key) {
          if (typeof key === 'string' && /^\d+$/.test(key)) reads += 1;
          return Reflect.get(object, key);
        },
      });
      busquedaBinaria(observed, target);
      return reads <= (arr.length === 0 ? 0 : Math.floor(Math.log2(arr.length)) + 1);
    }));
  });
});

describe('[busquedaBinaria] contract testing', () => {
  const contracted = withContract(busquedaBinaria);

  /** Verifica que la llamada viole exactamente la cláusula esperada. */
  function expectViolation(clause, kind, call) {
    let caught;
    try {
      call();
    } catch (error) {
      caught = error;
    }
    const passed = caught instanceof ContractViolationError && caught.kind === kind;
    evidence.record('contract', { clause, kind, expected: 'violación detectada', passed });
    expect(passed).withContext(String(caught)).toBeTrue();
  }

  it('cumple el contrato con entradas válidas', () => {
    expect(contracted([1, 2, 3], 3)).toBe(2);
    expect(contracted([1, 2, 3], 9)).toBe(-1);
    evidence.record('contract', { clause: 'entradas válidas', kind: 'cumplimiento', expected: 'sin violaciones', passed: true });
  });

  it('detecta violaciones de precondición', () => {
    expectViolation('arreglo desordenado', 'precondition', () => contracted([3, 1, 2], 1));
    expectViolation('elemento no numérico', 'precondition', () => contracted([1, 'x'], 1));
    expectViolation('entrada no es arreglo', 'precondition', () => contracted('123', 1));
    expectViolation('target no numérico', 'precondition', () => contracted([1], '1'));
  });

  it('detecta violaciones de postcondición', () => {
    expectViolation('índice que no corresponde', 'postcondition', () => withContract(() => 0)([1, 2], 2));
    expectViolation('falso -1', 'postcondition', () => withContract(() => -1)([1, 2], 2));
    expectViolation('índice fuera de rango', 'postcondition', () => withContract(() => 7)([1, 2], 2));
    expectViolation('resultado no entero', 'postcondition', () => withContract(() => 0.5)([1, 2], 2));
  });

  it('detecta violaciones de invariante', () => {
    expectViolation('mutación de valores', 'invariant', () => withContract((a) => { a[0] = 99; return -1; })([1, 2], 5));
    expectViolation('cambio de longitud', 'invariant', () => withContract((a) => { a.push(3); return -1; })([1, 2], 5));
  });
});

generateTypeBasedTests(
  busquedaBinaria,
  { params: ['number[]', 'number'], returnType: 'number' },
  {
    name: 'busquedaBinaria',
    oracle: ([arr, target], result) => (result === -1 ? !arr.includes(target) : arr[result] === target),
  },
);
