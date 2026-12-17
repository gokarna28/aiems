import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';

export interface GeneratedStoreCredentials {
  rawApiKey: string;
  keyPrefix: string;
  keyHash: string;
  rawWebhookSecret: string;
  webhookSecretEncrypted: string;
}

export function hashApiKey(rawKey: string): string {
  return createHash('sha256').update(rawKey).digest('hex');
}

export function encryptSecret(plaintext: string, hexKey: string): string {
  const key = Buffer.from(hexKey, 'hex');
  if (key.length !== 32) {
    throw new Error('Encryption key must be 32 bytes (64 hex chars)');
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext: string, hexKey: string): string {
  const key = Buffer.from(hexKey, 'hex');
  if (key.length !== 32) {
    throw new Error('Encryption key must be 32 bytes (64 hex chars)');
  }
  const parts = ciphertext.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted secret format');
  }
  const [ivHex, tagHex, dataHex] = parts as [string, string, string];
  const decipher = createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(ivHex, 'hex'),
  );
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

const PAIRING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const PAIRING_CODE_LENGTH = 12;

export function generatePairingCode(): string {
  const bytes = randomBytes(PAIRING_CODE_LENGTH);
  let raw = '';
  for (let i = 0; i < PAIRING_CODE_LENGTH; i += 1) {
    raw += PAIRING_CODE_ALPHABET[bytes[i]! % PAIRING_CODE_ALPHABET.length];
  }
  return `AIEM-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

export function normalizePairingCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function hashPairingCode(input: string): string {
  return createHash('sha256')
    .update(normalizePairingCode(input))
    .digest('hex');
}

export function generateWebhookSecret(encryptionHexKey: string): {
  rawWebhookSecret: string;
  webhookSecretEncrypted: string;
} {
  const rawWebhookSecret = `whsec_${randomBytes(24).toString('hex')}`;
  return {
    rawWebhookSecret,
    webhookSecretEncrypted: encryptSecret(
      rawWebhookSecret,
      encryptionHexKey,
    ),
  };
}

export function generateStoreCredentials(
  encryptionHexKey: string,
): GeneratedStoreCredentials {
  const rawApiKey = `aiem_live_${randomBytes(24).toString('hex')}`;
  const keyPrefix = rawApiKey.slice(0, 16);
  const keyHash = hashApiKey(rawApiKey);
  const { rawWebhookSecret, webhookSecretEncrypted } =
    generateWebhookSecret(encryptionHexKey);

  return {
    rawApiKey,
    keyPrefix,
    keyHash,
    rawWebhookSecret,
    webhookSecretEncrypted,
  };
}
