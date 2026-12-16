"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const common_1 = require("@nestjs/common");
const database_1 = require("@aiem/database");
const organizations_service_1 = require("../src/modules/organizations/organizations.service");
function makeChain(result) {
    const chain = {};
    const methods = ['from', 'where', 'orderBy', 'limit'];
    for (const method of methods) {
        chain[method] = () => chain;
    }
    chain.limit = () => Promise.resolve(result);
    return chain;
}
function makeDb(freePlanRows, existingSlugRows = []) {
    const inserted = [];
    let selectCall = 0;
    const select = jest.fn().mockImplementation(() => {
        selectCall += 1;
        if (selectCall === 1)
            return makeChain(existingSlugRows);
        return makeChain(freePlanRows);
    });
    const tx = {
        insert: (table) => ({
            values: (values) => {
                inserted.push({ table, values });
                return Promise.resolve();
            },
        }),
    };
    const transaction = jest
        .fn()
        .mockImplementation(async (cb) => {
        await cb(tx);
    });
    return { db: { select, transaction }, inserted, transaction };
}
const INPUT = { name: 'Acme Shop', slug: 'acme-shop' };
afterEach(() => {
    jest.restoreAllMocks();
});
describe('OrganizationsService free plan assignment', () => {
    it('assigns the active Free plan to a new organization', async () => {
        const { db, inserted, transaction } = makeDb([
            { id: 'free-plan-1', isActive: true },
        ]);
        const service = new organizations_service_1.OrganizationsService(db);
        const result = await service.createOrganization('user-1', INPUT);
        expect(result.slug).toBe('acme-shop');
        expect(transaction).toHaveBeenCalledTimes(1);
        const subscriptionInsert = inserted.find((entry) => entry.table === database_1.subscriptions);
        expect(subscriptionInsert?.values.planId).toBe('free-plan-1');
    });
    it('fails safely when the Free plan is missing', async () => {
        const errorLog = jest.spyOn(common_1.Logger.prototype, 'error').mockImplementation();
        const { db, transaction } = makeDb([]);
        const service = new organizations_service_1.OrganizationsService(db);
        await expect(service.createOrganization('user-1', INPUT)).rejects.toBeInstanceOf(common_1.ServiceUnavailableException);
        expect(transaction).not.toHaveBeenCalled();
        expect(errorLog).toHaveBeenCalled();
    });
    it('fails safely when the Free plan is inactive', async () => {
        const errorLog = jest.spyOn(common_1.Logger.prototype, 'error').mockImplementation();
        const { db, transaction } = makeDb([
            { id: 'free-plan-1', isActive: false },
        ]);
        const service = new organizations_service_1.OrganizationsService(db);
        await expect(service.createOrganization('user-1', INPUT)).rejects.toBeInstanceOf(common_1.ServiceUnavailableException);
        expect(transaction).not.toHaveBeenCalled();
        expect(errorLog).toHaveBeenCalled();
    });
});
//# sourceMappingURL=organizations.spec.js.map