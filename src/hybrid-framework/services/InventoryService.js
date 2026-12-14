'use strict';
/** Inventario en memoria con reserva y liberación de unidades. */
class InventoryService {
  constructor(initialStock = {}) {
    this.stock = new Map(Object.entries(initialStock));
  }

  available(sku) {
    return this.stock.get(sku) || 0;
  }

  reserve(sku, quantity) {
    if (!Number.isInteger(quantity) || quantity <= 0) throw new TypeError('quantity debe ser un entero positivo');
    if (this.available(sku) < quantity) return false;
    this.stock.set(sku, this.available(sku) - quantity);
    return true;
  }

  release(sku, quantity) {
    this.stock.set(sku, this.available(sku) + quantity);
  }
}

module.exports = { InventoryService };
