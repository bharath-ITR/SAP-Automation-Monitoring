const crypto = require('crypto');
const env = require('../config/env');

const ALGO = 'aes-256-gcm';

function getKey() {
  const secret = env.jwt.secret || 'sap_monitoring_dev_secret_change_me';
  return crypto.createHash('sha256').update(String(secret)).digest();
}

/**
 * Encrypt sensitive string (e.g., per-system SAP password) at rest using AES-256-GCM.
 */
function encryptSecret(plainText) {
  const str = String(plainText || '');
  if (!str) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv(ALGO, getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(str, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

/**
 * Decrypt AES-256-GCM stored secret. Returns '' if empty or invalid.
 */
function decryptSecret(payload) {
  const str = String(payload || '').trim();
  if (!str) return '';
  const parts = str.split(':');
  if (parts.length !== 3) return '';
  try {
    const [ivHex, tagHex, dataHex] = parts;
    const decipher = crypto.createDecipheriv(ALGO, getKey(), Buffer.from(ivHex, 'hex'));
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(dataHex, 'hex')), decipher.final()]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

/**
 * Mask a username for safe UI display (e.g., RDTS9244 -> RD****44).
 */
function maskIdentifier(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (s.length <= 2) return '*'.repeat(s.length);
  if (s.length <= 4) return `${s[0]}${'*'.repeat(s.length - 2)}${s[s.length - 1]}`;
  return `${s.slice(0, 2)}${'*'.repeat(Math.min(6, s.length - 4))}${s.slice(-2)}`;
}

module.exports = {
  encryptSecret,
  decryptSecret,
  maskIdentifier,
};
