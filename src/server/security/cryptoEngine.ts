import crypto from 'node:crypto';

// Ephemeral strong fallback in memory when MASTER_ENCRYPTION_KEY env var isn't set
// (never hardcode keys in source or config files).
const EPHEMERAL_MASTER_KEY = crypto.randomBytes(32);

function getMasterKeyBuffer(): Buffer {
  const envKey = process.env.MASTER_ENCRYPTION_KEY;
  if (envKey && envKey.length >= 16) {
    return crypto.createHash('sha256').update(envKey, 'utf8').digest();
  }
  return EPHEMERAL_MASTER_KEY;
}

/**
 * Derives an isolated 256-bit AES key per tenant via HKDF-SHA256.
 * A key derived for Tenant A cannot decrypt Tenant B's secrets or backups.
 */
export function deriveTenantKey(tenantId: string, tenantSalt?: string): Buffer {
  const safeTenant = String(tenantId || 'biz-default').trim();
  const salt = Buffer.from(tenantSalt || `salt:${safeTenant}`, 'utf8');
  const info = Buffer.from(`tg-pos:aes256gcm:tenant:${safeTenant}`, 'utf8');
  const derived = crypto.hkdfSync('sha256', getMasterKeyBuffer(), salt, info, 32);
  return Buffer.from(derived);
}

export function encryptForTenant(plaintext: string, tenantId: string, tenantSalt?: string): string {
  const key = deriveTenantKey(tenantId, tenantSalt);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(tenantId, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptForTenant(payload: string, tenantId: string, tenantSalt?: string): string {
  const parts = String(payload || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Şifreli veri formatı geçersiz.');
  }
  const [, ivB64, tagB64, dataB64] = parts;
  const key = deriveTenantKey(tenantId, tenantSalt);
  const iv = Buffer.from(ivB64, 'base64');
  const tag = Buffer.from(tagB64, 'base64');
  const encrypted = Buffer.from(dataB64, 'base64');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(tenantId, 'utf8'));
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
}

export function encryptBufferForTenant(data: Buffer, tenantId: string, tenantSalt?: string): Buffer {
  const key = deriveTenantKey(tenantId, tenantSalt);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(`backup:${tenantId}`, 'utf8'));
  const encrypted = Buffer.concat([cipher.update(data), cipher.final()]);
  const tag = cipher.getAuthTag();
  const magic = Buffer.from('TGBK01', 'ascii'); // 6 bytes
  return Buffer.concat([magic, iv, tag, encrypted]); // 6 + 12 + 16 + N
}

export function decryptBufferForTenant(blob: Buffer, tenantId: string, tenantSalt?: string): Buffer {
  if (blob.length < 35 || blob.subarray(0, 6).toString('ascii') !== 'TGBK01') {
    throw new Error('Şifreli yedek dosya başlığı geçersiz.');
  }
  const iv = blob.subarray(6, 18);
  const tag = blob.subarray(18, 34);
  const encrypted = blob.subarray(34);
  const key = deriveTenantKey(tenantId, tenantSalt);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(`backup:${tenantId}`, 'utf8'));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]);
}

// ============================================================================
// PCI-DSS ZERO-CARD-STORAGE GUARD
// ============================================================================

export function passesLuhnCheck(digits: string): boolean {
  if (!/^\d{13,19}$/.test(digits)) return false;
  let sum = 0;
  let alternate = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = digits.charCodeAt(i) - 48;
    if (alternate) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alternate = !alternate;
  }
  return sum % 10 === 0;
}

const FORBIDDEN_CARD_KEYS = new Set([
  'pan',
  'cardnumber',
  'card_number',
  'creditcard',
  'credit_card',
  'cvv',
  'cvc',
  'cid',
  'cvv2',
  'cvc2',
  'cardcvv',
  'cardpin',
  'card_pin',
  'pinblock',
  'pin_block',
  'track1',
  'track2',
  'magstripe',
  'magnetictrack',
  'magnetic_track',
  'cardexpiry',
  'card_expiry',
]);

// Fields that legitimately contain 13-15 digit numeric IDs (EAN-13 barcodes, GSM IMEI, tax IDs)
const SAFE_NUMERIC_IDENTIFIER_KEYS = new Set([
  'barcode',
  'packbarcode',
  'boxbarcode',
  'plucode',
  'manufacturercode',
  'serialorimei',
  'serial_or_imei',
  'taxnumber',
  'tax_number',
  'recipientvkn',
  'phone',
  'id',
  'productid',
  'saleid',
  'customerid',
  'idempotencykey',
  'sha256hash',
  'receiptno',
]);

