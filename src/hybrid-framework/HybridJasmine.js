'use strict';
/**
 * HybridJasmine: mini-framework que envuelve y extiende Jasmine con
 *   1) integración automática (registro de servicios y ciclo de vida),
 *   2) espías avanzados (historial, latencia, secuencias y fallos inyectados),
 *   3) generación de pruebas a partir de una firma de tipos.
 */
const { performance } = require('node:perf_hooks'); // reloj de alta precisión
const { createRandom } = require('../utils/random'); // azar con semilla

// ============================================================ 1. Integración automática

class IntegrationRegistry {
  constructor() {
    this.definitions = new Map(); // cómo construir cada servicio
    this.instances = new Map(); // servicios ya construidos
    this.lifecycle = []; // bitácora: "setup:x" / "teardown:x"
  }

  /** Registra un servicio; `factory` recibe sus dependencias ya construidas. */
  register(name, factory, { dependsOn = [], setup, teardown } = {}) {
    if (this.definitions.has(name)) throw new Error(`Servicio duplicado: ${name}`); // no se permiten nombres repetidos
    this.definitions.set(name, { factory, dependsOn, setup, teardown }); // guarda la receta del servicio
    return this; // permite encadenar registros
  }

  get(name) {
    if (!this.instances.has(name)) throw new Error(`Servicio no inicializado: ${name}`); // error claro si aún no existe
    return this.instances.get(name);
  }

  /** Orden topológico de construcción; detecta ciclos y dependencias ausentes. */
  resolveOrder() {
    const order = []; // orden final de construcción
    const visiting = new Set(); // nodos en la rama actual (detecta ciclos)
    const visit = (name) => {
      if (order.includes(name)) return; // ya ordenado
      if (visiting.has(name)) throw new Error(`Dependencia circular en ${name}`); // volvimos a un nodo abierto: hay ciclo
      const definition = this.definitions.get(name);
      if (!definition) throw new Error(`Dependencia no registrada: ${name}`);
      visiting.add(name);
      definition.dependsOn.forEach(visit); // primero sus dependencias
      visiting.delete(name);
      order.push(name); // después el propio servicio
    };
    [...this.definitions.keys()].forEach(visit);
    return order;
  }

  async setupIntegration() {
    for (const name of this.resolveOrder()) {
      const { factory, dependsOn, setup } = this.definitions.get(name);
      const deps = Object.fromEntries(dependsOn.map((d) => [d, this.get(d)])); // inyecta las dependencias
      const instance = await factory(deps); // construye el servicio
      this.instances.set(name, instance);
      if (setup) await setup(instance, deps); // preparación opcional
      this.lifecycle.push(`setup:${name}`);
    }
    return this;
  }

  /** Libera los servicios en orden inverso al de construcción. */
  async teardownIntegration() {
    for (const name of [...this.instances.keys()].reverse()) {
      const { teardown } = this.definitions.get(name);
      if (teardown) await teardown(this.instances.get(name)); // limpieza opcional
      this.instances.delete(name); // olvida la instancia
      this.lifecycle.push(`teardown:${name}`);
    }
  }
}

/** `describe` con setup/teardown de integración automáticos por cada caso. */
function describeIntegration(title, registry, specDefinitions) {
  describe(`[integración] ${title}`, () => {
    beforeEach(async () => registry.setupIntegration()); // monta los servicios antes de cada caso
    afterEach(async () => registry.teardownIntegration()); // los desmonta después
    specDefinitions(registry);
  });
}

/**
 * Ejecuta un flujo entre componentes paso a paso.
 * Cada paso: { name, run(context), expect?(result, context) }.
 */
async function validateFlow(steps, context = {}) {
  const trace = [];
  for (const step of steps) {
    const start = performance.now();
    const result = await step.run(context); // ejecuta el paso
    context[step.name] = result; // los pasos siguientes pueden usarlo
    if (step.expect) step.expect(result, context); // verificación propia del paso
    trace.push({ step: step.name, durationMs: performance.now() - start, result });
  }
  return trace;
}

// ============================================================ 2. Espías avanzados

let globalCallSequence = 0; // numera llamadas entre todos los espías
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Crea un espía que registra historial y simula comportamiento.
 * @param {string} name
 * @param {object} options
 *   implementation  función real a envolver
 *   returnValue     valor fijo
 *   returnSequence  valores devueltos en orden (el último se repite)
 *   latencyMs       número o [min, max]; si se define, el espía devuelve una Promesa
 *   failOn          números de llamada (1..n) que deben fallar
 *   failRate        probabilidad de fallo (reproducible con `seed`)
 *   failWith        Error a lanzar
 */
