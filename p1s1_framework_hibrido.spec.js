// Parte 1 · Sección 1: mini-framework híbrido sobre Jasmine.
// Agrega a Jasmine: espías personalizados, pruebas de integración automáticas y datos generados según el tipo.
// Ejecutar: npx jasmine p1s1_framework_hibrido.spec.js
const fc = require('fast-check'); // librería de pruebas basadas en propiedades
const { createAdvancedSpy, generateTypeBasedTests } = require('./src/hybrid-framework/HybridJasmine'); // núcleo del framework
const { createRandom, pick } = require('./src/utils/random'); // azar con semilla: mismos datos en cada ejecución
const evidence = require('./src/utils/evidence'); // guarda evidencia para el dashboard

// ---------------- Sistema bajo prueba: una tienda pequeña ----------------
const subtotal = (items) => items.reduce((suma, i) => suma + i.precio * i.cantidad, 0); // suma precio × cantidad
const conIva = (valor) => valor * 1.15;                                // agrega el IVA del 15 %
const redondear = (valor) => Math.round(valor * 100) / 100;            // deja 2 decimales
function procesarPedido(items, notificar) {                            // calcula el total y avisa al cliente
  const total = redondear(conIva(subtotal(items)));                    // integra los tres módulos
  notificar(`Total a pagar: ${total}`);                                // dependencia externa (correo, SMS…)
  return total;                                                        // devuelve el total
}

// ---------------- 1. Espía personalizado ----------------
function espia(implementacion = () => undefined, opciones = {}) {      // crea un doble de prueba
  const doble = createAdvancedSpy('espia', { implementation: implementacion, ...opciones }); // historial, latencia y fallos
  doble.veces = () => doble.callCount();                               // cuántas veces fue llamado
  doble.llamadaCon = (...args) => doble.calledWith(...args);           // ¿alguna llamada usó exactamente estos argumentos?
  doble.resultados = () => doble.calls.map((llamada) => llamada.returned); // qué devolvió en cada llamada
  return doble;                                                        // la función espía lista para usar
}

// ---------------- 2. Generación automática de datos según el tipo ----------------
const GENERADORES = {                                                  // una receta por cada tipo admitido
  entero: (azar) => Math.floor(azar() * 2001) - 1000,                  // entero entre -1000 y 1000
  decimal: (azar) => redondear(azar() * 1000),                         // decimal positivo con 2 cifras
  texto: (azar) => pick(azar, ['', 'ana', 'Ñandú', ' espacio ', '123']), // textos con casos raros
  item: (azar) => ({ precio: redondear(azar() * 100), cantidad: Math.floor(azar() * 10) }), // línea de un pedido
};

function generar(tipo, cantidad = 100, semilla = 2026) {               // genera «cantidad» valores del tipo
  if (!GENERADORES[tipo]) throw new Error(`Tipo no soportado: ${tipo}`); // falla claro si el tipo no existe
  const azar = createRandom(semilla);                                  // secuencia reproducible
  return Array.from({ length: cantidad }, () => GENERADORES[tipo](azar)); // construye la lista
}

// ---------------- 3. Integración automática ----------------
function integracionAutomatica(nombre, modulos, casos) {               // prueba una cadena de módulos
  describe(`Integración automática: ${nombre}`, () => {                // agrupa los casos generados
    casos.forEach(([entrada, esperado]) => {                           // un it() por cada par [entrada, esperado]
      it(`${JSON.stringify(entrada)} → ${esperado}`, () => {           // nombre legible del caso
        const salida = modulos.reduce((valor, modulo) => modulo(valor), entrada); // encadena las salidas
        expect(salida).toBe(esperado);                                 // compara el resultado final
      });
    });
  });
}

// ---------------- Pruebas ----------------
describe('Framework híbrido', () => {
  it('el espía registra la notificación del pedido', () => {
    const notificar = espia();                                         // reemplaza el envío real
    const total = procesarPedido([{ precio: 10, cantidad: 2 }], notificar); // ejecuta el pedido
    expect(total).toBe(23);                                            // 20 + 15 % de IVA
    expect(notificar.veces()).toBe(1);                                 // se notificó una sola vez
    expect(notificar.llamadaCon('Total a pagar: 23')).toBeTrue();      // con el mensaje exacto
  });

  it('el espía respeta secuencias de retorno e inyecta fallos', () => {
    const servicio = espia(undefined, { returnSequence: ['ok', 'reintentar'], failOn: [3] }); // 3.ª llamada falla
    expect([servicio(), servicio()]).toEqual(['ok', 'reintentar']);    // respeta el orden
    expect(() => servicio()).toThrowError(/Fallo inyectado/);          // fallo controlado
    expect(servicio.resultados()).toEqual(['ok', 'reintentar', undefined]); // historial completo
  });

  it('el espía simula latencia en milisegundos', async () => {
    const api = espia(() => 'respuesta', { latencyMs: 5 });            // responde tras 5 ms
    await expectAsync(api('GET')).toBeResolvedTo('respuesta');         // la promesa entrega el valor
    expect(api.calls[0].latencyMs).toBe(5);                            // queda registrada la latencia
  });

  it('genera 100 valores del tipo pedido', () => {
    expect(generar('decimal').length).toBe(100);                       // cantidad por defecto
    expect(generar('entero', 50).every(Number.isInteger)).toBeTrue();  // todos son enteros
    expect(generar('texto', 20).every((t) => typeof t === 'string')).toBeTrue(); // todos son texto
    expect(() => generar('fecha')).toThrowError(/no soportado/);       // tipo desconocido
  });

  it('propiedad: el total nunca es menor que el subtotal (100 pedidos generados)', () => {
    generar('item', 100).forEach((item) => {                           // recorre los datos generados
      const total = procesarPedido([item], espia());                   // procesa cada pedido
      expect(total).toBeGreaterThanOrEqual(redondear(subtotal([item]))); // el IVA nunca resta
    });
  });

  it('propiedad con fast-check: el orden de los artículos no cambia el total', () => {
    const items = fc.array(fc.record({ precio: fc.nat(500), cantidad: fc.nat(20) }), { maxLength: 8 }); // pedidos al azar
    fc.assert(fc.property(items, (lista) => (                          // cientos de pedidos
      procesarPedido(lista, () => {}) === procesarPedido([...lista].reverse(), () => {}) // mismo total al invertir
    )));
    evidence.record('hybrid', { name: 'conmutatividad del pedido', passed: true }); // evidencia
  });
});

integracionAutomatica('subtotal → IVA → redondeo', [subtotal, conIva, redondear], [ // cadena real de módulos
  [[{ precio: 10, cantidad: 2 }], 23],                                 // caso normal
  [[], 0],                                                             // pedido vacío
  [[{ precio: 0.1, cantidad: 3 }], 0.35],                              // decimales (punto flotante)
]);

// Generación automática de casos a partir de la firma de tipos (válidos, bordes e inválidos).
const sumarHasta = (valores, limite) => {                              // suma los valores que no pasan del límite
  if (!Array.isArray(valores) || !valores.every((v) => typeof v === 'number') || !Number.isFinite(limite)) { // valida
    throw new TypeError('firma inválida');                             // rechaza tipos incorrectos
  }
  return valores.filter((v) => v <= limite).reduce((a, b) => a + b, 0); // calcula
};
generateTypeBasedTests(sumarHasta, { params: ['number[]', 'number'], returnType: 'number' }, { name: 'sumarHasta' }); // casos

module.exports = { espia, generar, integracionAutomatica, procesarPedido }; // reutilizable por otros archivos
