import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { encryptSecret, generateWebhookSecret } from '@aiem/auth/credentials';
import {
  and,
  auditLogs,
  desc,
  eq,
  sql,
  storeConnections,
  stores,
  syncRuns,
  webhookEvents,
  type Database,
} from '@aiem/database';
import {
  WooCommerceClient,
  WooCommerceError,
  buildWooCommerceBaseUrl,
} from '@aiem/integration-sdk';
import type { TenantContext } from '@aiem/types';
import type { TriggerSyncInput, WooCommerceConnectInput } from '@aiem/validation';
import type { ApiEnv } from '../../common/config';
import { API_ENV, DRIZZLE_DB } from '../../common/infrastructure.module';
import { DEFAULT_STORE_SCOPES } from '../../common/store-scopes';
import { SyncQueueService } from './sync-queue.service';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class WooCommerceService {
  private readonly logger = new Logger(WooCommerceService.name);

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly syncQueue: SyncQueueService,
  ) {}

  protected createClient(
    baseUrl: string,
    consumerKey: string,
    consumerSecret: string,
  ): WooCommerceClient {
    return new WooCommerceClient({
      baseUrl,
      consumerKey,
      consumerSecret,
    });
  }

  private async requireOwnedStore(
    ctx: TenantContext,
    storeId: string,
  ) {
    if (!UUID_RE.test(storeId)) {
      throw new NotFoundException('Store not found in organization');
    }
    const rows = await this.db
      .select({
        id: stores.id,
        organizationId: stores.organizationId,
        name: stores.name,
        platform: stores.platform,
        normalizedDomain: stores.normalizedDomain,
        status: stores.status,
        lastSyncedAt: stores.lastSyncedAt,
        lastErrorMessage: stores.lastErrorMessage,
      })
      .from(stores)
      .where(
        and(
          eq(stores.id, storeId),
          eq(stores.organizationId, ctx.organizationId),
        ),
      )
      .limit(1);
    const store = rows[0];
    if (!store) {
      throw new NotFoundException('Store not found in organization');
    }
    if (store.platform !== 'woocommerce') {
      throw new BadRequestException(
        'Only WooCommerce stores can use WooCommerce credentials.',
      );
    }
    return store;
  }

  private async recordAudit(
    ctx: TenantContext,
    storeId: string,
    action: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    try {
      await this.db.insert(auditLogs).values({
        organizationId: ctx.organizationId,
        storeId,
        actorType: 'user',
        actorUserId: ctx.userId,
        action,
        resourceType: 'store',
        resourceId: storeId,
        metadataJson: metadata,
      });
    } catch {
      // Audit failure must not leak credentials or break the response.
    }
  }

  async connectStore(
    ctx: TenantContext,
    storeId: string,
    input: WooCommerceConnectInput,
  ) {
    const store = await this.requireOwnedStore(ctx, storeId);
    let baseUrl: string;
    try {
      baseUrl = buildWooCommerceBaseUrl(store.normalizedDomain, {
        allowInsecureLocalhost: this.env.NODE_ENV !== 'production',
      });
    } catch {
      throw new BadRequestException(
        'Enter a valid WooCommerce website URL before connecting credentials.',
      );
    }

    try {
      const client = this.createClient(
        baseUrl,
        input.consumerKey,
        input.consumerSecret,
      );
      await client.validateCredentials();
    } catch (error) {
      const errorCode =
        error instanceof WooCommerceError ? error.code : 'unknown';
      await this.recordAudit(ctx, storeId, 'store.woocommerce_connect.failed', {
        errorCode,
      });
      this.logger.warn(
        `WooCommerce credential validation failed for store ${storeId} (${errorCode})`,
      );
      if (!(error instanceof WooCommerceError)) {
        throw new BadGatewayException(
          'Could not verify WooCommerce credentials.',
        );
      }
      if (
        error.code === 'invalid_credentials' ||
        error.code === 'permission_denied'
      ) {
        throw new BadRequestException(error.message);
      }
      if (error.code === 'not_found') {
        throw new BadRequestException(
          'WooCommerce REST API was not found at this store URL. Check the store URL and REST API access.',
        );
      }
      if (error.code === 'invalid_request') {
        throw new BadRequestException(
          'WooCommerce rejected the request. Check the store URL and credentials.',
        );
      }
      throw new BadGatewayException(error.message);
    }

    const now = new Date();
    const encryptionKey = this.env.CREDENTIALS_ENCRYPTION_KEY;
    const { rawWebhookSecret: webhookSecret, webhookSecretEncrypted } =
      generateWebhookSecret(encryptionKey);
    const consumerKeyEncrypted = encryptSecret(input.consumerKey, encryptionKey);
    const consumerSecretEncrypted = encryptSecret(
      input.consumerSecret,
      encryptionKey,
    );
    const keyLastFour = input.consumerKey.slice(-4);

    await this.db.transaction(async (tx) => {
      await tx
        .insert(storeConnections)
        .values({
          organizationId: ctx.organizationId,
          storeId,
          platform: 'woocommerce',
          authMode: 'woocommerce_rest',
          status: 'connected',
          scopes: [...DEFAULT_STORE_SCOPES],
          woocommerceConsumerKeyEncrypted: consumerKeyEncrypted,
          woocommerceConsumerSecretEncrypted: consumerSecretEncrypted,
          woocommerceKeyLastFour: keyLastFour,
          woocommerceWebhookSecretEncrypted: webhookSecretEncrypted,
          woocommerceProductsSyncedAt: null,
          woocommerceOrdersSyncedAt: null,
          woocommerceCustomersSyncedAt: null,
          connectedAt: now,
          lastVerifiedAt: now,
          lastError: null,
          updatedAt: now,
        })
        .onConflictDoUpdate({
          target: storeConnections.storeId,
          set: {
            organizationId: ctx.organizationId,
            platform: 'woocommerce',
            authMode: 'woocommerce_rest',
            status: 'connected',
            woocommerceConsumerKeyEncrypted: consumerKeyEncrypted,
            woocommerceConsumerSecretEncrypted: consumerSecretEncrypted,
            woocommerceKeyLastFour: keyLastFour,
            woocommerceWebhookSecretEncrypted: webhookSecretEncrypted,
            woocommerceProductsSyncedAt: null,
            woocommerceOrdersSyncedAt: null,
            woocommerceCustomersSyncedAt: null,
            connectedAt: now,
            lastVerifiedAt: now,
            lastError: null,
            updatedAt: now,
          },
        });

      await tx
        .update(stores)
        .set({
          status: 'connected',
          integratedAt: sql`coalesce(${stores.integratedAt}, now())`,
          lastErrorMessage: null,
          updatedAt: now,
        })
        .where(
          and(
            eq(stores.id, storeId),
            eq(stores.organizationId, ctx.organizationId),
          ),
        );
    });

    let syncQueued = false;
    let syncJobId: string | null = null;
    try {
      syncJobId = await this.syncQueue.enqueue(
        {
          organizationId: ctx.organizationId,
          storeId,
          syncType: 'full',
        },
        { jobId: `sync_initial_${storeId}_${now.getTime()}` },
      );
      syncQueued = true;
    } catch (error) {
      this.logger.error(
        `Initial WooCommerce sync enqueue failed for store ${storeId} (${error instanceof Error ? error.name : 'unknown'})`,
      );
    }

    await this.recordAudit(ctx, storeId, 'store.woocommerce_connected', {
      keyLastFour,
      syncQueued,
    });
    this.logger.log(
      `WooCommerce credentials connected for store ${storeId} key=${keyLastFour} syncQueued=${syncQueued}`,
    );

    return {
      storeId,
      platform: 'woocommerce' as const,
      status: 'connected' as const,
      keyLastFour,
      connectedAt: now.toISOString(),
      webhookSecret,
      webhookUrl: `/api/v1/ingest/webhooks/${storeId}`,
      authorizedResources: ['products', 'orders', 'customers'],
      syncQueued,
      syncJobId,
    };
  }

  async triggerSync(
    ctx: TenantContext,
    storeId: string,
    input: TriggerSyncInput,
  ) {
    const store = await this.requireOwnedStore(ctx, storeId);
    if (store.status === 'disconnected') {
      throw new BadRequestException(
        'This store is disconnected. Reconnect WooCommerce credentials before syncing.',
      );
    }

    const connectionRows = await this.db
      .select({
        woocommerceConsumerKeyEncrypted:
          storeConnections.woocommerceConsumerKeyEncrypted,
        woocommerceConsumerSecretEncrypted:
          storeConnections.woocommerceConsumerSecretEncrypted,
      })
      .from(storeConnections)
      .where(
        and(
          eq(storeConnections.organizationId, ctx.organizationId),
          eq(storeConnections.storeId, storeId),
        ),
      )
      .limit(1);
    const connection = connectionRows[0];
    if (
      !connection?.woocommerceConsumerKeyEncrypted ||
      !connection.woocommerceConsumerSecretEncrypted
    ) {
      throw new BadRequestException(
        'Connect WooCommerce REST credentials before syncing.',
      );
    }

    const runningRows = await this.db
      .select({ id: syncRuns.id })
      .from(syncRuns)
      .where(
        and(
          eq(syncRuns.organizationId, ctx.organizationId),
          eq(syncRuns.storeId, storeId),
          eq(syncRuns.status, 'running'),
        ),
      )
      .limit(1);
    if (runningRows[0]) {
      throw new ConflictException('A sync is already running for this store.');
    }

    const syncType = input.syncType;
    let jobId: string;
    try {
      jobId = await this.syncQueue.enqueue({
        organizationId: ctx.organizationId,
        storeId,
        syncType,
      });
    } catch (error) {
      this.logger.error(
        `Sync enqueue failed for store ${storeId} (${error instanceof Error ? error.name : 'unknown'})`,
      );
      throw new ServiceUnavailableException(
        'Could not queue synchronization. Try again.',
      );
    }

    await this.recordAudit(ctx, storeId, 'store.sync_requested', {
      syncType,
      jobId,
    });
    this.logger.log(
      `WooCommerce ${syncType} sync queued for store ${storeId} job=${jobId}`,
    );

    return {
      accepted: true,
      queued: true,
      storeId,
      syncType,
      jobId,
    };
  }

  async getSyncStatus(ctx: TenantContext, storeId: string) {
    const store = await this.requireOwnedStore(ctx, storeId);
    const [connectionRows, runRows, eventRows] = await Promise.all([
      this.db
        .select({
          status: storeConnections.status,
          authMode: storeConnections.authMode,
          keyLastFour: storeConnections.woocommerceKeyLastFour,
          connectedAt: storeConnections.connectedAt,
          lastVerifiedAt: storeConnections.lastVerifiedAt,
          lastError: storeConnections.lastError,
          productsSyncedAt: storeConnections.woocommerceProductsSyncedAt,
          ordersSyncedAt: storeConnections.woocommerceOrdersSyncedAt,
          customersSyncedAt: storeConnections.woocommerceCustomersSyncedAt,
          updatedAt: storeConnections.updatedAt,
        })
        .from(storeConnections)
        .where(
          and(
            eq(storeConnections.organizationId, ctx.organizationId),
            eq(storeConnections.storeId, storeId),
          ),
        )
        .limit(1),
      this.db
        .select({
          id: syncRuns.id,
          syncType: syncRuns.syncType,
          status: syncRuns.status,
          itemsProcessed: syncRuns.itemsProcessed,
          detailsJson: syncRuns.detailsJson,
          errorCode: syncRuns.errorCode,
          errorMessage: syncRuns.errorMessage,
          startedAt: syncRuns.startedAt,
          completedAt: syncRuns.completedAt,
        })
        .from(syncRuns)
        .where(
          and(
            eq(syncRuns.organizationId, ctx.organizationId),
            eq(syncRuns.storeId, storeId),
          ),
        )
        .orderBy(desc(syncRuns.startedAt))
        .limit(10),
      this.db
        .select({
          eventId: webhookEvents.eventId,
          eventType: webhookEvents.eventType,
          status: webhookEvents.status,
          attempts: webhookEvents.attempts,
          lastError: webhookEvents.lastError,
          receivedAt: webhookEvents.receivedAt,
          updatedAt: webhookEvents.updatedAt,
        })
        .from(webhookEvents)
        .where(
          and(
            eq(webhookEvents.organizationId, ctx.organizationId),
            eq(webhookEvents.storeId, storeId),
          ),
        )
        .orderBy(desc(webhookEvents.receivedAt))
        .limit(10),
    ]);

    const connection = connectionRows[0];
    const syncRunsView = runRows.map((run) => ({
      id: run.id,
      syncType: run.syncType,
      status: run.status,
      itemsProcessed: run.itemsProcessed,
      details: run.detailsJson ?? {},
      errorCode: run.errorCode,
      errorMessage: run.errorMessage,
      startedAt: run.startedAt.toISOString(),
      completedAt: run.completedAt?.toISOString() ?? null,
      durationMs: run.completedAt
        ? Math.max(0, run.completedAt.getTime() - run.startedAt.getTime())
        : null,
    }));

    return {
      store: {
        id: store.id,
        name: store.name,
        platform: store.platform,
        status: store.status,
        lastSyncedAt: store.lastSyncedAt?.toISOString() ?? null,
        lastErrorMessage: store.lastErrorMessage,
      },
      connection: connection
        ? {
            status: connection.status,
            authMode: connection.authMode,
            keyLastFour: connection.keyLastFour,
            connectedAt: connection.connectedAt?.toISOString() ?? null,
            lastVerifiedAt: connection.lastVerifiedAt?.toISOString() ?? null,
            lastError: connection.lastError,
            productsSyncedAt:
              connection.productsSyncedAt?.toISOString() ?? null,
            ordersSyncedAt: connection.ordersSyncedAt?.toISOString() ?? null,
            customersSyncedAt:
              connection.customersSyncedAt?.toISOString() ?? null,
            updatedAt: connection.updatedAt.toISOString(),
          }
        : null,
      latestSyncRun: syncRunsView[0] ?? null,
      syncRuns: syncRunsView,
      webhookEvents: eventRows.map((event) => ({
        eventId: event.eventId,
        eventType: event.eventType,
        status: event.status,
        attempts: event.attempts,
        lastError: event.lastError,
        receivedAt: event.receivedAt.toISOString(),
        updatedAt: event.updatedAt.toISOString(),
      })),
    };
  }
}
