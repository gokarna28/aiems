// Mock @aiem/auth so the test does not load the ESM better-auth package.
// The permission matrix mirrors packages/auth/src/permissions.ts.
jest.mock('@aiem/auth', () => {
  const matrix: Record<string, string[] | 'all'> = {
    super_admin: 'all',
    admin: ['overview:read', 'settings:read'],
    support_agent: ['overview:read'],
    technical_operator: ['overview:read'],
  };
  return {
    isAdminRole: (role: string) => role in matrix,
    hasAdminPermission: (role: string, permission: string) => {
      const granted = matrix[role];
      return granted === 'all' || (Array.isArray(granted) && granted.includes(permission));
    },
    permissionsForRole: (role: string) => {
      const granted = matrix[role];
      if (granted === 'all') return ['overview:read', 'settings:read', 'settings:manage'];
      return Array.isArray(granted) ? granted : [];
    },
  };
});

import {
  BadRequestException,
  ForbiddenException,
  ServiceUnavailableException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { decryptSecret, encryptSecret } from '@aiem/auth/credentials';
import type { AdminContext, AiConnectionStatus, AiProviderId } from '@aiem/types';
import type { ApiEnv } from '../src/common/config';
import { ADMIN_PERMISSIONS_KEY, PlatformAdminGuard } from '../src/common/admin.guard';
import { AdminAiController } from '../src/modules/ai/admin-ai.controller';
import { AiProviderFactory } from '../src/modules/ai/ai-provider.factory';
import { AiService } from '../src/modules/ai/ai.service';
import { DEFAULT_GEMINI_MODEL } from '../src/modules/ai/providers/gemini.provider';

const AI_KEY = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const STORE_KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const SECRET = 'AIzaSy-test-secret-value-123456';
const SECRET_TWO = 'AIzaSy-new-secret-value-654321';

const ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://aiem:aiem_dev_password@localhost:5432/aiem',
  REDIS_URL: 'redis://localhost:6379',
  BETTER_AUTH_SECRET: 'test-secret-key-at-least-16-chars',
  BETTER_AUTH_URL: 'http://localhost:3000',
  CREDENTIALS_ENCRYPTION_KEY: STORE_KEY,
  AI_CREDENTIALS_ENCRYPTION_KEY: AI_KEY,
  GEMINI_DEFAULT_MODEL: '',
  API_PORT: 4000,
  WEB_URL: 'http://localhost:3000',
  STRIPE_SECRET_KEY: '',
  STRIPE_WEBHOOK_SECRET: '',
  FORAGER_ACCOUNT_ID: '',
  FORAGER_API_KEY: '',
} as ApiEnv;

const ADMIN: AdminContext = {
  userId: 'admin-1',
  email: 'admin@example.com',
  name: 'Admin',
  platformRole: 'super_admin',
};

interface FakeRow {
  provider: AiProviderId;
  model: string;
  enabled: boolean;
  apiKeyEncrypted: string | null;
  apiKeyUpdatedAt: Date | null;
  connectionStatus: AiConnectionStatus;
  connectionError: string | null;
  lastTestedAt: Date | null;
  lastConnectedAt: Date | null;
  updatedByUserId: string | null;
  updatedAt: Date;
  updatedByEmail: string | null;
}

function baseRow(overrides: Partial<FakeRow> = {}): FakeRow {
  return {
    provider: 'gemini',
    model: DEFAULT_GEMINI_MODEL,
    enabled: false,
    apiKeyEncrypted: null,
    apiKeyUpdatedAt: null,
    connectionStatus: 'untested',
    connectionError: null,
    lastTestedAt: null,
    lastConnectedAt: null,
    updatedByUserId: null,
    updatedAt: new Date('2026-12-16T10:00:00.000Z'),
    updatedByEmail: null,
    ...overrides,
  };
}

function createFakeDb(initial: Partial<FakeRow> | null = null) {
  let row: FakeRow | null = initial ? baseRow(initial) : null;
  const db = {
    select: jest.fn().mockImplementation(() => {
      const chain: Record<string, unknown> = {};
      chain.from = () => chain;
      chain.leftJoin = () => chain;
      chain.where = () => chain;
      chain.limit = () =>
        Promise.resolve(
          row ? [{ ...row, updatedByEmail: 'admin@example.com' }] : [],
        );
      return chain;
    }),
    insert: jest.fn().mockImplementation(() => ({
      values: (values: Record<string, unknown>) => ({
        onConflictDoUpdate: ({ set }: { set: Record<string, unknown> }) => {
          if (!row) {
            row = baseRow({
              ...(values as Partial<FakeRow>),
              updatedByEmail: 'admin@example.com',
            });
          } else {
            row = { ...row, ...(set as Partial<FakeRow>) };
          }
          return Promise.resolve();
        },
      }),
    })),
    update: jest.fn().mockImplementation(() => ({
      set: (patch: Record<string, unknown>) => ({
        where: () => {
          if (row) row = { ...row, ...(patch as Partial<FakeRow>) };
          return Promise.resolve();
        },
      }),
    })),
  };
  return {
    db: db as never,
    getRow: () => row,
  };
}

