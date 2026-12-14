import { describe, expect, it } from 'vitest';
import {
  createOrganizationSchema,
  createStoreSchema,
  webhookEnvelopeSchema,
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
});
