import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ControlledToolRegistry } from '../src/index.js';

describe('@aiem/ai-tools', () => {
  it('validates input and requires tenant context', async () => {
    const registry = new ControlledToolRegistry();
    registry.register({
      name: 'store.summary',
      description: 'Read store summary',
      mode: 'read',
      requiresApproval: false,
      inputSchema: z.object({ storeId: z.string().min(1) }),
      execute: async (ctx, input) => ({
        orgId: ctx.organizationId,
        storeId: input.storeId,
      }),
    });

    const result = await registry.run(
      'store.summary',
      { userId: 'u1', organizationId: 'org1', role: 'owner' },
      { storeId: 'st1' },
    );
    expect(result).toEqual({ orgId: 'org1', storeId: 'st1' });

    await expect(
      registry.run(
        'store.summary',
        { userId: 'u1', organizationId: '', role: 'owner' },
        { storeId: 'st1' },
      ),
    ).rejects.toThrow('organizationId');
  });
});