function makeService(
  options: {
    initial?: Partial<FakeRow> | null;
    env?: Partial<ApiEnv>;
  } = {},
) {
  const fake = createFakeDb(options.initial ?? null);
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const factory = new AiProviderFactory();
  const service = new AiService(
    fake.db,
    { ...ENV, ...(options.env ?? {}) } as ApiEnv,
    factory,
    audit as never,
  );
  return { service, getRow: fake.getRow, audit, factory };
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

describe('AiService credential security', () => {
  it('fails safely when AI encryption configuration is missing', async () => {
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const { service, getRow, audit } = makeService({
      env: { AI_CREDENTIALS_ENCRYPTION_KEY: '' },
    });

    const error = await service
      .setApiKey({ input: { apiKey: SECRET }, admin: ADMIN })
      .catch((err: unknown) => err);

    expect(error).toBeInstanceOf(ServiceUnavailableException);
    expect((error as Error).message).toContain('AI_CREDENTIALS_ENCRYPTION_KEY');
    expect(getRow()).toBeNull();
    expect(audit.record).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails safely when the AI encryption key has an invalid format', async () => {
    const { service, getRow } = makeService({
      env: { AI_CREDENTIALS_ENCRYPTION_KEY: 'not-a-valid-key' },
    });

    await expect(
      service.setApiKey({ input: { apiKey: SECRET }, admin: ADMIN }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(getRow()).toBeNull();
  });

  it('encrypts the API key at rest and never returns it', async () => {
    const { service, getRow, audit } = makeService();
    const result = await service.setApiKey({
      input: { apiKey: SECRET },
      admin: ADMIN,
      ipAddress: '127.0.0.1',
    });

    const stored = getRow();
    expect(stored?.apiKeyEncrypted).toBeTruthy();
    expect(stored?.apiKeyEncrypted).not.toContain(SECRET);
    expect(decryptSecret(stored!.apiKeyEncrypted!, AI_KEY)).toBe(SECRET);

    expect(result).toMatchObject({
      provider: 'gemini',
      apiKeyConfigured: true,
      apiKeyMasked: '••••••••',
      enabled: false,
      connectionStatus: 'untested',
    });
    const responseText = JSON.stringify(result);
    expect(responseText).not.toContain(SECRET);
    expect(responseText).not.toContain(stored!.apiKeyEncrypted!);
    expect(responseText).not.toContain('apiKeyEncrypted');

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'platform.ai.api_key.configured' }),
    );
    const auditText = JSON.stringify(audit.record.mock.calls);
    expect(auditText).not.toContain(SECRET);
    expect(auditText).not.toContain(stored!.apiKeyEncrypted!);
  });

  it('supports safe credential replacement and resets connection status', async () => {
    const { service, getRow, audit } = makeService({
      initial: {
        apiKeyEncrypted: encryptSecret(SECRET, AI_KEY),
        enabled: true,
        connectionStatus: 'success',
        lastConnectedAt: new Date('2026-12-16T09:00:00.000Z'),
      },
    });

    const result = await service.setApiKey({
      input: { apiKey: SECRET_TWO },
      admin: ADMIN,
    });

    const stored = getRow();
    expect(decryptSecret(stored!.apiKeyEncrypted!, AI_KEY)).toBe(SECRET_TWO);
    expect(stored!.connectionStatus).toBe('untested');
    expect(stored!.lastConnectedAt).toBeNull();
    expect(result.apiKeyConfigured).toBe(true);

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'platform.ai.api_key.replaced' }),
    );
    const auditText = JSON.stringify(audit.record.mock.calls);
    expect(auditText).not.toContain(SECRET);
    expect(auditText).not.toContain(SECRET_TWO);
  });

  it('removes the credential and disables AI', async () => {
    const { service, getRow, audit } = makeService({
      initial: {
        apiKeyEncrypted: encryptSecret(SECRET, AI_KEY),
        enabled: true,
        connectionStatus: 'success',
        lastConnectedAt: new Date('2026-12-16T09:00:00.000Z'),
      },
    });

    const result = await service.removeApiKey({ admin: ADMIN });

    const stored = getRow();
    expect(stored!.apiKeyEncrypted).toBeNull();
    expect(stored!.enabled).toBe(false);
    expect(stored!.connectionStatus).toBe('untested');
    expect(result.apiKeyConfigured).toBe(false);
    expect(result.apiKeyMasked).toBeNull();
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'platform.ai.api_key.removed' }),
    );
  });

  it('reads config without secret material and does not call Gemini', async () => {
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const { service } = makeService({
      initial: {
        apiKeyEncrypted: encryptSecret(SECRET, AI_KEY),
        model: 'gemini-3.8-flash',
      },
    });

    const result = await service.getConfig();
    expect(result).toMatchObject({
      provider: 'gemini',
      model: 'gemini-3.8-flash',
      apiKeyConfigured: true,
      apiKeyMasked: '••••••••',
      encryptionConfigured: true,
      connectionStatus: 'untested',
    });
    expect(JSON.stringify(result)).not.toContain(SECRET);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('fails safely when the stored credential cannot be decrypted', async () => {
    const { service } = makeService({
      initial: { apiKeyEncrypted: encryptSecret(SECRET, STORE_KEY) },
    });

    await expect(
      service.testConnection({ admin: ADMIN }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('AiService configuration and connection tests', () => {
  it('requires an API key before enabling AI', async () => {
    const { service } = makeService();
    await expect(
      service.updateConfig({
        input: { model: 'gemini-3.8-flash', enabled: true },
        admin: ADMIN,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('saves model and enabled state, and resets connection on model change', async () => {
    const { service, getRow, audit } = makeService({
      initial: {
        apiKeyEncrypted: encryptSecret(SECRET, AI_KEY),
        model: 'gemini-3.8-flash',
        enabled: true,
        connectionStatus: 'success',
        lastConnectedAt: new Date('2026-12-16T09:00:00.000Z'),
      },
    });

    const saved = await service.updateConfig({
      input: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
      admin: ADMIN,
    });

    const stored = getRow();
    expect(stored!.model).toBe('gemini-3.5-flash-lite');
    expect(stored!.enabled).toBe(true);
    expect(stored!.connectionStatus).toBe('untested');
    expect(stored!.lastConnectedAt).toBeNull();
    expect(saved.model).toBe('gemini-3.5-flash-lite');
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'platform.ai.config.updated' }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(SECRET);
  });

  it('requires credentials before running a connection test', async () => {
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const { service, audit } = makeService();

    await expect(
      service.testConnection({ admin: ADMIN }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('records a successful real Gemini connection test', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(
        jsonResponse(200, {
          name: 'models/gemini-3.8-flash',
          supportedGenerationMethods: ['generateContent'],
        }),
      )
      .mockResolvedValueOnce(
        jsonResponse(200, {
          candidates: [
            { content: { parts: [{ text: 'OK' }] }, finishReason: 'STOP' },
          ],
        }),
      );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { service, getRow, audit } = makeService({
      initial: {
        apiKeyEncrypted: encryptSecret(SECRET, AI_KEY),
        model: 'gemini-3.8-flash',
      },
    });

    const result = await service.testConnection({ admin: ADMIN });
    expect(result).toMatchObject({
      success: true,
      code: null,
      model: 'gemini-3.8-flash',
    });
    const stored = getRow();
    expect(stored!.connectionStatus).toBe('success');
    expect(stored!.connectionError).toBeNull();
    expect(stored!.lastConnectedAt).toBeInstanceOf(Date);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'platform.ai.connection_tested' }),
    );
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(SECRET);
  });

  it('records a failed connection test without leaking secrets or raw errors', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue(
      jsonResponse(400, {
        error: { message: 'API key not valid. secret-provider-detail' },
      }),
    ) as unknown as typeof fetch;

    const previousSuccess = new Date('2026-12-15T09:00:00.000Z');
    const { service, getRow, audit } = makeService({
      initial: {
        apiKeyEncrypted: encryptSecret(SECRET, AI_KEY),
        model: 'gemini-3.8-flash',
        connectionStatus: 'success',
        lastConnectedAt: previousSuccess,
      },
    });

    const result = await service.testConnection({ admin: ADMIN });
    expect(result).toMatchObject({
      success: false,
      code: 'invalid_api_key',
    });
    expect(result.message).not.toContain(SECRET);
    expect(result.message).not.toContain('secret-provider-detail');

    const stored = getRow();
    expect(stored!.connectionStatus).toBe('failed');
    expect(stored!.connectionError).toBe(result.message);
    expect(stored!.lastConnectedAt).toBe(previousSuccess);
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(SECRET);
    expect(JSON.stringify(audit.record.mock.calls)).not.toContain(
      'secret-provider-detail',
    );
  });

  it('uses the saved model and key for internal generation', async () => {
    const fetchMock = jest.fn().mockResolvedValue(
      jsonResponse(200, {
        candidates: [
          { content: { parts: [{ text: 'Answer' }] }, finishReason: 'STOP' },
        ],
        usageMetadata: {
          promptTokenCount: 3,
          candidatesTokenCount: 2,
          totalTokenCount: 5,
        },
      }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { service } = makeService({
      initial: {
        apiKeyEncrypted: encryptSecret(SECRET, AI_KEY),
        model: 'gemini-3.5-flash-lite',
        enabled: true,
      },
    });

    const result = await service.generateText({ prompt: 'Hello' });
    expect(result).toMatchObject({ text: 'Answer', model: 'gemini-3.5-flash-lite' });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/models/gemini-3.5-flash-lite:generateContent');
    expect(init.headers).toMatchObject({ 'x-goog-api-key': SECRET });
  });

  it('refuses internal generation when AI is disabled', async () => {
    const fetchMock = jest.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const { service } = makeService({
      initial: {
        apiKeyEncrypted: encryptSecret(SECRET, AI_KEY),
        enabled: false,
      },
    });

    await expect(
      service.generateText({ prompt: 'Hello' }),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('AI admin permissions', () => {
  function makeContext(req: Record<string, unknown>): ExecutionContext {
    return {
      switchToHttp: () => ({ getRequest: () => req }),
      getHandler: () => () => undefined,
      getClass: () => class {},
    } as unknown as ExecutionContext;
  }

  function makeGuard(params: {
    sessionUserId: string | null;
    required: string[];
    dbUser: {
      id: string;
      email: string;
      name: string;
      platformRole: string;
      adminStatus: string;
    } | null;
  }) {
    const auth = {
      api: {
        getSession: jest.fn().mockResolvedValue(
          params.sessionUserId
            ? { user: { id: params.sessionUserId }, session: {} }
            : null,
        ),
      },
    };
    const db = {
      select: jest.fn().mockReturnValue({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(params.dbUser ? [params.dbUser] : []),
          }),
        }),
      }),
    };
    const reflector = {
      getAllAndOverride: jest.fn().mockReturnValue(params.required),
    } as unknown as Reflector;
    return new PlatformAdminGuard(auth as never, db as never, reflector);
  }

  const baseUser = {
    id: 'user-1',
    email: 'user@example.com',
    name: 'User',
    platformRole: 'admin',
    adminStatus: 'active',
  };

  it('rejects an unauthenticated request', async () => {
    const guard = makeGuard({
      sessionUserId: null,
      required: ['settings:read'],
      dbUser: baseUser,
    });
    await expect(
      guard.canActivate(makeContext({ headers: {} })),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects an admin without the settings permission', async () => {
    const guard = makeGuard({
      sessionUserId: 'user-1',
      required: ['settings:manage'],
      dbUser: baseUser,
    });
    await expect(
      guard.canActivate(makeContext({ headers: {} })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a user who is not a platform admin', async () => {
    const guard = makeGuard({
      sessionUserId: 'user-1',
      required: ['settings:read'],
      dbUser: { ...baseUser, platformRole: 'none' },
    });
    await expect(
      guard.canActivate(makeContext({ headers: {} })),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows a super admin and attaches the admin context', async () => {
    const guard = makeGuard({
      sessionUserId: 'user-1',
      required: ['settings:manage'],
      dbUser: { ...baseUser, platformRole: 'super_admin' },
    });
    const req: Record<string, unknown> = { headers: {} };
    await expect(guard.canActivate(makeContext(req))).resolves.toBe(true);
    expect(req.adminContext).toMatchObject({
      userId: 'user-1',
      platformRole: 'super_admin',
    });
  });

  it('protects admin AI endpoints with settings permissions', () => {
    const readPermissions = Reflect.getMetadata(
      ADMIN_PERMISSIONS_KEY,
      AdminAiController.prototype.getConfig,
    );
    const managePermissions = Reflect.getMetadata(
      ADMIN_PERMISSIONS_KEY,
      AdminAiController.prototype.updateConfig,
    );
    expect(readPermissions).toEqual(['settings:read']);
    expect(managePermissions).toEqual(['settings:manage']);
    for (const method of ['testConnection', 'setApiKey', 'removeApiKey'] as const) {
      expect(
        Reflect.getMetadata(
          ADMIN_PERMISSIONS_KEY,
          AdminAiController.prototype[method],
        ),
      ).toEqual(['settings:manage']);
    }
  });
});
