import {
  BadRequestException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { encryptSecret } from '@aiem/auth/credentials';
import { signWooCommerceWebhookPayload } from '@aiem/integration-sdk';
import { IngestController } from '../src/modules/ingest/ingest.controller';

const TEST_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const SECRET = 'whsec_woocommerce_test_secret';
const STORE_ID = '11111111-1111-4111-8111-111111111111';
const ENV = {
  NODE_ENV: 'test' as const,
  DATABASE_URL: 'postgresql://aiem:aiem_dev_password@localhost:5432/aiem',
  REDIS_URL: 'redis://localhost:6379',
  BETTER_AUTH_SECRET: 'test-secret-key-at-least-16-chars',
  BETTER_AUTH_URL: 'http://localhost:3000',
  CREDENTIALS_ENCRYPTION_KEY: TEST_KEY,
  API_PORT: 4000,
  WEB_URL: 'http://localhost:3000',
  STRIPE_SECRET_KEY: '',
  STRIPE_WEBHOOK_SECRET: '',
  FORAGER_ACCOUNT_ID: '',
  FORAGER_API_KEY: '',
};

function selectChain(result: unknown[]) {
  const chain: Record<string, unknown> = {};
  chain.from = () => chain;
  chain.where = () => chain;
  chain.limit = () => Promise.resolve(result);
  return chain;
}

function makeController(options: {
  storePlatform?: string;
  webhookSecretEncrypted?: string | null;
  inserted?: Array<{ id: string }>;
  enqueue?: jest.Mock;
} = {}) {
  const selectResults = [
    [
      {
        organizationId: 'org-1',
        platform: options.storePlatform ?? 'woocommerce',
      },
    ],
    [
      {
        webhookSecretEncrypted:
          options.webhookSecretEncrypted === undefined
            ? encryptSecret(SECRET, TEST_KEY)
            : options.webhookSecretEncrypted,
      },
    ],
  ];
  const select = jest.fn().mockImplementation(() =>
    selectChain(selectResults.shift() ?? []),
  );
  const insertValues = jest.fn();
  const onConflictDoNothing = jest.fn();
  const returning = jest
    .fn()
    .mockResolvedValue(options.inserted ?? [{ id: 'event-row-1' }]);
  onConflictDoNothing.mockReturnValue({ returning });
  insertValues.mockReturnValue({ onConflictDoNothing });
  const insert = jest.fn().mockReturnValue({ values: insertValues });
  const updateSets: Array<Record<string, unknown>> = [];
  const update = jest.fn().mockImplementation(() => ({
    set: (payload: Record<string, unknown>) => {
      updateSets.push(payload);
      return { where: jest.fn().mockResolvedValue(undefined) };
    },
  }));
  const enqueue = options.enqueue ?? jest.fn().mockResolvedValue(undefined);
  const controller = new IngestController(
    { select, insert, update } as never,
    ENV,
    { enqueue } as never,
  );
  return { controller, insertValues, updateSets, enqueue };
}

const RAW_BODY = JSON.stringify({
  id: 42,
  status: 'processing',
  billing: { email: 'customer@example.com', first_name: 'Ada' },
  line_items: [{ name: 'Secret product' }],
});
const SIGNATURE = signWooCommerceWebhookPayload(RAW_BODY, SECRET);

function request(raw = RAW_BODY) {
  return {
    rawBody: Buffer.from(raw),
    body: JSON.parse(raw),
  } as never;
}

describe('IngestController WooCommerce webhooks', () => {
  it('verifies the WooCommerce signature and stores only minimal trigger metadata', async () => {
    const ctx = makeController();
    const result = await ctx.controller.receiveWebhook(
      STORE_ID,
      undefined,
      undefined,
      request(),
      SIGNATURE,
      'order.updated',
      'delivery-1',
    );

    expect(result).toMatchObject({
      accepted: true,
      duplicate: false,
      queued: true,
      provider: 'woocommerce',
      storeId: STORE_ID,
      eventId: 'delivery-1',
      eventType: 'woocommerce.order.updated',
    });
    expect(ctx.insertValues).toHaveBeenCalledWith(
      expect.objectContaining({
        organizationId: 'org-1',
        storeId: STORE_ID,
        eventId: 'delivery-1',
        eventType: 'woocommerce.order.updated',
        sourceObjectId: '42',
        status: 'received',
      }),
    );
    const stored = ctx.insertValues.mock.calls[0]![0] as Record<string, unknown>;
    const payloadJson = stored.payloadJson as Record<string, unknown>;
    expect(payloadJson).toEqual({
      provider: 'woocommerce',
      topic: 'order.updated',
      resourceId: '42',
    });
    expect(JSON.stringify(stored)).not.toContain('customer@example.com');
    expect(JSON.stringify(stored)).not.toContain('Secret product');
    expect(ctx.enqueue).toHaveBeenCalledWith(
      expect.objectContaining({
        eventRowId: 'event-row-1',
        organizationId: 'org-1',
        storeId: STORE_ID,
        eventId: 'delivery-1',
        eventType: 'woocommerce.order.updated',
      }),
    );
    expect(ctx.updateSets).toContainEqual(
      expect.objectContaining({ status: 'queued' }),
    );
  });

  it('rejects an invalid WooCommerce signature and stores nothing', async () => {
    const ctx = makeController();
    await expect(
      ctx.controller.receiveWebhook(
        STORE_ID,
        undefined,
        undefined,
        request(),
        signWooCommerceWebhookPayload(RAW_BODY, 'wrong-secret'),
        'order.updated',
        'delivery-1',
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
    expect(ctx.insertValues).not.toHaveBeenCalled();
    expect(ctx.enqueue).not.toHaveBeenCalled();
  });

  it('deduplicates repeated WooCommerce deliveries by delivery id', async () => {
    const ctx = makeController({ inserted: [] });
    const result = await ctx.controller.receiveWebhook(
      STORE_ID,
      undefined,
      undefined,
      request(),
      SIGNATURE,
      'order.updated',
      'delivery-1',
    );
    expect(result).toMatchObject({
      accepted: true,
      duplicate: true,
      queued: false,
    });
    expect(ctx.enqueue).not.toHaveBeenCalled();
    expect(ctx.updateSets).toHaveLength(0);
  });

  it('stores variation parent metadata without the raw product payload', async () => {
    const variationBody = JSON.stringify({
      id: 77,
      type: 'variation',
      parent_id: 55,
      name: 'Secret shirt',
    });
    const ctx = makeController();
    await ctx.controller.receiveWebhook(
      STORE_ID,
      undefined,
      undefined,
      request(variationBody),
      signWooCommerceWebhookPayload(variationBody, SECRET),
      'product.updated',
      'delivery-2',
    );
    const stored = ctx.insertValues.mock.calls[0]![0] as Record<string, unknown>;
    expect(stored.payloadJson).toEqual({
      provider: 'woocommerce',
      topic: 'product.updated',
      resourceId: '77',
      kind: 'variation',
      parentId: 55,
    });
    expect(JSON.stringify(stored)).not.toContain('Secret shirt');
  });

  it('rejects missing topic or missing resource id', async () => {
    const ctx = makeController();
    await expect(
      ctx.controller.receiveWebhook(
        STORE_ID,
        undefined,
        undefined,
        request(),
        undefined,
        'order.updated',
        'delivery-1',
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const noIdBody = JSON.stringify({ status: 'processing' });
    await expect(
      ctx.controller.receiveWebhook(
        STORE_ID,
        undefined,
        undefined,
        request(noIdBody),
        signWooCommerceWebhookPayload(noIdBody, SECRET),
        'order.updated',
        'delivery-3',
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects stores without a configured WooCommerce webhook secret', async () => {
    const ctx = makeController({ webhookSecretEncrypted: null });
    await expect(
      ctx.controller.receiveWebhook(
        STORE_ID,
        undefined,
        undefined,
        request(),
        SIGNATURE,
        'order.updated',
        'delivery-1',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('marks events failed when the webhook queue is unavailable', async () => {
    const ctx = makeController({
      enqueue: jest.fn().mockRejectedValue(new Error('redis down')),
    });
    const result = await ctx.controller.receiveWebhook(
      STORE_ID,
      undefined,
      undefined,
      request(),
      SIGNATURE,
      'order.updated',
      'delivery-1',
    );
    expect(result).toMatchObject({ accepted: true, queued: false });
    expect(ctx.updateSets).toContainEqual(
      expect.objectContaining({
        status: 'failed',
        lastError: 'Webhook queue unavailable.',
      }),
    );
  });
});
