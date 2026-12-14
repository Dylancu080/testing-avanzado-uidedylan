'use strict';
/** Design-by-Contract para funciones de búsqueda: precondiciones, postcondiciones e invariantes. */

class ContractViolationError extends Error {
  constructor(kind, message) {
    super(`[${kind}] ${message}`);
    this.name = 'ContractViolationError';
    this.kind = kind; // 'precondition' | 'postcondition' | 'invariant'
  }
}

function assertContract(condition, kind, message) {
  if (!condition) throw new ContractViolationError(kind, message);
}

function checkPreconditions(arr, target) {
  assertContract(Array.isArray(arr), 'precondition', 'arr debe ser un arreglo');
  assertContract(arr.every((v) => Number.isFinite(v)), 'precondition', 'todos los elementos deben ser numéricos');
  assertContract(arr.every((v, i) => i === 0 || arr[i - 1] <= v), 'precondition', 'arr debe estar ordenado ascendentemente');
  assertContract(Number.isFinite(target), 'precondition', 'target debe ser numérico');
}

function checkPostconditions(arr, target, result) {
  assertContract(Number.isInteger(result), 'postcondition', 'el resultado debe ser entero');
  assertContract(result >= -1 && result < arr.length, 'postcondition', `índice fuera de rango: ${result}`);
  if (result === -1) {
    assertContract(!arr.includes(target), 'postcondition', 'devolvió -1 pero target sí está');
  } else {
    assertContract(arr[result] === target, 'postcondition', `arr[${result}] no es igual a target`);
  }
}

function checkInvariants(before, after) {
  assertContract(before.length === after.length, 'invariant', 'cambió la longitud del arreglo');
  assertContract(before.every((v, i) => v === after[i]), 'invariant', 'la búsqueda mutó el arreglo');
}

/** Envuelve `searchFn(arr, target)` con las verificaciones del contrato. */
function withContract(searchFn) {
  return function contracted(arr, target) {
    checkPreconditions(arr, target);
    const snapshot = arr.slice();
    const result = searchFn(arr, target);
    checkInvariants(snapshot, arr);
    checkPostconditions(arr, target, result);
    return result;
  };
}

module.exports = { withContract, ContractViolationError, checkPreconditions, checkPostconditions, checkInvariants };
