"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
jest.mock('@aiem/auth', () => {
    const matrix = {
        super_admin: 'all',
        admin: ['overview:read', 'settings:read'],
        support_agent: ['overview:read'],
        technical_operator: ['overview:read'],
    };
    return {
        isAdminRole: (role) => role in matrix,
        hasAdminPermission: (role, permission) => {
            const granted = matrix[role];
            return granted === 'all' || (Array.isArray(granted) && granted.includes(permission));
        },
        permissionsForRole: (role) => {
            const granted = matrix[role];
            if (granted === 'all')
                return ['overview:read', 'settings:read', 'settings:manage'];
            return Array.isArray(granted) ? granted : [];
        },
    };
});
const common_1 = require("@nestjs/common");
const credentials_1 = require("@aiem/auth/credentials");
const admin_guard_1 = require("../src/common/admin.guard");
const admin_ai_controller_1 = require("../src/modules/ai/admin-ai.controller");
const ai_provider_factory_1 = require("../src/modules/ai/ai-provider.factory");
const ai_service_1 = require("../src/modules/ai/ai.service");
const gemini_provider_1 = require("../src/modules/ai/providers/gemini.provider");
const AI_KEY = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const STORE_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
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
};
const ADMIN = {
    userId: 'admin-1',
    email: 'admin@example.com',
    name: 'Admin',
    platformRole: 'super_admin',
};
const CONNECTED_AT = new Date('2026-12-16T09:00:00.000Z');
function baseRow(overrides = {}) {
    return {
        provider: 'gemini',
        model: gemini_provider_1.DEFAULT_GEMINI_MODEL,
        enabled: false,
        apiKeyEncrypted: null,
        apiKeyUpdatedAt: null,
        configVersion: 'initial',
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
function extractConditions(condition) {
    const pairs = [];
    let pendingColumn = null;
    const walk = (node) => {
        if (!node || typeof node !== 'object')
            return;
        if (Array.isArray(node)) {
            node.forEach(walk);
            return;
        }
        const obj = node;
        if ('brand' in obj && 'value' in obj && 'encoder' in obj) {
            if (pendingColumn !== null) {
                pairs.push([pendingColumn, obj.value]);
                pendingColumn = null;
            }
            return;
        }
        if (typeof obj.name === 'string' && typeof obj.dataType === 'string') {
            pendingColumn = obj.name;
            return;
        }
        if (Array.isArray(obj.queryChunks))
            obj.queryChunks.forEach(walk);
    };
    walk(condition);
    return pairs;
}
function matchesCondition(condition, row) {
    if (!condition)
        return true;
    for (const [column, value] of extractConditions(condition)) {
        if (column === 'provider' && row.provider !== value)
            return false;
        if (column === 'model' && row.model !== value)
            return false;
        if (column === 'config_version' && row.configVersion !== value)
            return false;
        if (column === 'api_key_encrypted' && row.apiKeyEncrypted !== value)
            return false;
    }
    return true;
}
function createFakeDb(initial = null) {
    let row = initial ? baseRow(initial) : null;
    let beforeUpdate = null;
    const db = {
        select: jest.fn().mockImplementation(() => {
            const chain = {};
            chain.from = () => chain;
            chain.leftJoin = () => chain;
            chain.where = () => chain;
            chain.limit = () => Promise.resolve(row ? [{ ...row, updatedByEmail: 'admin@example.com' }] : []);
            return chain;
        }),
        insert: jest.fn().mockImplementation(() => ({
            values: (values) => {
                const insertRow = () => {
                    if (row)
                        return [];
                    row = baseRow({
                        ...values,
                        updatedByEmail: 'admin@example.com',
                    });
                    return [row];
                };
                return {
                    onConflictDoUpdate: ({ set }) => {
                        if (!row) {
                            row = baseRow({
                                ...values,
                                updatedByEmail: 'admin@example.com',
                            });
                        }
                        else {
                            row = { ...row, ...set };
                        }
                        return Promise.resolve();
                    },
                    onConflictDoNothing: () => ({
                        returning: () => Promise.resolve(insertRow()),
                    }),
                    returning: () => Promise.resolve(insertRow()),
                };
            },
        })),
        update: jest.fn().mockImplementation(() => ({
            set: (patch) => ({
                where: (condition) => {
                    const execute = () => {
                        if (beforeUpdate) {
                            const hook = beforeUpdate;
                            beforeUpdate = null;
                            const next = hook(row);
                            if (next !== undefined)
                                row = next;
                        }
                        if (!row || !matchesCondition(condition, row))
                            return [];
                        row = { ...row, ...patch };
                        return [row];
                    };
                    return {
                        returning: () => Promise.resolve(execute()),
                        then: (resolve, reject) => Promise.resolve().then(execute).then(resolve, reject),
                    };
                },
            }),
        })),
    };
    return {
        db: db,
        getRow: () => row,
        setRow: (next) => {
            row = next;
        },
        interceptNextUpdate: (hook) => {
            beforeUpdate = hook;
        },
    };
}
function makeService(options = {}) {
    const fake = createFakeDb(options.initial ?? null);
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const factory = new ai_provider_factory_1.AiProviderFactory();
    const service = new ai_service_1.AiService(fake.db, { ...ENV, ...(options.env ?? {}) }, factory, audit);
    return {
        service,
        getRow: fake.getRow,
        setRow: fake.setRow,
        interceptNextUpdate: fake.interceptNextUpdate,
        audit,
        factory,
    };
}
function jsonResponse(status, body) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}
function modelMetadataResponse() {
    return jsonResponse(200, {
        name: 'models/gemini-3.8-flash',
        supportedGenerationMethods: ['generateContent'],
    });
}
function generationOkResponse(text = 'OK') {
    return jsonResponse(200, {
        candidates: [
            { content: { parts: [{ text }] }, finishReason: 'STOP' },
        ],
        usageMetadata: {
            promptTokenCount: 3,
            candidatesTokenCount: 2,
            totalTokenCount: 5,
        },
    });
}
function mockSuccessfulTest(fetchMock) {
    fetchMock
        .mockResolvedValueOnce(modelMetadataResponse())
        .mockResolvedValueOnce(generationOkResponse());
}
const originalFetch = globalThis.fetch;
afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
});
describe('AiService credential security', () => {
    it('fails safely when AI encryption configuration is missing', async () => {
        const fetchMock = jest.fn();
        globalThis.fetch = fetchMock;
        const { service, getRow, audit } = makeService({
            env: { AI_CREDENTIALS_ENCRYPTION_KEY: '' },
        });
        const error = await service
            .setApiKey({ input: { apiKey: SECRET }, admin: ADMIN })
            .catch((err) => err);
        expect(error).toBeInstanceOf(common_1.ServiceUnavailableException);
        expect(error.message).toContain('AI_CREDENTIALS_ENCRYPTION_KEY');
        expect(getRow()).toBeNull();
        expect(audit.record).not.toHaveBeenCalled();
        expect(fetchMock).not.toHaveBeenCalled();
    });
    it('fails safely when the AI encryption key has an invalid format', async () => {
        const { service, getRow } = makeService({
            env: { AI_CREDENTIALS_ENCRYPTION_KEY: 'not-a-valid-key' },
        });
        await expect(service.setApiKey({ input: { apiKey: SECRET }, admin: ADMIN })).rejects.toBeInstanceOf(common_1.ServiceUnavailableException);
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
        expect((0, credentials_1.decryptSecret)(stored.apiKeyEncrypted, AI_KEY)).toBe(SECRET);
        expect(result).toMatchObject({
            provider: 'gemini',
            apiKeyConfigured: true,
            apiKeyMasked: '••••••••',
            enabled: false,
            connectionStatus: 'untested',
        });
        const responseText = JSON.stringify(result);
        expect(responseText).not.toContain(SECRET);
        expect(responseText).not.toContain(stored.apiKeyEncrypted);
        expect(responseText).not.toContain('apiKeyEncrypted');
        expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'platform.ai.api_key.configured' }));
        const auditText = JSON.stringify(audit.record.mock.calls);
        expect(auditText).not.toContain(SECRET);
        expect(auditText).not.toContain(stored.apiKeyEncrypted);
    });
    it('replaces the credential, disables AI, and invalidates the previous test', async () => {
        const { service, getRow, audit } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                enabled: true,
                connectionStatus: 'success',
                lastTestedAt: CONNECTED_AT,
                lastConnectedAt: CONNECTED_AT,
                configVersion: 'version-one',
            },
        });
        const result = await service.setApiKey({
            input: { apiKey: SECRET_TWO },
            admin: ADMIN,
        });
        const stored = getRow();
        expect((0, credentials_1.decryptSecret)(stored.apiKeyEncrypted, AI_KEY)).toBe(SECRET_TWO);
        expect(stored.enabled).toBe(false);
        expect(stored.connectionStatus).toBe('untested');
        expect(stored.lastTestedAt).toBeNull();
        expect(stored.lastConnectedAt).toBeNull();
        expect(stored.configVersion).not.toBe('version-one');
        expect(result.apiKeyConfigured).toBe(true);
        expect(result.enabled).toBe(false);
        expect(result.connectionStatus).toBe('untested');
        expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'platform.ai.api_key.replaced' }));
        const auditText = JSON.stringify(audit.record.mock.calls);
        expect(auditText).not.toContain(SECRET);
        expect(auditText).not.toContain(SECRET_TWO);
    });
    it('removes the credential, disables AI, and clears the connection test', async () => {
        const { service, getRow, audit } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                enabled: true,
                connectionStatus: 'success',
                lastTestedAt: CONNECTED_AT,
                lastConnectedAt: CONNECTED_AT,
                configVersion: 'version-one',
            },
        });
        const result = await service.removeApiKey({ admin: ADMIN });
        const stored = getRow();
        expect(stored.apiKeyEncrypted).toBeNull();
        expect(stored.enabled).toBe(false);
        expect(stored.connectionStatus).toBe('untested');
        expect(stored.lastTestedAt).toBeNull();
        expect(stored.lastConnectedAt).toBeNull();
        expect(stored.configVersion).not.toBe('version-one');
        expect(result.apiKeyConfigured).toBe(false);
        expect(result.apiKeyMasked).toBeNull();
        expect(JSON.stringify(result)).not.toContain(SECRET);
        expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'platform.ai.api_key.removed' }));
    });
    it('reads config without secret material and does not call Gemini', async () => {
        const fetchMock = jest.fn();
        globalThis.fetch = fetchMock;
        const { service } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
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
            initial: { apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, STORE_KEY) },
        });
        await expect(service.testConnection({ admin: ADMIN })).rejects.toBeInstanceOf(common_1.ServiceUnavailableException);
    });
});
describe('AiService enablement rules', () => {
    it('rejects enabling AI with no API key', async () => {
        const { service } = makeService();
        await expect(service.updateConfig({
            input: { model: 'gemini-3.8-flash', enabled: true },
            admin: ADMIN,
        })).rejects.toBeInstanceOf(common_1.BadRequestException);
    });
    it('rejects enabling AI without a successful connection test', async () => {
        const { service, getRow } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: false,
                connectionStatus: 'untested',
                lastConnectedAt: null,
            },
        });
        const error = await service
            .updateConfig({ input: { enabled: true }, admin: ADMIN })
            .catch((err) => err);
        expect(error).toBeInstanceOf(common_1.BadRequestException);
        expect(error.message).toContain('Test the connection');
        expect(getRow().enabled).toBe(false);
    });
    it('rejects enabling AI when the last connection test failed', async () => {
        const { service, getRow } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: false,
                connectionStatus: 'failed',
                connectionError: 'Gemini rejected the API key.',
                lastTestedAt: CONNECTED_AT,
                lastConnectedAt: null,
            },
        });
        await expect(service.updateConfig({ input: { enabled: true }, admin: ADMIN })).rejects.toBeInstanceOf(common_1.BadRequestException);
        expect(getRow().enabled).toBe(false);
    });
    it('enables AI after a successful connection test', async () => {
        const { service, getRow } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: false,
                connectionStatus: 'success',
                lastTestedAt: CONNECTED_AT,
                lastConnectedAt: CONNECTED_AT,
                configVersion: 'version-one',
            },
        });
        const saved = await service.updateConfig({
            input: { enabled: true },
            admin: ADMIN,
        });
        const stored = getRow();
        expect(stored.enabled).toBe(true);
        expect(stored.connectionStatus).toBe('success');
        expect(stored.lastConnectedAt).toEqual(CONNECTED_AT);
        expect(stored.configVersion).toBe('version-one');
        expect(saved.enabled).toBe(true);
    });
    it('rejects enabling AI with an invalidated test result', async () => {
        const { service, getRow } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: true,
                connectionStatus: 'success',
                lastConnectedAt: CONNECTED_AT,
                configVersion: 'version-one',
            },
        });
        const changed = await service.updateConfig({
            input: { model: 'gemini-3.5-flash-lite' },
            admin: ADMIN,
        });
        expect(changed.enabled).toBe(false);
        expect(getRow().connectionStatus).toBe('untested');
        const error = await service
            .updateConfig({ input: { enabled: true }, admin: ADMIN })
            .catch((err) => err);
        expect(error).toBeInstanceOf(common_1.BadRequestException);
        expect(error.message).toContain('Test the connection');
        expect(getRow().enabled).toBe(false);
    });
});
describe('AiService model changes and unrelated updates', () => {
    it('changing the model disables AI and invalidates the previous test', async () => {
        const { service, getRow, audit } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: true,
                connectionStatus: 'success',
                lastTestedAt: CONNECTED_AT,
                lastConnectedAt: CONNECTED_AT,
                configVersion: 'version-one',
            },
        });
        const saved = await service.updateConfig({
            input: { provider: 'gemini', model: 'gemini-3.5-flash-lite' },
            admin: ADMIN,
        });
        const stored = getRow();
        expect(stored.model).toBe('gemini-3.5-flash-lite');
        expect(stored.enabled).toBe(false);
        expect(stored.connectionStatus).toBe('untested');
        expect(stored.lastTestedAt).toBeNull();
        expect(stored.lastConnectedAt).toBeNull();
        expect(stored.configVersion).not.toBe('version-one');
        expect(saved.model).toBe('gemini-3.5-flash-lite');
        expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'platform.ai.config.updated' }));
        expect(JSON.stringify(audit.record.mock.calls)).not.toContain(SECRET);
    });
    it('rejects an explicit enable request together with a model change', async () => {
        const { service, getRow } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: false,
                connectionStatus: 'success',
                lastConnectedAt: CONNECTED_AT,
            },
        });
        await expect(service.updateConfig({
            input: { model: 'gemini-3.5-flash-lite', enabled: true },
            admin: ADMIN,
        })).rejects.toBeInstanceOf(common_1.BadRequestException);
        expect(getRow().model).toBe('gemini-3.8-flash');
    });
    it('testing the new model permits AI to be enabled', async () => {
        const fetchMock = jest.fn();
        mockSuccessfulTest(fetchMock);
        globalThis.fetch = fetchMock;
        const { service, getRow } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: true,
                connectionStatus: 'success',
                lastConnectedAt: CONNECTED_AT,
                configVersion: 'version-one',
            },
        });
        await service.updateConfig({
            input: { model: 'gemini-3.5-flash-lite' },
            admin: ADMIN,
        });
        const testResult = await service.testConnection({ admin: ADMIN });
        expect(testResult.success).toBe(true);
        expect(testResult.model).toBe('gemini-3.5-flash-lite');
        expect(getRow().connectionStatus).toBe('success');
        const enabled = await service.updateConfig({
            input: { enabled: true },
            admin: ADMIN,
        });
        expect(enabled.enabled).toBe(true);
        expect(getRow().enabled).toBe(true);
    });
    it('changing an unrelated setting preserves a valid connection test', async () => {
        const { service, getRow } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: true,
                connectionStatus: 'success',
                lastTestedAt: CONNECTED_AT,
                lastConnectedAt: CONNECTED_AT,
                configVersion: 'version-one',
            },
        });
        await service.updateConfig({
            input: { provider: 'gemini', model: 'gemini-3.8-flash' },
            admin: ADMIN,
        });
        const stored = getRow();
        expect(stored.enabled).toBe(true);
        expect(stored.connectionStatus).toBe('success');
        expect(stored.lastTestedAt).toEqual(CONNECTED_AT);
        expect(stored.lastConnectedAt).toEqual(CONNECTED_AT);
        expect(stored.configVersion).toBe('version-one');
    });
});
describe('AiService API key retest flow', () => {
    it('requires a new successful test before enabling AI after a key replacement', async () => {
        const fetchMock = jest.fn();
        mockSuccessfulTest(fetchMock);
        globalThis.fetch = fetchMock;
        const { service, getRow } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: true,
                connectionStatus: 'success',
                lastConnectedAt: CONNECTED_AT,
                configVersion: 'version-one',
            },
        });
        await service.setApiKey({
            input: { apiKey: SECRET_TWO },
            admin: ADMIN,
        });
        await expect(service.updateConfig({ input: { enabled: true }, admin: ADMIN })).rejects.toBeInstanceOf(common_1.BadRequestException);
        await expect(service.generateText({ prompt: 'Hello' })).rejects.toBeInstanceOf(common_1.ServiceUnavailableException);
        expect(fetchMock).not.toHaveBeenCalled();
        const tested = await service.testConnection({ admin: ADMIN });
        expect(tested.success).toBe(true);
        const result = await service.updateConfig({
            input: { enabled: true },
            admin: ADMIN,
        });
        expect(result.enabled).toBe(true);
        expect(getRow().enabled).toBe(true);
    });
});
describe('AiService connection test', () => {
    it('requires credentials before running a connection test', async () => {
        const fetchMock = jest.fn();
        globalThis.fetch = fetchMock;
        const { service, audit } = makeService();
        await expect(service.testConnection({ admin: ADMIN })).rejects.toBeInstanceOf(common_1.BadRequestException);
        expect(fetchMock).not.toHaveBeenCalled();
        expect(audit.record).not.toHaveBeenCalled();
    });
    it('records a successful real Gemini connection test', async () => {
        const fetchMock = jest.fn();
        mockSuccessfulTest(fetchMock);
        globalThis.fetch = fetchMock;
        const { service, getRow, audit } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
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
        expect(stored.connectionStatus).toBe('success');
        expect(stored.connectionError).toBeNull();
        expect(stored.lastTestedAt).toBeInstanceOf(Date);
        expect(stored.lastConnectedAt).toBeInstanceOf(Date);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(audit.record).toHaveBeenCalledWith(expect.objectContaining({ action: 'platform.ai.connection_tested' }));
        expect(JSON.stringify(audit.record.mock.calls)).not.toContain(SECRET);
    });
    it('records a failed connection test without leaking secrets or raw errors', async () => {
        globalThis.fetch = jest.fn().mockResolvedValue(jsonResponse(400, {
            error: { message: 'API key not valid. secret-provider-detail' },
        }));
        const previousSuccess = new Date('2026-12-15T09:00:00.000Z');
        const { service, getRow, audit } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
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
        expect(stored.connectionStatus).toBe('failed');
        expect(stored.connectionError).toBe(result.message);
        expect(stored.lastConnectedAt).toEqual(previousSuccess);
        expect(JSON.stringify(audit.record.mock.calls)).not.toContain(SECRET);
        expect(JSON.stringify(audit.record.mock.calls)).not.toContain('secret-provider-detail');
    });
    it('does not let an older connection test mark a newer configuration as connected', async () => {
        let resolveGeneration = () => undefined;
        const fetchMock = jest
            .fn()
            .mockResolvedValueOnce(modelMetadataResponse())
            .mockImplementationOnce(() => new Promise((resolve) => {
            resolveGeneration = resolve;
        }));
        globalThis.fetch = fetchMock;
        const { service, getRow } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: false,
                configVersion: 'version-one',
            },
        });
        const testPromise = service.testConnection({ admin: ADMIN });
        for (let i = 0; i < 20 && fetchMock.mock.calls.length < 2; i += 1) {
            await new Promise((resolve) => setTimeout(resolve, 0));
        }
        expect(fetchMock).toHaveBeenCalledTimes(2);
        await service.setApiKey({
            input: { apiKey: SECRET_TWO },
            admin: ADMIN,
        });
        resolveGeneration(generationOkResponse());
        await expect(testPromise).rejects.toBeInstanceOf(common_1.ConflictException);
        const stored = getRow();
        expect(stored.connectionStatus).toBe('untested');
        expect(stored.lastConnectedAt).toBeNull();
        expect(stored.enabled).toBe(false);
        expect((0, credentials_1.decryptSecret)(stored.apiKeyEncrypted, AI_KEY)).toBe(SECRET_TWO);
    });
    it('does not let concurrent configuration updates restore a stale enabled state', async () => {
        const { service, getRow, interceptNextUpdate } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.8-flash',
                enabled: false,
                connectionStatus: 'success',
                lastConnectedAt: CONNECTED_AT,
                configVersion: 'version-one',
            },
        });
        interceptNextUpdate((current) => current
            ? {
                ...current,
                configVersion: 'version-two',
                enabled: false,
                connectionStatus: 'untested',
                lastConnectedAt: null,
            }
            : current);
        await expect(service.updateConfig({ input: { enabled: true }, admin: ADMIN })).rejects.toBeInstanceOf(common_1.ConflictException);
        const stored = getRow();
        expect(stored.enabled).toBe(false);
        expect(stored.configVersion).toBe('version-two');
        expect(stored.connectionStatus).toBe('untested');
    });
});
describe('AiService generation guards', () => {
    it('uses the saved model and current credentials for generation', async () => {
        const fetchMock = jest.fn().mockResolvedValue(generationOkResponse('Answer'));
        globalThis.fetch = fetchMock;
        const { service } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                model: 'gemini-3.5-flash-lite',
                enabled: true,
                connectionStatus: 'success',
                lastConnectedAt: CONNECTED_AT,
            },
        });
        const result = await service.generateText({ prompt: 'Hello' });
        expect(result).toMatchObject({ text: 'Answer', model: 'gemini-3.5-flash-lite' });
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toContain('/models/gemini-3.5-flash-lite:generateContent');
        expect(init.headers).toMatchObject({ 'x-goog-api-key': SECRET });
    });
    it('refuses generation when AI is disabled', async () => {
        const fetchMock = jest.fn();
        globalThis.fetch = fetchMock;
        const { service } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                enabled: false,
                connectionStatus: 'success',
                lastConnectedAt: CONNECTED_AT,
            },
        });
        await expect(service.generateText({ prompt: 'Hello' })).rejects.toBeInstanceOf(common_1.ServiceUnavailableException);
        expect(fetchMock).not.toHaveBeenCalled();
    });
    it('refuses generation when credentials are untested', async () => {
        const fetchMock = jest.fn();
        globalThis.fetch = fetchMock;
        const { service } = makeService({
            initial: {
                apiKeyEncrypted: (0, credentials_1.encryptSecret)(SECRET, AI_KEY),
                enabled: true,
                connectionStatus: 'untested',
                lastConnectedAt: null,
            },
        });
        const error = await service
            .generateText({ prompt: 'Hello' })
            .catch((err) => err);
        expect(error).toBeInstanceOf(common_1.ServiceUnavailableException);
        expect(error.message).toContain('Test the connection');
        expect(fetchMock).not.toHaveBeenCalled();
        await expect(service.generateWithTools({
            prompt: 'Hello',
            tools: [{ name: 'tool', description: 'Tool' }],
        })).rejects.toBeInstanceOf(common_1.ServiceUnavailableException);
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
describe('AI admin permissions', () => {
    function makeContext(req) {
        return {
            switchToHttp: () => ({ getRequest: () => req }),
            getHandler: () => () => undefined,
            getClass: () => class {
            },
        };
    }
    function makeGuard(params) {
        const auth = {
            api: {
                getSession: jest.fn().mockResolvedValue(params.sessionUserId
                    ? { user: { id: params.sessionUserId }, session: {} }
                    : null),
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
        };
        return new admin_guard_1.PlatformAdminGuard(auth, db, reflector);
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
        await expect(guard.canActivate(makeContext({ headers: {} }))).rejects.toBeInstanceOf(common_1.UnauthorizedException);
    });
    it('rejects an admin without the settings permission', async () => {
        const guard = makeGuard({
            sessionUserId: 'user-1',
            required: ['settings:manage'],
            dbUser: baseUser,
        });
        await expect(guard.canActivate(makeContext({ headers: {} }))).rejects.toBeInstanceOf(common_1.ForbiddenException);
    });
    it('rejects a user who is not a platform admin', async () => {
        const guard = makeGuard({
            sessionUserId: 'user-1',
            required: ['settings:read'],
            dbUser: { ...baseUser, platformRole: 'none' },
        });
        await expect(guard.canActivate(makeContext({ headers: {} }))).rejects.toBeInstanceOf(common_1.ForbiddenException);
    });
    it('allows a super admin and attaches the admin context', async () => {
        const guard = makeGuard({
            sessionUserId: 'user-1',
            required: ['settings:manage'],
            dbUser: { ...baseUser, platformRole: 'super_admin' },
        });
        const req = { headers: {} };
        await expect(guard.canActivate(makeContext(req))).resolves.toBe(true);
        expect(req.adminContext).toMatchObject({
            userId: 'user-1',
            platformRole: 'super_admin',
        });
    });
    it('protects admin AI endpoints with settings permissions', () => {
        const readPermissions = Reflect.getMetadata(admin_guard_1.ADMIN_PERMISSIONS_KEY, admin_ai_controller_1.AdminAiController.prototype.getConfig);
        const managePermissions = Reflect.getMetadata(admin_guard_1.ADMIN_PERMISSIONS_KEY, admin_ai_controller_1.AdminAiController.prototype.updateConfig);
        expect(readPermissions).toEqual(['settings:read']);
        expect(managePermissions).toEqual(['settings:manage']);
        for (const method of ['testConnection', 'setApiKey', 'removeApiKey']) {
            expect(Reflect.getMetadata(admin_guard_1.ADMIN_PERMISSIONS_KEY, admin_ai_controller_1.AdminAiController.prototype[method])).toEqual(['settings:manage']);
        }
    });
});
//# sourceMappingURL=ai-config.spec.js.map