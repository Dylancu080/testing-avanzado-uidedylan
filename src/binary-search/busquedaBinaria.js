'use strict'; // Modo estricto: convierte errores silenciosos en excepciones.

/**
 * Búsqueda binaria iterativa. Complejidad: O(log n) en tiempo, O(1) en espacio.
 *
 * Contrato: `arr` debe estar ordenado ascendentemente. El orden NO se verifica aquí
 * porque costaría O(n); esa verificación vive en contractValidator.js.
 *
 * @param {number[]} arr    arreglo ordenado
 * @param {number} target   valor buscado
 * @returns {number}        índice de una coincidencia, o -1 si no existe
 */
function busquedaBinaria(arr, target) {
  if (!Array.isArray(arr)) { // Precondición: la colección debe ser un arreglo.
    throw new TypeError('arr debe ser un arreglo'); // Falla rápido con un error claro.
  }
  if (typeof target !== 'number' || Number.isNaN(target)) { // Precondición: objetivo numérico.
    throw new TypeError('target debe ser un número'); // NaN nunca podría encontrarse.
  }

  let left = 0; // Límite inferior del intervalo de búsqueda (inclusive).
  let right = arr.length - 1; // Límite superior del intervalo (inclusive).

  while (left <= right) { // Mientras el intervalo tenga al menos un elemento.
    const mid = left + Math.floor((right - left) / 2); // Punto medio sin desbordamiento.
    const value = arr[mid]; // Una sola lectura del arreglo por iteración.

    if (typeof value !== 'number' || Number.isNaN(value)) { // Cada elemento visitado debe ser numérico.
      throw new TypeError(`arr[${mid}] no es un número`); // Se informa la posición inválida.
    }
    if (value === target) { // Coincidencia exacta.
      return mid; // Se devuelve su índice.
    }
    if (value < target) { // El objetivo solo puede estar a la derecha.
      left = mid + 1; // Se descarta la mitad izquierda, incluido mid.
    } else { // El objetivo solo puede estar a la izquierda.
      right = mid - 1; // Se descarta la mitad derecha, incluido mid.
    }
  }

  return -1; // El intervalo se vació: el objetivo no está.
}

module.exports = { busquedaBinaria }; // Exportación CommonJS.
