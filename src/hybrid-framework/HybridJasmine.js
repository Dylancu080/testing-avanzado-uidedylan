'use strict';
/**
 * HybridJasmine: mini-framework que envuelve y extiende Jasmine con
 *   1) integración automática (registro de servicios y ciclo de vida),
 *   2) espías avanzados (historial, latencia, secuencias y fallos inyectados),
 *   3) generación de pruebas a partir de una firma de tipos.
 */
const { performance } = require('node:perf_hooks');
const { createRandom } = require('../utils/random');

// ============================================================ 1. Integración automática

class IntegrationRegistry {
  constructor() {
    this.definitions = new Map();
    this.instances = new Map();
    this.lifecycle = []; // bitácora: "setup:x" / "teardown:x"
  }

  /** Registra un servicio; `factory` recibe sus dependencias ya construidas. */
  register(name, factory, { dependsOn = [], setup, teardown } = {}) {
    if (this.definitions.has(name)) throw new Error(`Servicio duplicado: ${name}`);
    this.definitions.set(name, { factory, dependsOn, setup, teardown });
    return this;
  }

  get(name) {
    if (!this.instances.has(name)) throw new Error(`Servicio no inicializado: ${name}`);
    return this.instances.get(name);
  }

  /** Orden topológico de construcción; detecta ciclos y dependencias ausentes. */
  resolveOrder() {
    const order = [];
    const visiting = new Set();
    const visit = (name) => {
      if (order.includes(name)) return;
      if (visiting.has(name)) throw new Error(`Dependencia circular en ${name}`);
      const definition = this.definitions.get(name);
      if (!definition) throw new Error(`Dependencia no registrada: ${name}`);
      visiting.add(name);
      definition.dependsOn.forEach(visit);
      visiting.delete(name);
      order.push(name);
    };
    [...this.definitions.keys()].forEach(visit);
    return order;
  }

  async setupIntegration() {
    for (const name of this.resolveOrder()) {
      const { factory, dependsOn, setup } = this.definitions.get(name);
      const deps = Object.fromEntries(dependsOn.map((d) => [d, this.get(d)]));
      const instance = await factory(deps);
      this.instances.set(name, instance);
      if (setup) await setup(instance, deps);
      this.lifecycle.push(`setup:${name}`);
    }
    return this;
  }

  /** Libera los servicios en orden inverso al de construcción. */
  async teardownIntegration() {
    for (const name of [...this.instances.keys()].reverse()) {
      const { teardown } = this.definitions.get(name);
      if (teardown) await teardown(this.instances.get(name));
      this.instances.delete(name);
      this.lifecycle.push(`teardown:${name}`);
    }
  }
}

/** `describe` con setup/teardown de integración automáticos por cada caso. */
function describeIntegration(title, registry, specDefinitions) {
  describe(`[integración] ${title}`, () => {
    beforeEach(async () => registry.setupIntegration());
    afterEach(async () => registry.teardownIntegration());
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
    const result = await step.run(context);
    context[step.name] = result;
    if (step.expect) step.expect(result, context);
    trace.push({ step: step.name, durationMs: performance.now() - start, result });
  }
  return trace;
}

// ============================================================ 2. Espías avanzados

let globalCallSequence = 0;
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
  let random = createRandom(seed);
  const calls = [];

  const nextLatency = () => {
    if (!Array.isArray(latencyMs)) return latencyMs || 0;
    const [min, max] = latencyMs;
    return Math.round(min + random() * (max - min));
  };

  const produce = (index, args, context) => {
    if (failOn.includes(index) || (failRate > 0 && random() < failRate)) throw failWith;
    if (returnSequence) return returnSequence[Math.min(index, returnSequence.length) - 1];
    if (implementation) return implementation.apply(context, args);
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
    calls.push(call);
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
    return latencyMs === undefined ? execute() : sleep(call.latencyMs).then(execute);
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
  const base = specs.map((s) => s.valid[0]);
  const cases = new Map();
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
  const cases = buildTypeCases(signature);
  describe(`[auto-tipos] ${name}`, () => {
    cases.forEach(({ kind, label, args }) => {
      it(label, () => {
        const input = structuredClone(args);
        if (kind === 'invalid') {
          expect(() => fn(...input)).toThrowError(expectedError);
          return;
        }
        const result = fn(...input);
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
