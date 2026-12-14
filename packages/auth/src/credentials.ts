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

export function generateStoreCredentials(
  encryptionHexKey: string,
): GeneratedStoreCredentials {
  const rawApiKey = `aiem_live_${randomBytes(24).toString('hex')}`;
  const keyPrefix = rawApiKey.slice(0, 16);
  const keyHash = hashApiKey(rawApiKey);

  const rawWebhookSecret = `whsec_${randomBytes(24).toString('hex')}`;
  const webhookSecretEncrypted = encryptSecret(
    rawWebhookSecret,
    encryptionHexKey,
  );

  return {
    rawApiKey,
    keyPrefix,
    keyHash,
    rawWebhookSecret,
    webhookSecretEncrypted,
  };
}
