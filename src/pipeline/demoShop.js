'use strict';
/** Tienda de demostración (en memoria) sobre la que actúan las pruebas codeless. */
const express = require('express');
const { AuthService } = require('../hybrid-framework/services/AuthService');
const { InventoryService } = require('../hybrid-framework/services/InventoryService');
const { PaymentGateway } = require('../hybrid-framework/services/PaymentGateway');
const { CheckoutService } = require('../hybrid-framework/services/CheckoutService');

const PAGE = `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Tienda Demo</title></head>
<body><h1>Tienda Demo</h1>
<form id="login-form"><input id="user"><input id="password" type="password"><button id="login-btn">Entrar</button></form>
<button id="checkout-btn">Comprar</button></body></html>`;

function createShop() {
  const app = express();
  app.use(express.json());
  const auth = new AuthService();
  auth.register('demo', 'demo-pass-123'); // credencial ficticia de la tienda de prueba
  const inventory = new InventoryService({ laptop: 5 });
  const checkout = new CheckoutService({ inventory, payments: new PaymentGateway({ limit: 5000 }) });
  const sessions = new Set();

  app.get('/', (req, res) => res.type('html').send(PAGE));
  app.get('/api/stock/:sku', (req, res) => res.json({ sku: req.params.sku, available: inventory.available(req.params.sku) }));
  app.post('/api/login', (req, res) => {
    const result = auth.login(req.body.user, req.body.password);
    if (result.ok) sessions.add(result.token);
    res.status(result.ok ? 200 : 401).json(result);
  });
  app.post('/api/checkout', async (req, res) => {
    if (!sessions.has(req.get('x-session'))) return res.status(401).json({ ok: false, reason: 'NO_SESSION' });
    const result = await checkout.checkout(req.body);
    return res.status(result.ok ? 200 : 409).json(result);
  });
  return app;
}

module.exports = { createShop };
