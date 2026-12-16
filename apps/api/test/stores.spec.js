"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const stores_service_1 = require("../src/modules/stores/stores.service");
const ctx = { userId: 'u1', organizationId: 'org1', role: 'owner' };
function makeChain(result) {
    const chain = {};
    const methods = ['from', 'innerJoin', 'where', 'orderBy', 'limit'];
    for (const method of methods) {
        chain[method] = () => chain;
    }
    chain.limit = () => Promise.resolve(result);
    chain.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
    return chain;
}
function conflictDb(existingOrganizationId) {
    const future = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    return {
        select: jest.fn().mockImplementation((fields) => {
            if (fields && 'planCode' in fields) {
                return makeChain([
                    {
                        subscriptionId: 'sub1',
                        subscriptionStatus: 'active',
                        trialEndsAt: null,
                        currentPeriodStart: new Date(),
                        currentPeriodEnd: future,
                        planCode: 'free',
                        planName: 'Free',
                        monthlyPriceCents: 0,
                        planActive: true,
                        limits: {
                            maxStores: 1,
                            monthlyAiUnits: 100,
                            monthlyApiRequests: 10000,
                            maxUsers: 2,
                            storageMb: 250,
                            features: ['dashboard', 'alerts', 'platform:woocommerce'],
                        },
                    },
                ]);
            }
            if (fields && 'value' in fields) {
                return makeChain([{ value: 0 }]);
            }
            return makeChain([
                { id: 'existing-store', organizationId: existingOrganizationId },
            ]);
        }),
    };
}
describe('StoresService (unit)', () => {
    it('rejects non-WooCommerce stores', async () => {
        const service = new stores_service_1.StoresService({});
        await expect(service.registerStore(ctx, {
            name: 'Shop',
            platform: 'shopify',
            websiteUrl: 'https://shop.example.com',
            currency: 'USD',
            timezone: 'UTC',
        })).rejects.toThrow('Only WooCommerce stores');
    });
    it('rejects invalid website URLs', async () => {
        const service = new stores_service_1.StoresService({});
        await expect(service.registerStore(ctx, {
            name: 'Shop',
            platform: 'woocommerce',
            websiteUrl: 'not a valid site',
            currency: 'USD',
            timezone: 'UTC',
        })).rejects.toThrow('valid WooCommerce website URL');
    });
    it('rejects a store already registered in the same organization', async () => {
        const service = new stores_service_1.StoresService(conflictDb('org1'));
        await expect(service.registerStore(ctx, {
            name: 'Shop',
            platform: 'woocommerce',
            websiteUrl: 'https://shop.example.com',
            currency: 'USD',
            timezone: 'UTC',
        })).rejects.toThrow('already registered in this organization');
    });
    it('rejects a store already registered to another organization', async () => {
        const service = new stores_service_1.StoresService(conflictDb('other-org'));
        await expect(service.registerStore(ctx, {
            name: 'Shop',
            platform: 'woocommerce',
            websiteUrl: 'https://www.shop.example.com',
            currency: 'USD',
            timezone: 'UTC',
        })).rejects.toThrow('already registered to another organization');
    });
    it('does not return a store owned by another organization', async () => {
        const db = { select: jest.fn().mockReturnValue(makeChain([])) };
        const service = new stores_service_1.StoresService(db);
        await expect(service.getStore(ctx, '11111111-1111-4111-8111-111111111111')).rejects.toThrow('Store not found in organization');
    });
    it('does not generate a pairing code for a store owned by another organization', async () => {
        const db = {
            select: jest.fn().mockReturnValue(makeChain([])),
            transaction: jest.fn(),
        };
        const service = new stores_service_1.StoresService(db);
        await expect(service.generatePairingCode(ctx, '11111111-1111-4111-8111-111111111111')).rejects.toThrow('Store not found in organization');
        expect(db.transaction).not.toHaveBeenCalled();
    });
});
//# sourceMappingURL=stores.spec.js.map