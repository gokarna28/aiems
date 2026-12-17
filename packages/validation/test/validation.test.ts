import { describe, expect, it } from 'vitest';
import {
  completePairingSchema,
  createOrganizationSchema,
  createStoreSchema,
  normalizeStoreDomain,
  triggerSyncSchema,
  webhookEnvelopeSchema,
  woocommerceConnectSchema,
} from '../src/index.js';

describe('@aiem/validation', () => {
  it('validates createOrganizationSchema', () => {
    const parsed = createOrganizationSchema.parse({
      name: 'Acme Commerce',
      slug: 'acme-commerce',
    });
    expect(parsed.slug).toBe('acme-commerce');
    expect(() =>
      createOrganizationSchema.parse({ name: 'Bad', slug: 'Bad Slug!' }),
    ).toThrow();
  });

  it('normalizes currency on createStoreSchema', () => {
    const parsed = createStoreSchema.parse({
      name: 'Main Shop',
      platform: 'woocommerce',
      domain: 'shop.example.com',
      currency: 'usd',
    });
    expect(parsed.currency).toBe('USD');
    expect(parsed.timezone).toBe('UTC');
  });

  it('normalizes store website URLs to domains', () => {
    expect(normalizeStoreDomain('https://www.Shop.Example.com/path')).toBe(
      'shop.example.com',
    );
    expect(normalizeStoreDomain('shop.example.com')).toBe('shop.example.com');
    expect(normalizeStoreDomain('http://localhost:8080')).toBe('localhost');
    expect(normalizeStoreDomain('ftp://shop.example.com')).toBeNull();
    expect(normalizeStoreDomain('not a url')).toBeNull();
  });

  it('accepts websiteUrl or domain on createStoreSchema', () => {
    const byUrl = createStoreSchema.parse({
      name: 'Main Shop',
      platform: 'woocommerce',
      websiteUrl: 'https://shop.example.com',
    });
    expect(byUrl.platform).toBe('woocommerce');
    const byDomain = createStoreSchema.parse({
      name: 'Main Shop',
      platform: 'woocommerce',
      domain: 'shop.example.com',
    });
    expect(byDomain.domain).toBe('shop.example.com');
    expect(() =>
      createStoreSchema.parse({
        name: 'Main Shop',
        platform: 'woocommerce',
        websiteUrl: 'not a url',
      }),
    ).toThrow();
  });

  it('validates completePairingSchema', () => {
    const parsed = completePairingSchema.parse({
      code: 'AIEM-AAAA-BBBB-CCCC',
      siteUrl: 'https://shop.example.com',
    });
    expect(parsed.code).toBe('AIEM-AAAA-BBBB-CCCC');
    expect(() => completePairingSchema.parse({ code: 'short' })).toThrow();
  });

  it('validates webhookEnvelopeSchema', () => {
    const parsed = webhookEnvelopeSchema.parse({
      eventId: 'evt_123',
      eventType: 'order.created',
      occurredAt: '2026-12-14T12:00:00.000Z',
      sourceObjectId: 'ord_456',
      payload: { totalCents: 2500 },
    });
    expect(parsed.schemaVersion).toBe('2026-12-01');
  });

  it('validates WooCommerce connect and sync trigger schemas', () => {
    const connect = woocommerceConnectSchema.parse({
      consumerKey: 'ck_test_12345',
      consumerSecret: 'cs_test_67890',
    });
    expect(connect.consumerKey).toBe('ck_test_12345');
    expect(() =>
      woocommerceConnectSchema.parse({
        consumerKey: 'bad key!',
        consumerSecret: 'cs_test_67890',
      }),
    ).toThrow();
    expect(() =>
      woocommerceConnectSchema.parse({
        consumerKey: 'ck_test_12345',
        consumerSecret: 'cs_test_67890',
        extra: true,
      }),
    ).toThrow();
    expect(triggerSyncSchema.parse({}).syncType).toBe('incremental');
    expect(triggerSyncSchema.parse({ syncType: 'full' }).syncType).toBe('full');
  });
});
