import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLATFORM_CAPABILITIES,
  signWebhookPayload,
  verifyWebhookSignature,
} from '../src/index.js';

describe('@aiem/integration-sdk', () => {
  it('signs and verifies valid webhook payloads within replay window', () => {
    const payload = JSON.stringify({ eventId: 'evt_1', totalCents: 1200 });
    const secret = 'whsec_test_secret';
    const ts = 1_765_000_000;
    const sig = signWebhookPayload(payload, secret, ts);

    expect(
      verifyWebhookSignature({
        payload,
        signature: sig,
        secret,
        timestampSeconds: ts,
        nowSeconds: ts + 60,
      }),
    ).toBe(true);

    expect(
      verifyWebhookSignature({
        payload,
        signature: sig,
        secret,
        timestampSeconds: ts,
        nowSeconds: ts + 600,
      }),
    ).toBe(false);
  });

  it('provides platform capability defaults', () => {
    expect(DEFAULT_PLATFORM_CAPABILITIES.woocommerce.readOrders).toBe(true);
    expect(DEFAULT_PLATFORM_CAPABILITIES.custom.writeDiscounts).toBe(false);
  });
});
