/**
 * crypto.js - Utilidades criptográficas para el prototipo.
 * Usa Web Crypto API (PBKDF2-SHA256 + HMAC-SHA1 para TOTP).
 * NOTA: En producción, la autenticación debe validarse en servidor.
 */
(function () {
  'use strict';

  const enc = new TextEncoder();

  function bufToBase64(buf) {
    const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin);
  }

  function base64ToBuf(b64) {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function randomBytes(n) {
    const b = new Uint8Array(n);
    crypto.getRandomValues(b);
    return b;
  }

  function randomId(prefix) {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
    const bytes = randomBytes(12);
    let out = '';
    for (let i = 0; i < bytes.length; i++) out += chars[bytes[i] % chars.length];
    return (prefix || 'id_') + out;
  }

  async function sha256Hex(text) {
    const digest = await crypto.subtle.digest('SHA-256', enc.encode(text));
    return Array.from(new Uint8Array(digest)).map(b => b.toString(16).padStart(2, '0')).join('');
  }

  async function hashPassword(password, saltB64, iterations) {
    const salt = saltB64 ? base64ToBuf(saltB64) : randomBytes(16);
    const iters = iterations || 120000;
    const keyMaterial = await crypto.subtle.importKey(
      'raw', enc.encode(password), { name: 'PBKDF2' }, false, ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: salt, iterations: iters, hash: 'SHA-256' },
      keyMaterial,
      256
    );
    return {
      hash: bufToBase64(bits),
      salt: bufToBase64(salt),
      iterations: iters,
      algo: 'PBKDF2-SHA256'
    };
  }

  async function verifyPassword(password, record) {
    if (!record || !record.passwordHash || !record.passwordSalt) return false;
    const result = await hashPassword(password, record.passwordSalt, record.passwordIterations || 120000);
    // Comparación en tiempo constante sobre strings base64 de igual longitud
    return constantTimeEqual(result.hash, record.passwordHash);
  }

  function constantTimeEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string') return false;
    const aa = enc.encode(a);
    const bb = enc.encode(b);
    if (aa.length !== bb.length) return false;
    let diff = 0;
    for (let i = 0; i < aa.length; i++) diff |= aa[i] ^ bb[i];
    return diff === 0;
  }

  // ---- TOTP (RFC 6238) ----
  const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

  function base32Encode(bytes) {
    let bits = 0;
    let value = 0;
    let out = '';
    for (let i = 0; i < bytes.length; i++) {
      value = (value << 8) | bytes[i];
      bits += 8;
      while (bits >= 5) {
        out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }
    if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
    return out;
  }

  function base32Decode(str) {
    const clean = (str || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
    let bits = 0;
    let value = 0;
    const out = [];
    for (let i = 0; i < clean.length; i++) {
      const idx = BASE32_ALPHABET.indexOf(clean[i]);
      if (idx === -1) continue;
      value = (value << 5) | idx;
      bits += 5;
      if (bits >= 8) {
        out.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }
    return new Uint8Array(out);
  }

  function generateTotpSecret() {
    return base32Encode(randomBytes(20));
  }

  async function hmacSha1(keyBytes, msgBytes) {
    const key = await crypto.subtle.importKey(
      'raw', keyBytes, { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']
    );
    const sig = await crypto.subtle.sign('HMAC', key, msgBytes);
    return new Uint8Array(sig);
  }

  async function totpCode(secretBase32, timestampMs) {
    const key = base32Decode(secretBase32);
    const counter = Math.floor((timestampMs || Date.now()) / 30000);
    const msg = new Uint8Array(8);
    // counter de 64 bits (big-endian) - solo 32 bits bajos para este caso
    let tmp = counter;
    for (let i = 7; i >= 0; i--) { msg[i] = tmp & 0xff; tmp = Math.floor(tmp / 256); }
    const hmac = await hmacSha1(key, msg);
    const offset = hmac[hmac.length - 1] & 0x0f;
    const binary = ((hmac[offset] & 0x7f) << 24) |
                   ((hmac[offset + 1] & 0xff) << 16) |
                   ((hmac[offset + 2] & 0xff) << 8) |
                   (hmac[offset + 3] & 0xff);
    return String(binary % 1000000).padStart(6, '0');
  }

  async function verifyTotp(secretBase32, code, window) {
    const clean = String(code || '').replace(/\s/g, '');
    if (!/^\d{6}$/.test(clean)) return false;
    const w = typeof window === 'number' ? window : 1;
    const now = Date.now();
    for (let i = -w; i <= w; i++) {
      const expected = await totpCode(secretBase32, now + i * 30000);
      if (constantTimeEqual(clean, expected)) return true;
    }
    return false;
  }

  function buildOtpAuthUri(secret, account, issuer) {
    const label = encodeURIComponent((issuer || 'AuroraStays') + ':' + (account || 'usuario'));
    const iss = encodeURIComponent(issuer || 'AuroraStays');
    return `otpauth://totp/${label}?secret=${encodeURIComponent(secret)}&issuer=${iss}&algorithm=SHA1&digits=6&period=30`;
  }

  window.AuroraCrypto = {
    bufToBase64, base64ToBuf, randomBytes, randomId, sha256Hex,
    hashPassword, verifyPassword, constantTimeEqual,
    generateTotpSecret, totpCode, verifyTotp, buildOtpAuthUri
  };
})();