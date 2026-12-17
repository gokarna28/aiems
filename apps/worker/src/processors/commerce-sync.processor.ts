import type { Job } from 'bullmq';
import { decryptSecret } from '@aiem/auth/credentials';
import {
  and,
  eq,
  storeConnections,
  stores,
  syncRuns,
  type Database,
} from '@aiem/database';
import {
  WooCommerceClient,
  WooCommerceError,
  buildWooCommerceBaseUrl,
  mapWooCustomer,
  mapWooOrder,
  type WooPage,
} from '@aiem/integration-sdk';
import type { SyncType } from '@aiem/types';
import {
  upsertCustomer,
  upsertFetchedWooProduct,
  upsertOrderWithItems,
} from './commerce-ingest';

export interface SyncJobPayload {
  organizationId: string;
  storeId: string;
  syncType: SyncType;
}

export interface SyncRunDetails {
  products: number;
  variants: number;
  inventoryLevels: number;
  customers: number;
  orders: number;
  orderItems: number;
}

export type WooCommerceSyncClient = Pick<
  WooCommerceClient,
  'listProducts' | 'listProductVariations' | 'listOrders' | 'listCustomers'
>;

export interface SyncProcessorDeps {
  db: Database;
  encryptionKey: string;
  createClient: (options: {
    baseUrl: string;
    consumerKey: string;
    consumerSecret: string;
  }) => WooCommerceSyncClient;
  allowInsecureLocalhost?: boolean;
  now?: () => Date;
  onEvent?: (event: Record<string, unknown>) => void;
}

export interface SyncJobResult {
  status: 'completed' | 'skipped';
  runId?: string;
  storeId: string;
  organizationId: string;
  syncType: SyncType;
  itemsProcessed?: number;
  details?: SyncRunDetails;
  reason?: string;
}

const MAX_SYNC_PAGES = 10_000;
const PAGE_SIZE = 100;

async function forEachPage<T>(
  fetchPage: (page: number) => Promise<WooPage<T>>,
  onItem: (item: T) => Promise<void>,
): Promise<void> {
  let page = 1;
  for (;;) {
    const result = await fetchPage(page);
    for (const item of result.items) {
      await onItem(item);
    }
    if (result.items.length === 0 || page >= result.totalPages) return;
    if (page >= MAX_SYNC_PAGES) {
      throw new WooCommerceError(
        'provider_unavailable',
        'WooCommerce pagination limit was reached.',
      );
    }
    page += 1;
  }
}

function emptyDetails(): SyncRunDetails {
  return {
    products: 0,
    variants: 0,
    inventoryLevels: 0,
    customers: 0,
    orders: 0,
    orderItems: 0,
  };
}

function totalItems(details: SyncRunDetails): number {
  return (
    details.products +
    details.variants +
    details.customers +
    details.orders +
    details.orderItems
  );
}

function safeEvent(
  deps: SyncProcessorDeps,
  event: Record<string, unknown>,
): void {
  try {
    deps.onEvent?.(event);
  } catch {
    // Observability must never stop synchronization.
  }
}

