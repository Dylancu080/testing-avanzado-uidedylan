'use strict';
/** Pseudoaleatorios con semilla: hacen reproducibles los datos simulados y las pruebas. */

/** Mulberry32: devuelve una función que produce números en [0, 1). */
function createRandom(seed = 1) {
  let state = seed >>> 0;
  return function random() {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Normal(mean, sd) por el método de Box-Muller. */
function gaussian(random, mean = 0, sd = 1) {
  const u = 1 - random();
  const v = random();
  return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/** Elemento aleatorio de una lista. */
function pick(random, list) {
  return list[Math.floor(random() * list.length)];
}

module.exports = { createRandom, gaussian, pick };
