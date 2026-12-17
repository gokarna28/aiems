import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { decryptSecret } from '@aiem/auth/credentials';
import {
  auditLogs,
  storeConnections,
  stores,
} from '@aiem/database';
import { WooCommerceError } from '@aiem/integration-sdk';
import { WooCommerceService } from '../src/modules/commerce/woocommerce.service';

const TEST_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CONSUMER_KEY = 'ck_test_consumer_key_1234';
const CONSUMER_SECRET = 'cs_test_consumer_secret_5678';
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
const ctx = { userId: 'user-1', organizationId: 'org-1', role: 'owner' as const };

function chain(result: unknown) {
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'where', 'orderBy', 'innerJoin']) {
    builder[method] = () => builder;
  }
  builder.limit = () => Promise.resolve(result);
  builder.then = (
    resolve: (value: unknown) => unknown,
    reject: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(resolve, reject);
  return builder;
}

function makeService(options: {
  selects?: unknown[][];
  transaction?: jest.Mock;
  enqueue?: jest.Mock;
} = {}) {
  const selectQueue = [...(options.selects ?? [])];
  const select = jest.fn().mockImplementation(() =>
    chain(selectQueue.shift() ?? []),
  );
  const auditValues = jest.fn().mockResolvedValue(undefined);
  const selectInsert = jest.fn().mockReturnValue({ values: auditValues });
  const txInsertValues = jest.fn().mockReturnValue({
    onConflictDoUpdate: jest.fn().mockResolvedValue(undefined),
  });
  const txUpdateWhere = jest.fn().mockResolvedValue(undefined);
  const txUpdateSet = jest.fn().mockReturnValue({ where: txUpdateWhere });
  const tx = {
    insert: jest.fn().mockImplementation((table: unknown) =>
      table === storeConnections
        ? { values: txInsertValues }
        : { values: jest.fn().mockResolvedValue(undefined) },
    ),
    update: jest.fn().mockReturnValue({ set: txUpdateSet }),
  };
  const transaction =
    options.transaction ??
    jest.fn().mockImplementation(async (cb: (t: typeof tx) => Promise<void>) => {
      await cb(tx);
    });
  const db = {
    select,
    insert: selectInsert,
    update: jest.fn().mockReturnValue({ set: jest.fn().mockReturnValue({ where: jest.fn().mockResolvedValue(undefined) }) }),
    transaction,
  };
  const enqueue = options.enqueue ?? jest.fn().mockResolvedValue('job-1');
  const service = new WooCommerceService(
    db as never,
    ENV,
    { enqueue } as never,
  );
  return {
    service,
    db,
    select,
    auditValues,
    tx,
    txInsertValues,
    txUpdateSet,
    transaction,
    enqueue,
  };
}

function storeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: STORE_ID,
    organizationId: 'org-1',
    name: 'Shop',
    platform: 'woocommerce',
    normalizedDomain: 'shop.example.com',
    status: 'pending',
    lastSyncedAt: null,
    lastErrorMessage: null,
    ...overrides,
  };
}

