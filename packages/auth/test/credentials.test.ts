import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  generateStoreCredentials,
  hashApiKey,
} from '../src/credentials.js';

const TEST_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('@aiem/auth credentials', () => {
  it('encrypts and decrypts webhook secrets cleanly', () => {
    const encrypted = encryptSecret('whsec_secret_value', TEST_KEY);
    expect(encrypted).not.toContain('whsec_secret_value');
    expect(decryptSecret(encrypted, TEST_KEY)).toBe('whsec_secret_value');
  });

  it('generates prefixed hashed API keys and encrypted webhook secrets', () => {
    const creds = generateStoreCredentials(TEST_KEY);
    expect(creds.rawApiKey.startsWith('aiem_live_')).toBe(true);
    expect(creds.keyHash).toBe(hashApiKey(creds.rawApiKey));
    expect(creds.rawWebhookSecret.startsWith('whsec_')).toBe(true);
    expect(decryptSecret(creds.webhookSecretEncrypted, TEST_KEY)).toBe(
      creds.rawWebhookSecret,
    );
  });
});
