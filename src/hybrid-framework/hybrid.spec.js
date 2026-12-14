'use strict';
const {
  IntegrationRegistry, describeIntegration, validateFlow, createAdvancedSpy,
  calledInOrder, generateTypeBasedTests, buildTypeCases,
} = require('./HybridJasmine');
const { InventoryService } = require('./services/InventoryService');
const { PaymentGateway } = require('./services/PaymentGateway');
const { CheckoutService } = require('./services/CheckoutService');
const { AuthService } = require('./services/AuthService');
const evidence = require('../utils/evidence');

const registry = new IntegrationRegistry()
  .register('checkout', ({ inventory, payments }) => new CheckoutService({ inventory, payments }), {
    dependsOn: ['inventory', 'payments'],
  })
  .register('inventory', () => new InventoryService({ laptop: 3, mouse: 10 }))
  .register('payments', () => new PaymentGateway({ limit: 5000 }));

const order = (quantity = 1, method = 'card', price = 1000) => ({
  items: [{ sku: 'laptop', quantity, price }],
  method,
});

describeIntegration('Checkout + PaymentGateway + InventoryService', registry, (services) => {
  it('completa el flujo y descuenta inventario', async () => {
    const trace = await validateFlow([
      { name: 'stockInicial', run: () => services.get('inventory').available('laptop') },
      { name: 'compra', run: () => services.get('checkout').checkout(order(2)), expect: (r) => expect(r.ok).toBeTrue() },
      {
        name: 'stockFinal',
        run: () => services.get('inventory').available('laptop'),
        expect: (r, ctx) => expect(r).toBe(ctx.stockInicial - 2),
      },
    ]);
    evidence.record('integration', { name: 'compra exitosa', steps: trace.map((t) => t.step) });
  });

  it('revierte la reserva cuando el pago es rechazado', async () => {
    const result = await services.get('checkout').checkout(order(1, 'expired_card'));
    expect(result).toEqual({ ok: false, reason: 'CARD_EXPIRED' });
    expect(services.get('inventory').available('laptop')).toBe(3);
  });

  it('revierte la reserva cuando la pasarela lanza un error', async () => {
    const payments = services.get('payments');
    payments.charge = createAdvancedSpy('charge', { failOn: [1], latencyMs: 2 });
    const result = await services.get('checkout').checkout(order());
    expect(result.reason).toBe('PAYMENT_ERROR');
    expect(services.get('inventory').available('laptop')).toBe(3);
  });

  it('no cobra si no hay existencias y libera lo ya reservado', async () => {
    const payments = services.get('payments');
    payments.charge = createAdvancedSpy('charge');
    const result = await services.get('checkout').checkout({
      items: [{ sku: 'mouse', quantity: 2, price: 10 }, { sku: 'laptop', quantity: 9, price: 1000 }],
      method: 'card',
    });
    expect(result.reason).toBe('OUT_OF_STOCK');
    expect(payments.charge.callCount()).toBe(0);
    expect(services.get('inventory').available('mouse')).toBe(10);
  });

  it('reserva antes de cobrar', async () => {
    const inventory = services.get('inventory');
    const payments = services.get('payments');
    inventory.reserve = createAdvancedSpy('reserve', { implementation: inventory.reserve.bind(inventory) });
    payments.charge = createAdvancedSpy('charge', { returnValue: { ok: true, transactionId: 'X' } });
    await services.get('checkout').checkout(order());
    expect(calledInOrder(inventory.reserve, payments.charge)).toBeTrue();
  });

  it('rechaza montos sobre el límite y pedidos vacíos', async () => {
    const checkout = services.get('checkout');
    expect((await checkout.checkout(order(2, 'card', 4000))).reason).toBe('LIMIT_EXCEEDED');
    await expectAsync(checkout.checkout({ items: [] })).toBeRejectedWithError(TypeError);
  });
});

