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
  if (!condition) throw new ContractViolationError(kind, message); // única vía para lanzar la violación
}

function checkPreconditions(arr, target) {
  assertContract(Array.isArray(arr), 'precondition', 'arr debe ser un arreglo'); // debe ser arreglo
  assertContract(arr.every((v) => Number.isFinite(v)), 'precondition', 'todos los elementos deben ser numéricos'); // solo números finitos
  assertContract(arr.every((v, i) => i === 0 || arr[i - 1] <= v), 'precondition', 'arr debe estar ordenado ascendentemente'); // orden ascendente
  assertContract(Number.isFinite(target), 'precondition', 'target debe ser numérico'); // objetivo numérico
}

function checkPostconditions(arr, target, result) {
  assertContract(Number.isInteger(result), 'postcondition', 'el resultado debe ser entero'); // tipo del resultado
  assertContract(result >= -1 && result < arr.length, 'postcondition', `índice fuera de rango: ${result}`); // dentro del rango
  if (result === -1) {
    assertContract(!arr.includes(target), 'postcondition', 'devolvió -1 pero target sí está'); // -1 solo si de verdad falta
  } else {
    assertContract(arr[result] === target, 'postcondition', `arr[${result}] no es igual a target`); // el índice corresponde
  }
}

function checkInvariants(before, after) {
  assertContract(before.length === after.length, 'invariant', 'cambió la longitud del arreglo'); // la búsqueda no agrega ni quita
  assertContract(before.every((v, i) => v === after[i]), 'invariant', 'la búsqueda mutó el arreglo'); // ni modifica valores
}

/** Envuelve `searchFn(arr, target)` con las verificaciones del contrato. */
function withContract(searchFn) {
  return function contracted(arr, target) {
    checkPreconditions(arr, target); // antes de ejecutar
    const snapshot = arr.slice(); // foto del estado previo
    const result = searchFn(arr, target); // ejecución real
    checkInvariants(snapshot, arr); // el estado no cambió
    checkPostconditions(arr, target, result); // el resultado es correcto
    return result;
  };
}

module.exports = { withContract, ContractViolationError, checkPreconditions, checkPostconditions, checkInvariants };
