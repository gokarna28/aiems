import { Logger, ServiceUnavailableException } from '@nestjs/common';
import { subscriptions } from '@aiem/database';
import { OrganizationsService } from '../src/modules/organizations/organizations.service';

function makeChain(result: unknown) {
  const chain: Record<string, unknown> = {};
  const methods = ['from', 'where', 'orderBy', 'limit'];
  for (const method of methods) {
    chain[method] = () => chain;
  }
  chain.limit = () => Promise.resolve(result);
  return chain;
}

function makeDb(
  freePlanRows: Array<{ id: string; isActive: boolean }>,
  existingSlugRows: unknown[] = [],
) {
  const inserted: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  let selectCall = 0;
  const select = jest.fn().mockImplementation(() => {
    selectCall += 1;
    if (selectCall === 1) return makeChain(existingSlugRows);
    return makeChain(freePlanRows);
  });
  const tx = {
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserted.push({ table, values });
        return Promise.resolve();
      },
    }),
  };
  const transaction = jest
    .fn()
    .mockImplementation(async (cb: (t: typeof tx) => Promise<void>) => {
      await cb(tx);
    });
  return { db: { select, transaction } as never, inserted, transaction };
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
    const service = new OrganizationsService(db);
    const result = await service.createOrganization('user-1', INPUT);

    expect(result.slug).toBe('acme-shop');
    expect(transaction).toHaveBeenCalledTimes(1);
    const subscriptionInsert = inserted.find(
      (entry) => entry.table === subscriptions,
    );
    expect(subscriptionInsert?.values.planId).toBe('free-plan-1');
  });

  it('fails safely when the Free plan is missing', async () => {
    const errorLog = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { db, transaction } = makeDb([]);
    const service = new OrganizationsService(db);

    await expect(service.createOrganization('user-1', INPUT)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(transaction).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalled();
  });

  it('fails safely when the Free plan is inactive', async () => {
    const errorLog = jest.spyOn(Logger.prototype, 'error').mockImplementation();
    const { db, transaction } = makeDb([
      { id: 'free-plan-1', isActive: false },
    ]);
    const service = new OrganizationsService(db);

    await expect(service.createOrganization('user-1', INPUT)).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
    expect(transaction).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalled();
  });
});