export async function processSyncJob(
  job: Job<SyncJobPayload>,
  deps: SyncProcessorDeps,
): Promise<SyncJobResult> {
  const { organizationId, storeId, syncType } = job.data;
  if (
    !organizationId ||
    !storeId ||
    (syncType !== 'full' && syncType !== 'incremental')
  ) {
    throw new Error('Invalid sync job payload.');
  }
  const now = deps.now ?? (() => new Date());
  const storeRows = await deps.db
    .select({
      id: stores.id,
      organizationId: stores.organizationId,
      platform: stores.platform,
      normalizedDomain: stores.normalizedDomain,
      currency: stores.currency,
      status: stores.status,
    })
    .from(stores)
    .where(
      and(eq(stores.id, storeId), eq(stores.organizationId, organizationId)),
    )
    .limit(1);
  const store = storeRows[0];
  if (!store) {
    throw new Error('Store not found for synchronization.');
  }
  if (store.platform !== 'woocommerce') {
    throw new Error('Unsupported store platform for synchronization.');
  }
  if (store.status === 'disconnected') {
    safeEvent(deps, {
      event: 'sync.skipped',
      reason: 'store_disconnected',
      storeId,
      organizationId,
      syncType,
    });
    return {
      status: 'skipped',
      reason: 'store_disconnected',
      storeId,
      organizationId,
      syncType,
    };
  }

  const startedAt = now();
  const runRows = await deps.db
    .insert(syncRuns)
    .values({
      organizationId,
      storeId,
      syncType,
      status: 'running',
      itemsProcessed: 0,
      detailsJson: {},
      startedAt,
    })
    .returning({ id: syncRuns.id });
  const runId = runRows[0]!.id;

  await deps.db
    .update(stores)
    .set({
      status: 'syncing',
      lastErrorMessage: null,
      updatedAt: startedAt,
    })
    .where(and(eq(stores.id, storeId), eq(stores.organizationId, organizationId)));

  safeEvent(deps, {
    event: 'sync.started',
    runId,
    storeId,
    organizationId,
    syncType,
  });

  const scope = { organizationId, storeId };
  const details = emptyDetails();
  const isFull = syncType === 'full';

  try {
    const connectionRows = await deps.db
      .select({
        woocommerceConsumerKeyEncrypted:
          storeConnections.woocommerceConsumerKeyEncrypted,
        woocommerceConsumerSecretEncrypted:
          storeConnections.woocommerceConsumerSecretEncrypted,
        woocommerceProductsSyncedAt:
          storeConnections.woocommerceProductsSyncedAt,
        woocommerceOrdersSyncedAt: storeConnections.woocommerceOrdersSyncedAt,
        woocommerceCustomersSyncedAt:
          storeConnections.woocommerceCustomersSyncedAt,
      })
      .from(storeConnections)
      .where(
        and(
          eq(storeConnections.organizationId, organizationId),
          eq(storeConnections.storeId, storeId),
        ),
      )
      .limit(1);
    const connection = connectionRows[0];
    if (
      !connection?.woocommerceConsumerKeyEncrypted ||
      !connection.woocommerceConsumerSecretEncrypted
    ) {
      throw new WooCommerceError(
        'invalid_request',
        'WooCommerce credentials are not configured.',
      );
    }
    let consumerKey: string;
    let consumerSecret: string;
    try {
      consumerKey = decryptSecret(
        connection.woocommerceConsumerKeyEncrypted,
        deps.encryptionKey,
      );
      consumerSecret = decryptSecret(
        connection.woocommerceConsumerSecretEncrypted,
        deps.encryptionKey,
      );
    } catch {
      throw new WooCommerceError(
        'invalid_request',
        'WooCommerce credentials could not be decrypted.',
      );
    }
    const baseUrl = buildWooCommerceBaseUrl(store.normalizedDomain, {
      allowInsecureLocalhost: deps.allowInsecureLocalhost ?? false,
    });
    const client = deps.createClient({ baseUrl, consumerKey, consumerSecret });

    const productsSince = isFull
      ? undefined
      : connection.woocommerceProductsSyncedAt ?? undefined;
    await forEachPage(
      (page) =>
        client.listProducts({
          page,
          perPage: PAGE_SIZE,
          ...(productsSince ? { modifiedAfter: productsSince } : {}),
        }),
      async (rawProduct) => {
        const result = await upsertFetchedWooProduct(
          deps.db,
          scope,
          client,
          store.currency,
          rawProduct,
        );
        details.products += 1;
        details.variants += result.variantCount;
        details.inventoryLevels += result.variantCount;
      },
    );
    await deps.db
      .update(storeConnections)
      .set({
        woocommerceProductsSyncedAt: startedAt,
        updatedAt: now(),
      })
      .where(
        and(
          eq(storeConnections.organizationId, organizationId),
          eq(storeConnections.storeId, storeId),
        ),
      );

    const customersSince = isFull
      ? undefined
      : connection.woocommerceCustomersSyncedAt ?? undefined;
    await forEachPage(
      (page) =>
        client.listCustomers({
          page,
          perPage: PAGE_SIZE,
          ...(customersSince ? { modifiedAfter: customersSince } : {}),
        }),
      async (rawCustomer) => {
        await upsertCustomer(
          deps.db,
          scope,
          mapWooCustomer(rawCustomer, store.currency),
        );
        details.customers += 1;
      },
    );
    await deps.db
      .update(storeConnections)
      .set({
        woocommerceCustomersSyncedAt: startedAt,
        updatedAt: now(),
      })
      .where(
        and(
          eq(storeConnections.organizationId, organizationId),
          eq(storeConnections.storeId, storeId),
        ),
      );

    const ordersSince = isFull
      ? undefined
      : connection.woocommerceOrdersSyncedAt ?? undefined;
    await forEachPage(
      (page) =>
        client.listOrders({
          page,
          perPage: PAGE_SIZE,
          ...(ordersSince ? { modifiedAfter: ordersSince } : {}),
        }),
      async (rawOrder) => {
        const result = await upsertOrderWithItems(
          deps.db,
          scope,
          mapWooOrder(rawOrder, store.currency),
        );
        details.orders += 1;
        details.orderItems += result.itemCount;
      },
    );
    await deps.db
      .update(storeConnections)
      .set({
        woocommerceOrdersSyncedAt: startedAt,
        updatedAt: now(),
      })
      .where(
        and(
          eq(storeConnections.organizationId, organizationId),
          eq(storeConnections.storeId, storeId),
        ),
      );

    const completedAt = now();
    const itemsProcessed = totalItems(details);
    await deps.db
      .update(syncRuns)
      .set({
        status: 'completed',
        itemsProcessed,
        detailsJson: details as unknown as Record<string, unknown>,
        errorCode: null,
        errorMessage: null,
        completedAt,
      })
      .where(and(eq(syncRuns.id, runId), eq(syncRuns.organizationId, organizationId)));
    await deps.db
      .update(stores)
      .set({
        status: 'connected',
        lastSyncedAt: completedAt,
        lastErrorMessage: null,
        updatedAt: completedAt,
      })
      .where(
        and(eq(stores.id, storeId), eq(stores.organizationId, organizationId)),
      );
    await deps.db
      .update(storeConnections)
      .set({
        status: 'connected',
        lastVerifiedAt: completedAt,
        lastError: null,
        updatedAt: completedAt,
      })
      .where(
        and(
          eq(storeConnections.organizationId, organizationId),
          eq(storeConnections.storeId, storeId),
        ),
      );

    safeEvent(deps, {
      event: 'sync.completed',
      runId,
      storeId,
      organizationId,
      syncType,
      itemsProcessed,
      details,
      durationMs: Math.max(0, completedAt.getTime() - startedAt.getTime()),
    });

    return {
      status: 'completed',
      runId,
      storeId,
      organizationId,
      syncType,
      itemsProcessed,
      details,
    };
  } catch (error) {
    const wooError =
      error instanceof WooCommerceError
        ? error
        : new WooCommerceError('unknown', 'Commerce synchronization failed.');
    const safeMessage = wooError.message.slice(0, 500);
    const failedAt = now();
    try {
      await deps.db
        .update(syncRuns)
        .set({
          status: 'failed',
          itemsProcessed: totalItems(details),
          detailsJson: details as unknown as Record<string, unknown>,
          errorCode: wooError.code,
          errorMessage: safeMessage,
          completedAt: failedAt,
        })
        .where(
          and(
            eq(syncRuns.id, runId),
            eq(syncRuns.organizationId, organizationId),
          ),
        );
      await deps.db
        .update(stores)
        .set({
          status: 'error',
          lastErrorMessage: safeMessage,
          updatedAt: failedAt,
        })
        .where(
          and(eq(stores.id, storeId), eq(stores.organizationId, organizationId)),
        );
      await deps.db
        .update(storeConnections)
        .set({
          status: 'error',
          lastError: safeMessage,
          updatedAt: failedAt,
        })
        .where(
          and(
            eq(storeConnections.organizationId, organizationId),
            eq(storeConnections.storeId, storeId),
          ),
        );
    } catch {
      // Preserve the original safe failure for BullMQ retries.
    }

    safeEvent(deps, {
      event: 'sync.failed',
      runId,
      storeId,
      organizationId,
      syncType,
      errorCode: wooError.code,
      message: safeMessage,
    });
    throw wooError;
  }
}