describe('[integración] ciclo de vida del registro', () => {
  it('construye por dependencias y destruye en orden inverso', async () => {
    const local = new IntegrationRegistry()
      .register('b', () => 'B', { dependsOn: ['a'], setup: () => {}, teardown: () => {} })
      .register('a', () => 'A');
    await local.setupIntegration();
    await local.teardownIntegration();
    expect(local.lifecycle).toEqual(['setup:a', 'setup:b', 'teardown:b', 'teardown:a']);
    expect(() => local.get('a')).toThrowError(/no inicializado/);
  });

  it('detecta dependencias circulares, ausentes y duplicadas', () => {
    const circular = new IntegrationRegistry()
      .register('x', () => 1, { dependsOn: ['y'] })
      .register('y', () => 2, { dependsOn: ['x'] });
    expect(() => circular.resolveOrder()).toThrowError(/circular/);
    expect(() => new IntegrationRegistry().register('x', () => 1, { dependsOn: ['z'] }).resolveOrder())
      .toThrowError(/no registrada/);
    expect(() => circular.register('x', () => 1)).toThrowError(/duplicado/);
  });
});

describe('[espías] createAdvancedSpy', () => {
  it('registra argumentos y respeta returnSequence repitiendo el último valor', () => {
    const spy = createAdvancedSpy('seq', { returnSequence: ['a', 'b'] });
    expect([spy(1), spy(2), spy(3)]).toEqual(['a', 'b', 'b']);
    expect(spy.callCount()).toBe(3);
    expect(spy.calledWith(2)).toBeTrue();
    spy.reset();
    expect(spy.callCount()).toBe(0);
  });

  it('simula latencia dentro del rango e inyecta fallos en la llamada indicada', async () => {
    const spy = createAdvancedSpy('red', { returnValue: 'ok', latencyMs: [1, 5], failOn: [2] });
    await expectAsync(spy()).toBeResolvedTo('ok');
    await expectAsync(spy()).toBeRejectedWithError(/Fallo inyectado/);
    expect(spy.calls.map((c) => c.outcome)).toEqual(['returned', 'threw']);
    expect(spy.calls.every((c) => c.latencyMs >= 1 && c.latencyMs <= 5)).toBeTrue();
    evidence.record('spy', {
      name: 'latencia y fallos',
      calls: spy.calls.map((c) => ({ latencyMs: c.latencyMs, outcome: c.outcome })),
    });
  });

  it('failRate = 1 falla siempre con el error indicado', () => {
    const spy = createAdvancedSpy('caido', { failRate: 1, failWith: new RangeError('503') });
    expect(() => spy()).toThrowError(RangeError, '503');
  });
});

describe('[integración] AuthService', () => {
  it('autentica, rechaza y bloquea tras tres intentos', () => {
    const auth = new AuthService();
    auth.register('qa', 'secreto-123');
    expect(auth.login('qa', 'secreto-123').ok).toBeTrue();
    expect(auth.login('nadie', 'x').reason).toBe('INVALID_CREDENTIALS');
    for (let i = 0; i < 3; i += 1) auth.login('qa', 'mala');
    expect(auth.login('qa', 'secreto-123').reason).toBe('LOCKED');
    expect(auth.register('qa', 'otra-clave-1')).toBeFalse();
    expect(() => auth.register('a', 'corta')).toThrowError(TypeError);
  });
});

// Generación automática a partir de la firma de una función.
function sumaHasta(values, limit) {
  if (!Array.isArray(values) || values.some((v) => typeof v !== 'number') || !Number.isFinite(limit)) {
    throw new TypeError('firma inválida');
  }
  return values.filter((v) => v <= limit).reduce((a, b) => a + b, 0);
}
const signature = { params: ['number[]', 'number'], returnType: 'number' };
generateTypeBasedTests(sumaHasta, signature);

describe('[auto-tipos] buildTypeCases', () => {
  it('cubre valores válidos, de borde e inválidos', () => {
    const cases = buildTypeCases(signature);
    expect(new Set(cases.map((c) => c.kind))).toEqual(new Set(['valid', 'edge', 'invalid']));
    evidence.record('typeGeneration', { signature: JSON.stringify(signature), totalCases: cases.length });
  });

  it('rechaza tipos no soportados', () => {
    expect(() => buildTypeCases({ params: ['symbol'], returnType: 'number' })).toThrowError(/no soportado/);
  });
});
