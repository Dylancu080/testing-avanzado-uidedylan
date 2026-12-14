'use strict';
/** Orquesta la compra: reserva inventario, cobra y deshace la reserva si algo falla. */
class CheckoutService {
  constructor({ inventory, payments }) {
    this.inventory = inventory;
    this.payments = payments;
  }

  async checkout({ items, method }) {
    if (!Array.isArray(items) || items.length === 0) throw new TypeError('items debe ser un arreglo no vacío');
    const reserved = [];
    const rollback = () => reserved.forEach((i) => this.inventory.release(i.sku, i.quantity));

    for (const item of items) {
      if (!this.inventory.reserve(item.sku, item.quantity)) {
        rollback();
        return { ok: false, reason: 'OUT_OF_STOCK', sku: item.sku };
      }
      reserved.push(item);
    }

    const total = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    try {
      const payment = await this.payments.charge(total, method);
      if (!payment.ok) {
        rollback();
        return { ok: false, reason: payment.reason };
      }
      return { ok: true, total, transactionId: payment.transactionId };
    } catch (error) {
      rollback();
      return { ok: false, reason: 'PAYMENT_ERROR', detail: error.message };
    }
  }
}

module.exports = { CheckoutService };
