import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  storeConnections,
  stores,
  syncRuns,
  type Database,
} from '@aiem/database';
import { COMMERCE_SYNC_RECONCILE_INTERVAL_MS, type SyncType } from '@aiem/types';

export interface ReconcileSyncPayload {
  organizationId: string;
  storeId: string;
  syncType: SyncType;
}

export interface ReconcileDeps {
  db: Database;
  enqueue: (
    payload: ReconcileSyncPayload,
    options: { jobId: string },
  ) => Promise<unknown>;
  now?: () => Date;
  reconcileIntervalMs?: number;
  staleRunMs?: number;
  maxStoresPerTick?: number;
  onEvent?: (event: Record<string, unknown>) => void;
}

export interface ReconcileResult {
  staleRunsFailed: number;
  staleStoresMarkedError: number;
  eligibleStores: number;
  enqueued: number;
  enqueueFailed: number;
}

const DEFAULT_STALE_RUN_MS = 30 * 60 * 1000;

function safeEvent(
  deps: ReconcileDeps,
  event: Record<string, unknown>,
): void {
  try {
    deps.onEvent?.(event);
  } catch {
    // Observability must never stop recovery.
  }
}

export async function runReconciliationTick(
  deps: ReconcileDeps,
): Promise<ReconcileResult> {
  const now = deps.now ? deps.now() : new Date();
  const intervalMs =
    deps.reconcileIntervalMs ?? COMMERCE_SYNC_RECONCILE_INTERVAL_MS;
  const staleMs = deps.staleRunMs ?? DEFAULT_STALE_RUN_MS;
  const cutoff = new Date(now.getTime() - intervalMs);
  const staleCutoff = new Date(now.getTime() - staleMs);

  const staleRuns = await deps.db
    .update(syncRuns)
    .set({
      status: 'failed',
      errorCode: 'sync_stalled',
      errorMessage: 'Synchronization stopped responding.',
      completedAt: now,
    })
    .where(
      and(
        eq(syncRuns.status, 'running'),
        lt(syncRuns.startedAt, staleCutoff),
      ),
    )
    .returning({
      organizationId: syncRuns.organizationId,
      storeId: syncRuns.storeId,
    });

  const staleStoreKeys = new Map<string, string>();
  for (const run of staleRuns) {
    staleStoreKeys.set(`${run.organizationId}:${run.storeId}`, run.storeId);
  }
  let staleStoresMarkedError = 0;
  for (const run of staleRuns) {
    try {
      await deps.db
        .update(stores)
        .set({
          status: 'error',
          lastErrorMessage: 'Synchronization stopped responding.',
          updatedAt: now,
        })
        .where(
          and(
            eq(stores.organizationId, run.organizationId),
            eq(stores.id, run.storeId),
            eq(stores.status, 'syncing'),
          ),
        );
      await deps.db
        .update(storeConnections)
        .set({
          status: 'error',
          lastError: 'Synchronization stopped responding.',
          updatedAt: now,
        })
        .where(
          and(
            eq(storeConnections.organizationId, run.organizationId),
            eq(storeConnections.storeId, run.storeId),
          ),
        );
      staleStoresMarkedError += 1;
    } catch {
      safeEvent(deps, {
        event: 'sync.reconcile.recovery_failed',
        storeId: run.storeId,
      });
    }
  }
  if (staleRuns.length > 0) {
    safeEvent(deps, {
      event: 'sync.reconcile.recovered',
      staleRunsFailed: staleRuns.length,
      stores: staleStoreKeys.size,
    });
  }

  const maxStores = deps.maxStoresPerTick ?? 1000;
  const eligibleStores = await deps.db
    .select({
      organizationId: stores.organizationId,
      storeId: stores.id,
      lastSyncedAt: stores.lastSyncedAt,
      status: stores.status,
    })
    .from(stores)
    .innerJoin(
      storeConnections,
      and(
        eq(storeConnections.storeId, stores.id),
        eq(storeConnections.organizationId, stores.organizationId),
      ),
    )
    .where(
      and(
        eq(stores.platform, 'woocommerce'),
        inArray(stores.status, ['connected', 'error']),
        isNotNull(storeConnections.woocommerceConsumerKeyEncrypted),
        isNotNull(storeConnections.woocommerceConsumerSecretEncrypted),
        or(
          isNull(stores.lastSyncedAt),
          lte(stores.lastSyncedAt, cutoff),
          and(
            eq(stores.status, 'error'),
            lte(stores.updatedAt, cutoff),
          ),
        ),
      ),
    )
    .limit(maxStores);

  let enqueued = 0;
  let enqueueFailed = 0;
  const bucket = Math.floor(now.getTime() / intervalMs);
  for (const store of eligibleStores) {
    const jobId = `sync_reconcile_${store.storeId}_${bucket}`;
    try {
      await deps.enqueue(
        {
          organizationId: store.organizationId,
          storeId: store.storeId,
          syncType: 'incremental',
        },
        { jobId },
      );
      enqueued += 1;
      safeEvent(deps, {
        event: 'sync.reconcile.enqueued',
        storeId: store.storeId,
        organizationId: store.organizationId,
        jobId,
      });
    } catch {
      enqueueFailed += 1;
      safeEvent(deps, {
        event: 'sync.reconcile.enqueue_failed',
        storeId: store.storeId,
        organizationId: store.organizationId,
      });
    }
  }

  return {
    staleRunsFailed: staleRuns.length,
    staleStoresMarkedError,
    eligibleStores: eligibleStores.length,
    enqueued,
    enqueueFailed,
  };
}
