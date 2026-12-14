'use strict';
/**
 * Factores del e-commerce. Por nivel: [probabilidad de fallo previa (juicio experto), impacto de negocio 1-10].
 * Son supuestos de ejemplo, no datos de producción.
 */
const PROFILE = {
  region: {
    Norteamerica: [0.02, 8], Latinoamerica: [0.05, 6], Europa: [0.03, 8], Asia: [0.04, 7], Oceania: [0.02, 4],
  },
  envio: {
    Estandar: [0.02, 5], Express: [0.04, 7], MismoDia: [0.08, 8], Internacional: [0.1, 7], RecogidaTienda: [0.03, 3],
  },
  cliente: {
    Nuevo: [0.05, 7], Recurrente: [0.02, 7], VIP: [0.03, 10], Mayorista: [0.06, 9], Invitado: [0.07, 4],
  },
  pago: {
    TarjetaCredito: [0.03, 9], TarjetaDebito: [0.03, 8], PayPal: [0.05, 7], Transferencia: [0.06, 5], Cripto: [0.12, 4],
  },
  peso: {
    Ligero: [0.01, 4], Medio: [0.02, 5], Pesado: [0.07, 7],
  },
};

const FACTORS = Object.fromEntries(Object.entries(PROFILE).map(([factor, levels]) => [factor, Object.keys(levels)]));

module.exports = { PROFILE, FACTORS };