function scanCardPayload(node: unknown, pathKey: string, depth: number): string | null {
  if (depth > 12 || node === null || node === undefined) return null;

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      const hit = scanCardPayload(node[i], pathKey, depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  if (typeof node === 'object') {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const normKey = k.toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (FORBIDDEN_CARD_KEYS.has(normKey) && v !== undefined && v !== null && String(v).trim() !== '') {
        return `PCI-DSS ihlali: '${k}' alanında ham kart/güvenlik verisi kabul edilmez.`;
      }
      const hit = scanCardPayload(v, normKey, depth + 1);
      if (hit) return hit;
    }
    return null;
  }

  if (typeof node === 'string') {
    const val = node.trim();
    if (!val || val.startsWith('data:image/') || val.startsWith('/assets/')) return null;

    // Track 1 / Track 2 magnetic stripe check
    if (/%B\d{13,19}\^[^^]+\^\d{4}/.test(val) || /;\d{13,19}=\d{4}/.test(val)) {
      return 'PCI-DSS ihlali: Manyetik şerit (Track 1/2) kart verisi sistemde işlenemez.';
    }

    if (SAFE_NUMERIC_IDENTIFIER_KEYS.has(pathKey)) {
      return null;
    }

    // Look for spaced/dashed/contiguous 13-19 digit PAN candidates
    const candidates = val.match(/(?:\d[\s-]?){13,19}/g);
    if (candidates) {
      for (const cand of candidates) {
        const digits = cand.replace(/[\s-]/g, '');
        if (digits.length >= 16 && digits.length <= 19 && passesLuhnCheck(digits)) {
          return 'PCI-DSS ihlali: Ham kredi kartı numarası (PAN) sistemde saklanamaz veya işlenemez.';
        }
        // In card/payment/reference fields, also catch 13-15 digit Luhn-valid Visa/Amex PANs
        if (
          digits.length >= 13 &&
          digits.length <= 15 &&
          (pathKey === 'reference' || pathKey === 'note' || pathKey === 'notes' || pathKey === 'reason' || pathKey === 'card' || pathKey === 'token') &&
          /^(?:3[47]|4|5[1-5]|6)/.test(digits) &&
          passesLuhnCheck(digits)
        ) {
          return 'PCI-DSS ihlali: Ham kart numarası (PAN) yerine maskeli veya tokenize referans kullanın.';
        }
      }
    }
  }

  return null;
}

export function findRawCardDataViolation(payload: unknown): string | null {
  return scanCardPayload(payload, '', 0);
}

// ============================================================================
// LOG & AUDIT SENSITIVE FIELD REDACTOR
// ============================================================================

const SENSITIVE_LOG_KEYS = new Set([
  'password',
  'passwordhash',
  'password_hash',
  'passwordsalt',
  'password_salt',
  'pin',
  'token',
  'accesstoken',
  'access_token',
  'secret',
  'totpsecret',
  'totp_secret_enc',
  'apikey',
  'api_key',
  'apisecret',
  'webhooksecret',
  'authorization',
  'cvv',
  'cvc',
  'cid',
  'pan',
  'cardnumber',
  'card_number',
]);

export function redactSensitiveData(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveData(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const norm = k.toLowerCase().replace(/[^a-z0-9_]/g, '');
      if (SENSITIVE_LOG_KEYS.has(norm)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitiveData(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

// ============================================================================
// RFC 6238 TOTP MFA (PURE NODE CRYPTO - NO EXTERNAL DEPS)
// ============================================================================

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str: string): Buffer {
  const clean = str.toUpperCase().replace(/=+$/, '').replace(/\s+/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) throw new Error('Geçersiz Base32 TOTP anahtarı');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

export function computeTotpCode(secretBase32: string, timeMs = Date.now(), stepSec = 30): string {
  const key = base32Decode(secretBase32);
  const counter = Math.floor(timeMs / 1000 / stepSec);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter), 0);

  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(codeInt % 1_000_000).padStart(6, '0');
}

export function verifyTotpToken(secretBase32: string, token: string, windowSteps = 1, nowMs = Date.now()): boolean {
  const cleanCode = String(token || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanCode)) return false;

  for (let offset = -windowSteps; offset <= windowSteps; offset++) {
    const candidate = computeTotpCode(secretBase32, nowMs + offset * 30_000);
    const a = Buffer.from(candidate, 'utf8');
    const b = Buffer.from(cleanCode, 'utf8');
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return true;
    }
  }
  return false;
}

export function buildOtpAuthUri(options: { issuer: string; accountName: string; secret: string }): string {
  const issuer = encodeURIComponent(options.issuer);
  const acct = encodeURIComponent(options.accountName);
  return `otpauth://totp/${issuer}:${acct}?secret=${options.secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
}

// ============================================================================
// HMAC WEBHOOK SIGNATURE & REPLAY VERIFICATION
// ============================================================================

export function signHmacSha256(payload: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload, 'utf8').digest('hex');
}

export function verifyWebhookHmac(options: {
  rawBody: string;
  signature: string;
  timestampMs: number;
  secret: string;
  maxSkewMs?: number;
  nowMs?: number;
}): { ok: boolean; reason?: string } {
  const now = options.nowMs ?? Date.now();
  const maxSkew = options.maxSkewMs ?? 300_000;
  if (!Number.isFinite(options.timestampMs) || Math.abs(now - options.timestampMs) > maxSkew) {
    return { ok: false, reason: 'Webhook zaman damgası geçersiz veya replay penceresi dışında.' };
  }
  const signedPayload = `${options.timestampMs}.${options.rawBody}`;
  const expected = signHmacSha256(signedPayload, options.secret);
  const provided = String(options.signature || '').replace(/^sha256=/i, '').trim().toLowerCase();
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(provided, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { ok: false, reason: 'Webhook HMAC imzası doğrulanamadı.' };
  }
  return { ok: true };
}
