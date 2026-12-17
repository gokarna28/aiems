import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ConnectorCapabilities, StorePlatform } from '@aiem/types';

export * from './woocommerce.js';

export const DEFAULT_PLATFORM_CAPABILITIES: Record<
  StorePlatform,
  ConnectorCapabilities
> = {
  woocommerce: {
    readProducts: true,
    readOrders: true,
    readInventory: true,
    readCustomers: true,
    writeDiscounts: true,
    writeInventory: true,
    writeOrders: true,
    webhooks: true,
  },
  shopify: {
    readProducts: true,
    readOrders: true,
    readInventory: true,
    readCustomers: true,
    writeDiscounts: true,
    writeInventory: true,
    writeOrders: false,
    webhooks: true,
  },
  laravel: {
    readProducts: true,
    readOrders: true,
    readInventory: true,
    readCustomers: false,
    writeDiscounts: false,
    writeInventory: false,
    writeOrders: false,
    webhooks: true,
  },
  nextjs: {
    readProducts: true,
    readOrders: true,
    readInventory: true,
    readCustomers: false,
    writeDiscounts: false,
    writeInventory: false,
    writeOrders: false,
    webhooks: true,
  },
  custom: {
    readProducts: true,
    readOrders: true,
    readInventory: true,
    readCustomers: false,
    writeDiscounts: false,
    writeInventory: false,
    writeOrders: false,
    webhooks: true,
  },
  other: {
    readProducts: true,
    readOrders: true,
    readInventory: false,
    readCustomers: false,
    writeDiscounts: false,
    writeInventory: false,
    writeOrders: false,
    webhooks: true,
  },
  sandbox: {
    readProducts: true,
    readOrders: true,
    readInventory: true,
    readCustomers: true,
    writeDiscounts: true,
    writeInventory: true,
    writeOrders: true,
    webhooks: true,
  },
};

export function signWebhookPayload(
  payload: string,
  secret: string,
  timestampSeconds: number,
): string {
  const signedContent = `${timestampSeconds}.${payload}`;
  return createHmac('sha256', secret).update(signedContent).digest('hex');
}

export function verifyWebhookSignature(options: {
  payload: string;
  signature: string;
  secret: string;
  timestampSeconds: number;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): boolean {
  const {
    payload,
    signature,
    secret,
    timestampSeconds,
    nowSeconds = Math.floor(Date.now() / 1000),
    toleranceSeconds = 300,
  } = options;

  if (Math.abs(nowSeconds - timestampSeconds) > toleranceSeconds) {
    return false;
  }

  const expected = signWebhookPayload(payload, secret, timestampSeconds);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(signature, 'utf8');

  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, providedBuf);
}
