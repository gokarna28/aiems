import { HttpException } from '@nestjs/common';
import { storePairingCodes } from '@aiem/database';
import { PairingService } from '../src/modules/pairing/pairing.service';

const ENV = {
  NODE_ENV: 'test' as const,
  DATABASE_URL: 'postgresql://aiem:aiem_dev_password@localhost:5432/aiem',
  REDIS_URL: 'redis://localhost:6379',
  BETTER_AUTH_SECRET: 'test-secret-key-at-least-16-chars',
  BETTER_AUTH_URL: 'http://localhost:3000',
  CREDENTIALS_ENCRYPTION_KEY:
    '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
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
  chain.innerJoin = () => chain;
  chain.where = () => chain;
  chain.limit = () => Promise.resolve(result);
  return chain;
}

function redisMock(incrValues: number[]) {
  let index = 0;
  return {
    incr: jest.fn().mockImplementation(() =>
      Promise.resolve(incrValues[Math.min(index++, incrValues.length - 1)]),
    ),
    expire: jest.fn().mockResolvedValue(1),
  };
}

function codeRow(overrides: Record<string, unknown> = {}) {
  return {
    codeId: 'code-1',
    organizationId: 'org-1',
    storeId: 'store-1',
    expiresAt: new Date(Date.now() + 10 * 60 * 1000),
    consumedAt: null,
    invalidatedAt: null,
    storeName: 'Shop',
    storeDomain: 'shop.example.com',
    storePlatform: 'woocommerce',
    storeStatus: 'pending',
    storeOrganizationId: 'org-1',
    ...overrides,
  };
}

describe('PairingService (unit)', () => {
  it('rejects an unknown pairing code', async () => {
    const db = { select: jest.fn().mockReturnValue(selectChain([])) };
    const service = new PairingService(
      db as never,
      ENV,
      redisMock([1, 1]) as never,
    );
    await expect(
      service.complete({ code: 'AIEM-AAAA-BBBB-CCCC' }, '127.0.0.1'),
    ).rejects.toThrow('Invalid or expired pairing code');
  });

  it('rejects an expired pairing code', async () => {
    const db = {
      select: jest
        .fn()
        .mockReturnValue(
          selectChain([codeRow({ expiresAt: new Date(Date.now() - 1000) })]),
        ),
    };
    const service = new PairingService(
      db as never,
      ENV,
      redisMock([1, 1]) as never,
    );
    await expect(
      service.complete({ code: 'AIEM-AAAA-BBBB-CCCC' }, '127.0.0.1'),
    ).rejects.toThrow('Invalid or expired pairing code');
  });

  it('rejects repeated attempts with HTTP 429', async () => {
    const db = { select: jest.fn() };
    const service = new PairingService(
      db as never,
      ENV,
      redisMock([21]) as never,
    );
    let caught: unknown;
    try {
      await service.complete({ code: 'AIEM-AAAA-BBBB-CCCC' }, '127.0.0.1');
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(HttpException);
    expect((caught as HttpException).getStatus()).toBe(429);
  });

  it('rejects a website URL that does not match the registered store', async () => {
    const db = {
      select: jest.fn().mockReturnValue(selectChain([codeRow()])),
      transaction: jest.fn(),
    };
    const service = new PairingService(
      db as never,
      ENV,
      redisMock([1, 1]) as never,
    );
    await expect(
      service.complete(
        { code: 'AIEM-AAAA-BBBB-CCCC', siteUrl: 'https://other.example.com' },
        '127.0.0.1',
      ),
    ).rejects.toThrow('does not match the registered store');
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('rejects a malformed website URL before issuing credentials', async () => {
    const db = {
      select: jest.fn().mockReturnValue(selectChain([codeRow()])),
      transaction: jest.fn(),
    };
    const service = new PairingService(
      db as never,
      ENV,
      redisMock([1, 1]) as never,
    );
    await expect(
      service.complete(
        { code: 'AIEM-AAAA-BBBB-CCCC', siteUrl: 'not a url' },
        '127.0.0.1',
      ),
    ).rejects.toThrow('Invalid store website URL');
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('rejects a missing website URL before issuing credentials', async () => {
    const db = {
      select: jest.fn().mockReturnValue(selectChain([codeRow()])),
      transaction: jest.fn(),
    };
    const service = new PairingService(
      db as never,
      ENV,
      redisMock([1, 1]) as never,
    );
    await expect(
      service.complete({ code: 'AIEM-AAAA-BBBB-CCCC' }, '127.0.0.1'),
    ).rejects.toThrow('Store website URL is required');
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('rejects a code whose organization does not own the store', async () => {
    const db = {
      select: jest
        .fn()
        .mockReturnValue(selectChain([codeRow({ organizationId: 'other-org' })])),
      transaction: jest.fn(),
    };
    const service = new PairingService(
      db as never,
      ENV,
      redisMock([1, 1]) as never,
    );
    await expect(
      service.complete(
        { code: 'AIEM-AAAA-BBBB-CCCC', siteUrl: 'https://shop.example.com' },
        '127.0.0.1',
      ),
    ).rejects.toThrow('Invalid or expired pairing code');
    expect(db.transaction).not.toHaveBeenCalled();
  });

  it('pairs a pending store, consumes the code, and returns credentials once', async () => {
    const dbSelect = jest.fn().mockReturnValue(selectChain([codeRow()]));
    const updateTables: unknown[] = [];
    const insertTables: unknown[] = [];

    const tx = {
      update: jest.fn().mockImplementation((table: unknown) => {
        updateTables.push(table);
        const builder: Record<string, unknown> = {};
        builder.set = () => builder;
        builder.where = () => builder;
        builder.returning = () =>
          Promise.resolve(table === storePairingCodes ? [{ id: 'code-1' }] : []);
        builder.then = (
          resolve: (value: unknown) => unknown,
          reject: (reason: unknown) => unknown,
        ) => Promise.resolve(undefined).then(resolve, reject);
        return builder;
      }),
      insert: jest.fn().mockImplementation((table: unknown) => {
        insertTables.push(table);
        return { values: jest.fn().mockResolvedValue(undefined) };
      }),
      select: jest.fn().mockReturnValue(selectChain([])),
    };

    const db = {
      select: dbSelect,
      transaction: jest.fn().mockImplementation(async (cb: (t: typeof tx) => Promise<void>) => {
        await cb(tx);
      }),
    };

    const service = new PairingService(
      db as never,
      ENV,
      redisMock([1, 1]) as never,
    );

    const result = await service.complete(
      {
        code: 'AIEM-AAAA-BBBB-CCCC',
        siteUrl: 'https://www.Shop.Example.com/store',
        pluginVersion: '0.1.0',
      },
      '127.0.0.1',
    );

    expect(result.store.status).toBe('connected');
    expect(result.credentials.apiKey.startsWith('aiem_live_')).toBe(true);
    expect(result.credentials.webhookSecret.startsWith('whsec_')).toBe(true);
    expect(result.credentials.scopes).toContain('ingest:write');
    expect(db.transaction).toHaveBeenCalledTimes(1);
    expect(updateTables.length).toBeGreaterThanOrEqual(3);
    expect(insertTables.length).toBeGreaterThanOrEqual(2);
  });
});
