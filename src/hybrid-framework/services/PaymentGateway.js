'use strict';
/** Pasarela de pagos simulada (no realiza cobros reales). */
class PaymentGateway {
  constructor({ limit = 10000 } = {}) {
    this.limit = limit;
    this.sequence = 0;
  }

  async charge(amount, method) {
    if (typeof amount !== 'number' || !(amount > 0)) throw new TypeError('amount debe ser un número positivo');
    if (method === 'expired_card') return { ok: false, reason: 'CARD_EXPIRED' };
    if (amount > this.limit) return { ok: false, reason: 'LIMIT_EXCEEDED' };
    this.sequence += 1;
    return { ok: true, transactionId: `TX-${this.sequence}` };
  }
}

module.exports = { PaymentGateway };
