import { describe, expect, it } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  generatePairingCode,
  generateStoreCredentials,
  hashApiKey,
  hashPairingCode,
  normalizePairingCode,
} from '../src/credentials.js';
import { slugifyWorkspaceName } from '../src/workspace.js';

const TEST_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

describe('@aiem/auth credentials', () => {
  it('encrypts and decrypts webhook secrets cleanly', () => {
    const encrypted = encryptSecret('whsec_secret_value', TEST_KEY);
    expect(encrypted).not.toContain('whsec_secret_value');
    expect(decryptSecret(encrypted, TEST_KEY)).toBe('whsec_secret_value');
  });

  it('generates formatted pairing codes and hashes them after normalization', () => {
    const code = generatePairingCode();
    expect(code).toMatch(/^AIEM-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
    expect(normalizePairingCode(code.toLowerCase())).toBe(
      code.replace(/-/g, ''),
    );
    expect(hashPairingCode(code)).toBe(
      hashPairingCode(code.toLowerCase().replace(/-/g, ' ')),
    );
  });

  it('creates safe workspace slugs', () => {
    expect(slugifyWorkspaceName('  Acme Commerce!  ')).toBe('acme-commerce');
    expect(slugifyWorkspaceName('!!!')).toBe('workspace');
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
