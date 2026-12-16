import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  subscriptionPlans,
  subscriptions,
} from '@aiem/database';
import {
  createDefaultWorkspace,
  FreePlanConfigurationError,
  resolveFreePlanId,
} from '../src/workspace.js';

function makeFakeDb(freePlanRows: Array<{ id: string; isActive: boolean }>) {
  const inserted: Array<{ table: unknown; values: Record<string, unknown> }> = [];
  const select = vi.fn().mockImplementation(() => {
    let table: unknown;
    const chain: Record<string, unknown> = {};
    chain.from = (value: unknown) => {
      table = value;
      return chain;
    };
    chain.where = () => chain;
    chain.orderBy = () => chain;
    chain.limit = () =>
      Promise.resolve(table === subscriptionPlans ? freePlanRows : []);
    return chain;
  });
  const tx = {
    insert: (table: unknown) => ({
      values: (values: Record<string, unknown>) => {
        inserted.push({ table, values });
        return Promise.resolve();
      },
    }),
  };
  const transaction = vi
    .fn()
    .mockImplementation(async (cb: (t: typeof tx) => Promise<void>) => {
      await cb(tx);
    });
  return { db: { select, transaction } as never, inserted, transaction };
}

const USER = { id: 'user-1', name: 'Shop Owner', email: 'owner@example.com' };

afterEach(() => {
  vi.restoreAllMocks();
});

describe('@aiem/auth workspace free plan assignment', () => {
  it('assigns the configured active Free plan to a new workspace', async () => {
    const { db, inserted, transaction } = makeFakeDb([
      { id: 'free-plan-1', isActive: true },
    ]);
    await createDefaultWorkspace(db, USER);

    expect(transaction).toHaveBeenCalledTimes(1);
    const subscriptionInsert = inserted.find(
      (entry) => entry.table === subscriptions,
    );
    expect(subscriptionInsert?.values.planId).toBe('free-plan-1');
    expect(subscriptionInsert?.values.status).toBe('active');
  });

  it('fails safely when the Free plan is missing', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db, transaction } = makeFakeDb([]);

    await expect(createDefaultWorkspace(db, USER)).rejects.toBeInstanceOf(
      FreePlanConfigurationError,
    );
    expect(transaction).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalled();
  });

  it('fails safely when the Free plan is inactive', async () => {
    const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { db, transaction } = makeFakeDb([
      { id: 'free-plan-1', isActive: false },
    ]);

    await expect(createDefaultWorkspace(db, USER)).rejects.toBeInstanceOf(
      FreePlanConfigurationError,
    );
    expect(transaction).not.toHaveBeenCalled();
    expect(errorLog).toHaveBeenCalled();
  });

  it('resolves only an active Free plan', async () => {
    const active = makeFakeDb([{ id: 'free-plan-1', isActive: true }]);
    await expect(resolveFreePlanId(active.db)).resolves.toBe('free-plan-1');

    const inactive = makeFakeDb([{ id: 'free-plan-1', isActive: false }]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(resolveFreePlanId(inactive.db)).rejects.toBeInstanceOf(
      FreePlanConfigurationError,
    );
  });
});
