'use strict';
/** Autenticación en memoria: hash con scrypt y bloqueo tras 3 intentos fallidos. */
const crypto = require('node:crypto');

const MAX_ATTEMPTS = 3;

class AuthService {
  constructor() {
    this.users = new Map();
  }

  register(user, password) {
    if (typeof user !== 'string' || typeof password !== 'string' || password.length < 8) {
      throw new TypeError('usuario y contraseña (8+ caracteres) son obligatorios');
    }
    if (this.users.has(user)) return false;
    const salt = crypto.randomBytes(16);
    this.users.set(user, { salt, hash: crypto.scryptSync(password, salt, 32), attempts: 0 });
    return true;
  }

  login(user, password) {
    const record = this.users.get(user);
    if (!record || typeof password !== 'string') return { ok: false, reason: 'INVALID_CREDENTIALS' };
    if (record.attempts >= MAX_ATTEMPTS) return { ok: false, reason: 'LOCKED' };
    if (!crypto.timingSafeEqual(record.hash, crypto.scryptSync(password, record.salt, 32))) {
      record.attempts += 1;
      return { ok: false, reason: 'INVALID_CREDENTIALS' };
    }
    record.attempts = 0;
    return { ok: true, token: crypto.randomBytes(12).toString('hex') };
  }
}

module.exports = { AuthService };