function createAdvancedSpy(name, options = {}) {
  const {
    implementation, returnValue, returnSequence, latencyMs, failOn = [], failRate = 0,
    failWith = new Error(`Fallo inyectado en ${name}`), seed = 1,
  } = options;
  let random = createRandom(seed); // latencias y fallos reproducibles
  const calls = []; // historial de llamadas

  const nextLatency = () => {
    if (!Array.isArray(latencyMs)) return latencyMs || 0;
    const [min, max] = latencyMs;
    return Math.round(min + random() * (max - min));
  };

  const produce = (index, args, context) => {
    if (failOn.includes(index) || (failRate > 0 && random() < failRate)) throw failWith; // inyección de fallos
    if (returnSequence) return returnSequence[Math.min(index, returnSequence.length) - 1]; // secuencia de retornos
    if (implementation) return implementation.apply(context, args); // delega en la función real
    return returnValue;
  };

  function spy(...args) {
    const call = {
      index: calls.length + 1,
      order: (globalCallSequence += 1),
      args,
      latencyMs: nextLatency(),
      outcome: 'pending',
    };
    calls.push(call); // registra la llamada antes de ejecutarla
    const execute = () => {
      try {
        call.returned = produce(call.index, args, this);
        call.outcome = 'returned';
        return call.returned;
      } catch (error) {
        call.outcome = 'threw';
        call.error = error;
        throw error;
      }
    };
    return latencyMs === undefined ? execute() : sleep(call.latencyMs).then(execute); // con latencia devuelve una promesa
  }

  spy.spyName = name;
  spy.calls = calls;
  spy.callCount = () => calls.length;
  spy.calledWith = (...expected) => calls.some((c) => JSON.stringify(c.args) === JSON.stringify(expected));
  spy.reset = () => {
    calls.length = 0;
    random = createRandom(seed);
  };
  return spy;
}

/** true si las primeras llamadas de cada espía ocurrieron en el orden indicado. */
function calledInOrder(...spies) {
  const orders = spies.map((s) => (s.calls[0] ? s.calls[0].order : Infinity));
  return orders.every((order, i) => order !== Infinity && (i === 0 || orders[i - 1] < order));
}

// ============================================================ 3. Generación basada en tipos

const GENERATORS = {
  number: {
    valid: [7, 42.5],
    edge: [0, -1, -1000000, Number.MAX_SAFE_INTEGER],
    invalid: [null, undefined, '5', Number.NaN],
  },
  'number[]': {
    // Ordenados ascendentemente para respetar el contrato de las funciones de búsqueda.
    valid: [[1, 3, 5, 7, 9], [2, 4, 6]],
    edge: [[], [0], [-9, -5, -1], [7, 7, 7]],
    invalid: [null, undefined, 'abc', 42, ['a', 'b']],
  },
  string: { valid: ['hola'], edge: ['', ' '], invalid: [null, undefined, 5] },
  boolean: { valid: [true], edge: [false], invalid: [null, undefined, 'true'] },
};

function matchesType(value, type) {
  if (type.endsWith('[]')) return Array.isArray(value) && value.every((v) => matchesType(v, type.slice(0, -2)));
  if (type === 'number') return typeof value === 'number' && !Number.isNaN(value);
  return typeof value === type;
}

const describeValue = (value) => {
  if (value === undefined) return 'undefined';
  return Number.isNaN(value) ? 'NaN' : JSON.stringify(value);
};

/** Construye (sin ejecutar) los casos derivados de la firma de tipos. */
function buildTypeCases({ params }) {
  const specs = params.map((type) => {
    if (!GENERATORS[type]) throw new Error(`Tipo no soportado: ${type}`);
    return GENERATORS[type];
  });
  const base = specs.map((s) => s.valid[0]); // un valor válido por parámetro
  const cases = new Map(); // sin casos duplicados
  const add = (kind, args) => {
    const label = `${kind}: (${args.map(describeValue).join(', ')})`;
    cases.set(label, { kind, label, args });
  };

  add('valid', base);
  specs.forEach((spec, position) => {
    // Se varía un parámetro por vez y los demás conservan su valor base.
    for (const kind of ['valid', 'edge', 'invalid']) {
      for (const value of spec[kind]) add(kind, base.map((v, i) => (i === position ? value : v)));
    }
  });
  return [...cases.values()];
}

/**
 * Registra en Jasmine un caso por cada combinación generada.
 * @param {Function} fn       función bajo prueba
 * @param {object} signature  { params: ['number[]','number'], returnType: 'number' }
 * @param {object} options    { name, oracle(args, result), expectedError }
 */
function generateTypeBasedTests(fn, signature, { name = fn.name, oracle, expectedError = TypeError } = {}) {
  const cases = buildTypeCases(signature); // casos derivados de la firma
  describe(`[auto-tipos] ${name}`, () => {
    cases.forEach(({ kind, label, args }) => {
      it(label, () => {
        const input = structuredClone(args); // cada caso recibe una copia
        if (kind === 'invalid') {
          expect(() => fn(...input)).toThrowError(expectedError); // los tipos inválidos deben rechazarse
          return;
        }
        const result = fn(...input); // ejecución del caso válido o de borde
        expect(matchesType(result, signature.returnType)).withContext('tipo de retorno').toBeTrue();
        if (oracle) expect(oracle(args, result)).withContext('oráculo').toBeTrue();
      });
    });
  });
  return cases;
}

module.exports = {
  IntegrationRegistry,
  describeIntegration,
  validateFlow,
  createAdvancedSpy,
  calledInOrder,
  buildTypeCases,
  generateTypeBasedTests,
  matchesType,
};