describe('WooCommerceService connect', () => {
  it('validates credentials, encrypts them, and queues the initial full sync', async () => {
    const context = makeService({ selects: [[storeRow()]] });
    const validateCredentials = jest.fn().mockResolvedValue(undefined);
    (context.service as unknown as { createClient: jest.Mock }).createClient =
      jest.fn().mockReturnValue({ validateCredentials });

    const result = await context.service.connectStore(ctx, STORE_ID, {
      consumerKey: CONSUMER_KEY,
      consumerSecret: CONSUMER_SECRET,
    });

    expect(validateCredentials).toHaveBeenCalledTimes(1);
    expect(result).toMatchObject({
      storeId: STORE_ID,
      platform: 'woocommerce',
      status: 'connected',
      keyLastFour: '1234',
      webhookUrl: `/api/v1/ingest/webhooks/${STORE_ID}`,
      syncQueued: true,
      syncJobId: 'job-1',
    });
    expect(result.webhookSecret.startsWith('whsec_')).toBe(true);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(CONSUMER_KEY);
    expect(serialized).not.toContain(CONSUMER_SECRET);

    const inserted = context.txInsertValues.mock.calls[0]![0] as Record<
      string,
      unknown
    >;
    expect(inserted.organizationId).toBe('org-1');
    expect(inserted.storeId).toBe(STORE_ID);
    expect(inserted.authMode).toBe('woocommerce_rest');
    expect(inserted.woocommerceKeyLastFour).toBe('1234');
    expect(inserted.woocommerceConsumerKeyEncrypted).not.toContain(CONSUMER_KEY);
    expect(
      decryptSecret(
        inserted.woocommerceConsumerKeyEncrypted as string,
        TEST_KEY,
      ),
    ).toBe(CONSUMER_KEY);
    expect(
      decryptSecret(
        inserted.woocommerceConsumerSecretEncrypted as string,
        TEST_KEY,
      ),
    ).toBe(CONSUMER_SECRET);
    expect(
      decryptSecret(inserted.woocommerceWebhookSecretEncrypted as string, TEST_KEY),
    ).toBe(result.webhookSecret);
    expect(inserted.woocommerceProductsSyncedAt).toBeNull();

    expect(context.enqueue).toHaveBeenCalledWith(
      { organizationId: 'org-1', storeId: STORE_ID, syncType: 'full' },
      expect.objectContaining({ jobId: expect.stringContaining('sync_initial_') }),
    );
    expect(context.auditValues).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'store.woocommerce_connected',
        metadataJson: { keyLastFour: '1234', syncQueued: true },
      }),
    );
  });

  it('rejects invalid credentials without storing them or queueing a sync', async () => {
    const context = makeService({ selects: [[storeRow()]] });
    (context.service as unknown as { createClient: jest.Mock }).createClient =
      jest.fn().mockReturnValue({
        validateCredentials: jest
          .fn()
          .mockRejectedValue(
            new WooCommerceError(
              'invalid_credentials',
              'WooCommerce rejected the store credentials. Check the consumer key and secret.',
              401,
            ),
          ),
      });

    await expect(
      context.service.connectStore(ctx, STORE_ID, {
        consumerKey: CONSUMER_KEY,
        consumerSecret: CONSUMER_SECRET,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);

    expect(context.transaction).not.toHaveBeenCalled();
    expect(context.enqueue).not.toHaveBeenCalled();
    expect(context.auditValues).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'store.woocommerce_connect.failed',
        metadataJson: { errorCode: 'invalid_credentials' },
      }),
    );
  });

  it('returns a safe gateway error for unreachable stores', async () => {
    const context = makeService({ selects: [[storeRow()]] });
    (context.service as unknown as { createClient: jest.Mock }).createClient =
      jest.fn().mockReturnValue({
        validateCredentials: jest
          .fn()
          .mockRejectedValue(
            new WooCommerceError(
              'network_error',
              'Could not reach WooCommerce. Check the store URL and network.',
            ),
          ),
      });

    await expect(
      context.service.connectStore(ctx, STORE_ID, {
        consumerKey: CONSUMER_KEY,
        consumerSecret: CONSUMER_SECRET,
      }),
    ).rejects.toBeInstanceOf(BadGatewayException);
    expect(context.transaction).not.toHaveBeenCalled();
  });

  it('rejects stores owned by another organization', async () => {
    const context = makeService({ selects: [[]] });
    await expect(
      context.service.connectStore(ctx, STORE_ID, {
        consumerKey: CONSUMER_KEY,
        consumerSecret: CONSUMER_SECRET,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(context.transaction).not.toHaveBeenCalled();
    expect(context.enqueue).not.toHaveBeenCalled();
  });

  it('rejects a malformed store id without a database query', async () => {
    const context = makeService();
    await expect(
      context.service.connectStore(ctx, 'not-a-uuid', {
        consumerKey: CONSUMER_KEY,
        consumerSecret: CONSUMER_SECRET,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(context.select).not.toHaveBeenCalled();
  });
});

describe('WooCommerceService sync trigger and status', () => {
  it('queues a sync for an owned connected store', async () => {
    const context = makeService({
      selects: [
        [storeRow({ status: 'connected' })],
        [
          {
            woocommerceConsumerKeyEncrypted: 'enc-key',
            woocommerceConsumerSecretEncrypted: 'enc-secret',
          },
        ],
        [],
      ],
    });
    const result = await context.service.triggerSync(ctx, STORE_ID, {
      syncType: 'incremental',
    });
    expect(result).toEqual({
      accepted: true,
      queued: true,
      storeId: STORE_ID,
      syncType: 'incremental',
      jobId: 'job-1',
    });
    expect(context.enqueue).toHaveBeenCalledWith({
      organizationId: 'org-1',
      storeId: STORE_ID,
      syncType: 'incremental',
    });
    expect(context.auditValues).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'store.sync_requested',
        metadataJson: { syncType: 'incremental', jobId: 'job-1' },
      }),
    );
  });

  it('rejects a sync when credentials are not configured', async () => {
    const context = makeService({
      selects: [[storeRow({ status: 'connected' })], []],
    });
    await expect(
      context.service.triggerSync(ctx, STORE_ID, { syncType: 'full' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(context.enqueue).not.toHaveBeenCalled();
  });

  it('rejects a sync when another sync is running', async () => {
    const context = makeService({
      selects: [
        [storeRow({ status: 'syncing' })],
        [
          {
            woocommerceConsumerKeyEncrypted: 'enc-key',
            woocommerceConsumerSecretEncrypted: 'enc-secret',
          },
        ],
        [{ id: 'run-1' }],
      ],
    });
    await expect(
      context.service.triggerSync(ctx, STORE_ID, { syncType: 'incremental' }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(context.enqueue).not.toHaveBeenCalled();
  });

  it('returns sanitized sync status and recent webhook events', async () => {
    const started = new Date('2026-12-17T10:00:00.000Z');
    const completed = new Date('2026-12-17T10:01:00.000Z');
    const context = makeService({
      selects: [
        [
          storeRow({
            status: 'connected',
            lastSyncedAt: completed,
            lastErrorMessage: null,
          }),
        ],
        [
          {
            status: 'connected',
            authMode: 'woocommerce_rest',
            keyLastFour: '1234',
            connectedAt: started,
            lastVerifiedAt: completed,
            lastError: null,
            productsSyncedAt: completed,
            ordersSyncedAt: completed,
            customersSyncedAt: completed,
            updatedAt: completed,
          },
        ],
        [
          {
            id: 'run-1',
            syncType: 'full',
            status: 'completed',
            itemsProcessed: 11,
            detailsJson: { products: 3 },
            errorCode: null,
            errorMessage: null,
            startedAt: started,
            completedAt: completed,
          },
        ],
        [
          {
            eventId: 'evt-1',
            eventType: 'woocommerce.order.updated',
            status: 'processed',
            attempts: 1,
            lastError: null,
            receivedAt: started,
            updatedAt: completed,
          },
        ],
      ],
    });

    const result = await context.service.getSyncStatus(ctx, STORE_ID);
    expect(result.latestSyncRun).toMatchObject({
      id: 'run-1',
      status: 'completed',
      itemsProcessed: 11,
      durationMs: 60_000,
      startedAt: started.toISOString(),
    });
    expect(result.connection).toMatchObject({
      keyLastFour: '1234',
      authMode: 'woocommerce_rest',
    });
    expect(result.webhookEvents).toHaveLength(1);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain('Encrypted');
    expect(serialized).not.toContain(CONSUMER_KEY);
    expect(serialized).not.toContain(CONSUMER_SECRET);
  });

  it('does not return status for a store in another organization', async () => {
    const context = makeService({ selects: [[]] });
    await expect(
      context.service.getSyncStatus(ctx, STORE_ID),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('audit table references', () => {
  it('uses the expected audit and store tables', () => {
    expect(auditLogs).toBeDefined();
    expect(stores).toBeDefined();
    expect(storeConnections).toBeDefined();
  });
});
