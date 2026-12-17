import { z } from 'zod';
import { ControlledToolRegistry } from '@aiem/ai-tools';
import { StoreMetadataService } from './store-metadata.service';

export const STORE_METADATA_READ_TOOL = 'store.metadata.read';

export function createAgentToolRegistry(
  storeMetadata: StoreMetadataService,
): ControlledToolRegistry {
  const registry = new ControlledToolRegistry(async ({ organizationId, storeId }) =>
    storeMetadata.verifyStoreAccess(organizationId, storeId),
  );

  registry.register({
    name: STORE_METADATA_READ_TOOL,
    description:
      'Read basic metadata for the store bound to this conversation. Returns only store name, platform, status, currency, timezone, and last sync time.',
    mode: 'read',
    requiresApproval: false,
    scope: 'store',
    inputSchema: z.object({}).strict(),
    execute: async (context) => {
      const metadata = await storeMetadata.getStoreMetadata(
        context.organizationId,
        context.storeId!,
      );
      if (!metadata) {
        throw new Error('Store metadata is unavailable');
      }
      return metadata;
    },
  });

  return registry;
}
