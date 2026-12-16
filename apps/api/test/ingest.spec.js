"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const common_1 = require("@nestjs/common");
const credentials_1 = require("@aiem/auth/credentials");
const integration_sdk_1 = require("@aiem/integration-sdk");
const ingest_controller_1 = require("../src/modules/ingest/ingest.controller");
const TEST_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const SECRET = 'whsec_test_secret';
const ENV = {
    NODE_ENV: 'test',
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
function selectChain(result) {
    const chain = {};
    chain.from = () => chain;
    chain.where = () => chain;
    chain.limit = () => Promise.resolve(result);
    return chain;
}
function makeController(options = {}) {
    const selectResults = [
        [{ organizationId: 'org-1' }],
        [
            {
                webhookSecretEncrypted: (0, credentials_1.encryptSecret)(SECRET, TEST_KEY),
            },
        ],
    ];
    const select = jest.fn().mockImplementation(() => selectChain(selectResults.shift() ?? []));
    const insertValues = jest.fn();
    const onConflictDoNothing = jest.fn();
    const returning = jest.fn().mockResolvedValue(options.inserted ?? [{ id: 'event-row-1' }]);
    onConflictDoNothing.mockReturnValue({ returning });
    insertValues.mockReturnValue({ onConflictDoNothing });
    const insert = jest.fn().mockReturnValue({ values: insertValues });
    const updateSets = [];
    const update = jest.fn().mockImplementation(() => ({
        set: (payload) => {
            updateSets.push(payload);
            return { where: jest.fn().mockResolvedValue(undefined) };
        },
    }));
    const enqueue = options.enqueue ?? jest.fn().mockResolvedValue(undefined);
    const db = { select, insert, update };
    const controller = new ingest_controller_1.IngestController(db, ENV, { enqueue });
    return {
        controller,
        db,
        insertValues,
        insert,
        onConflictDoNothing,
        updateSets,
        enqueue,
    };
}
const RAW_BODY = `{\n  "eventId": "evt-1",\n  "eventType": "order.created",\n  "occurredAt": "2026-12-16T10:00:00.000Z",\n  "schemaVersion": "2026-12-01",\n  "sourceObjectId": "ord-1",\n  "payload": { "totalCents": 2500 }\n}`;
const PARSED_BODY = JSON.parse(RAW_BODY);
const NOW_SECONDS = Math.floor(Date.now() / 1000);
function webhookRequest(rawBody = RAW_BODY) {
    return {
        rawBody: Buffer.from(rawBody),
        body: JSON.parse(rawBody),
    };
}
describe('IngestController webhooks', () => {
    it('verifies the signature against the raw request body', async () => {
        const ctx = makeController();
        const signature = (0, integration_sdk_1.signWebhookPayload)(RAW_BODY, SECRET, NOW_SECONDS);
        expect(JSON.stringify(PARSED_BODY)).not.toBe(RAW_BODY);
        const result = await ctx.controller.receiveWebhook('store-1', signature, String(NOW_SECONDS), webhookRequest());
        expect(result).toMatchObject({
            accepted: true,
            duplicate: false,
            queued: true,
            eventId: 'evt-1',
        });
        expect(ctx.insert).toHaveBeenCalledTimes(1);
        expect(ctx.insertValues).toHaveBeenCalledWith(expect.objectContaining({
            eventId: 'evt-1',
            status: 'received',
        }));
        expect(ctx.onConflictDoNothing).toHaveBeenCalledTimes(1);
        expect(ctx.enqueue).toHaveBeenCalledTimes(1);
        expect(ctx.updateSets).toContainEqual(expect.objectContaining({ status: 'queued' }));
        expect(ctx.updateSets.some((set) => 'lastSyncedAt' in set)).toBe(false);
    });
    it('rejects an invalid signature and stores nothing', async () => {
        const ctx = makeController();
        const badSignature = (0, integration_sdk_1.signWebhookPayload)(RAW_BODY, 'wrong-secret', NOW_SECONDS);
        await expect(ctx.controller.receiveWebhook('store-1', badSignature, String(NOW_SECONDS), webhookRequest())).rejects.toBeInstanceOf(common_1.UnauthorizedException);
        expect(ctx.insert).not.toHaveBeenCalled();
        expect(ctx.enqueue).not.toHaveBeenCalled();
    });
    it('preserves timestamp validation', async () => {
        const ctx = makeController();
        const oldTimestamp = NOW_SECONDS - 3600;
        const signature = (0, integration_sdk_1.signWebhookPayload)(RAW_BODY, SECRET, oldTimestamp);
        await expect(ctx.controller.receiveWebhook('store-1', signature, String(oldTimestamp), webhookRequest())).rejects.toBeInstanceOf(common_1.UnauthorizedException);
        expect(ctx.insert).not.toHaveBeenCalled();
        expect(ctx.enqueue).not.toHaveBeenCalled();
    });
    it('does not enqueue or process duplicate events again', async () => {
        const ctx = makeController({ inserted: [] });
        const signature = (0, integration_sdk_1.signWebhookPayload)(RAW_BODY, SECRET, NOW_SECONDS);
        const result = await ctx.controller.receiveWebhook('store-1', signature, String(NOW_SECONDS), webhookRequest());
        expect(result).toMatchObject({
            accepted: true,
            duplicate: true,
            queued: false,
        });
        expect(ctx.enqueue).not.toHaveBeenCalled();
        expect(ctx.updateSets).toHaveLength(0);
    });
    it('marks the event failed when queue enqueueing fails', async () => {
        const enqueue = jest.fn().mockRejectedValue(new Error('redis down'));
        const ctx = makeController({ enqueue });
        const signature = (0, integration_sdk_1.signWebhookPayload)(RAW_BODY, SECRET, NOW_SECONDS);
        const result = await ctx.controller.receiveWebhook('store-1', signature, String(NOW_SECONDS), webhookRequest());
        expect(result).toMatchObject({
            accepted: true,
            duplicate: false,
            queued: false,
        });
        expect(ctx.updateSets).toContainEqual(expect.objectContaining({ status: 'failed', lastError: 'redis down' }));
    });
});
describe('IngestController ping', () => {
    it('updates connection verification without changing lastSyncedAt', async () => {
        const updateSets = [];
        const update = jest.fn().mockImplementation(() => ({
            set: (payload) => {
                updateSets.push(payload);
                return { where: jest.fn().mockResolvedValue(undefined) };
            },
        }));
        const controller = new ingest_controller_1.IngestController({ update }, ENV, { enqueue: jest.fn() });
        const result = await controller.ping({
            storeAuth: {
                organizationId: 'org-1',
                storeId: 'store-1',
                scopes: ['ingest:write'],
            },
        });
        expect(result).toMatchObject({ ok: true, storeId: 'store-1' });
        expect(updateSets).toHaveLength(2);
        expect(updateSets.some((set) => 'lastVerifiedAt' in set)).toBe(true);
        expect(updateSets.some((set) => 'lastSyncedAt' in set)).toBe(false);
    });
});
//# sourceMappingURL=ingest.spec.js.map