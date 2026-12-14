'use strict';
/** Servidor local del dashboard: sirve la interfaz y los JSON de data/. */
const path = require('node:path');
const express = require('express');
const { DATA_DIR } = require('../src/utils/io');

function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.get('/api/health', (req, res) => res.json({ status: 'ok' }));
  app.use('/data', express.static(DATA_DIR, { etag: false, cacheControl: false }));
  app.use(express.static(path.join(__dirname)));
  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  // Solo escucha en localhost: el dashboard no se expone a la red.
  createApp().listen(port, '127.0.0.1', (error) => {
    if (error) throw error;
    console.log(`Dashboard disponible en http://localhost:${port}`);
  });
}

module.exports = { createApp };
