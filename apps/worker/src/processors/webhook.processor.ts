import type { Job } from 'bullmq';
import { decryptSecret } from '@aiem/auth/credentials';
import {
  and,
  eq,
  sql,
  storeConnections,
  stores,
  webhookEvents,
  type Database,
} from '@aiem/database';
import {
  WooCommerceClient,
  WooCommerceError,
  buildWooCommerceBaseUrl,
  mapWooCustomer,
  mapWooOrder,
} from '@aiem/integration-sdk';
import {
  deleteCustomerByExternalId,
  deleteOrderByExternalId,
  deleteProductByExternalId,
  upsertCustomer,
  upsertFetchedWooProduct,
  upsertOrderWithItems,
  type WooProductFetchClient,
} from './commerce-ingest';

export interface WebhookJobPayload {
  eventRowId: string;
  organizationId: string;
  storeId: string;
  eventId: string;
  eventType: string;
}

export type WooCommerceWebhookClient = Pick<
  WooCommerceClient,
  'getProduct' | 'getOrder' | 'getCustomer' | 'listProductVariations'
>;

export interface WebhookProcessorDeps {
  db: Database;
  encryptionKey: string;
  createClient: (options: {
    baseUrl: string;
    consumerKey: string;
    consumerSecret: string;
  }) => WooCommerceWebhookClient;
  allowInsecureLocalhost?: boolean;
  now?: () => Date;
  onEvent?: (event: Record<string, unknown>) => void;
}

export interface WebhookJobResult {
  status: 'processed' | 'failed' | 'ignored';
  eventId: string;
  eventType?: string;
  reason?: string;
}

function safeEvent(
  deps: WebhookProcessorDeps,
  event: Record<string, unknown>,
): void {
  try {
    deps.onEvent?.(event);
  } catch {
    // Observability must never stop webhook processing.
  }
}

export async function processWebhookJob(
  job: Job<WebhookJobPayload>,
  deps: WebhookProcessorDeps,
): Promise<WebhookJobResult> {
  const { eventRowId, organizationId, storeId } = job.data;
  if (!eventRowId || !organizationId || !storeId) {
    throw new Error('Invalid webhook job payload.');
  }
  const now = deps.now ?? (() => new Date());
  const eventRows = await deps.db
    .select({
      id: webhookEvents.id,
      eventId: webhookEvents.eventId,
      eventType: webhookEvents.eventType,
      sourceObjectId: webhookEvents.sourceObjectId,
      payloadJson: webhookEvents.payloadJson,
    })
    .from(webhookEvents)
    .where(
      and(
        eq(webhookEvents.id, eventRowId),
        eq(webhookEvents.organizationId, organizationId),
        eq(webhookEvents.storeId, storeId),
      ),
    )
    .limit(1);
  const event = eventRows[0];
  if (!event) {
    return {
      status: 'ignored',
      eventId: job.data.eventId,
      reason: 'event_not_found',
    };
  }

  await deps.db
    .update(webhookEvents)
    .set({
      attempts: sql`${webhookEvents.attempts} + 1`,
      updatedAt: now(),
    })
    .where(
      and(
        eq(webhookEvents.id, eventRowId),
        eq(webhookEvents.organizationId, organizationId),
        eq(webhookEvents.storeId, storeId),
      ),
    );

  const finish = async (
    status: 'processed' | 'failed' | 'ignored',
    reason?: string,
  ): Promise<WebhookJobResult> => {
    await deps.db
      .update(webhookEvents)
      .set({
        status,
        lastError: reason ? reason.slice(0, 500) : null,
        updatedAt: now(),
      })
      .where(
        and(
          eq(webhookEvents.id, eventRowId),
          eq(webhookEvents.organizationId, organizationId),
          eq(webhookEvents.storeId, storeId),
        ),
      );
    safeEvent(deps, {
      event: 'webhook.processed',
      status,
      eventId: event.eventId,
      eventType: event.eventType,
      storeId,
      organizationId,
      ...(reason ? { reason } : {}),
    });
    return {
      status,
      eventId: event.eventId,
      eventType: event.eventType,
      ...(reason ? { reason } : {}),
    };
  };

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
  if (!store) return finish('ignored', 'Store not found.');
  if (store.platform !== 'woocommerce') {
    return finish('ignored', 'Unsupported store platform.');
  }
  if (store.status === 'disconnected') {
    return finish('ignored', 'Store is disconnected.');
  }

  if (!event.eventType.startsWith('woocommerce.')) {
    return finish(
      'ignored',
      'Legacy canonical event is not processed by the WooCommerce REST sync worker.',
    );
  }

  const connectionRows = await deps.db
    .select({
      woocommerceConsumerKeyEncrypted:
        storeConnections.woocommerceConsumerKeyEncrypted,
      woocommerceConsumerSecretEncrypted:
        storeConnections.woocommerceConsumerSecretEncrypted,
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
    return finish('failed', 'WooCommerce credentials are not configured.');
  }

  const topic = event.eventType.slice('woocommerce.'.length);
  const [resource, action] = topic.split('.');
  const sourceId = Number(event.sourceObjectId);
  if (
    !resource ||
    !action ||
    !Number.isInteger(sourceId) ||
    sourceId <= 0
  ) {
    return finish('failed', 'WooCommerce webhook topic or resource id is invalid.');
  }

  try {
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
    const scope = { organizationId, storeId };

    if (resource === 'order') {
      if (action === 'deleted') {
        await deleteOrderByExternalId(deps.db, scope, String(sourceId));
        return finish('processed');
      }
      try {
        const rawOrder = await client.getOrder(sourceId);
        await upsertOrderWithItems(
          deps.db,
          scope,
          mapWooOrder(rawOrder, store.currency),
        );
      } catch (error) {
        if (error instanceof WooCommerceError && error.code === 'not_found') {
          await deleteOrderByExternalId(deps.db, scope, String(sourceId));
        } else {
          throw error;
        }
      }
      return finish('processed');
    }

    if (resource === 'product') {
      if (action === 'deleted') {
        await deleteProductByExternalId(deps.db, scope, String(sourceId));
        return finish('processed');
      }
      const payload =
        event.payloadJson && typeof event.payloadJson === 'object'
          ? (event.payloadJson as Record<string, unknown>)
          : {};
      let productId = sourceId;
      if (payload.kind === 'variation') {
        const parentId = Number(payload.parentId);
        if (Number.isInteger(parentId) && parentId > 0) {
          productId = parentId;
        }
      }
      try {
        const rawProduct = await client.getProduct(productId);
        await upsertFetchedWooProduct(
          deps.db,
          scope,
          client as WooProductFetchClient,
          store.currency,
          rawProduct,
        );
      } catch (error) {
        if (error instanceof WooCommerceError && error.code === 'not_found') {
          await deleteProductByExternalId(deps.db, scope, String(productId));
        } else {
          throw error;
        }
      }
      return finish('processed');
    }

    if (resource === 'customer') {
      if (action === 'deleted') {
        await deleteCustomerByExternalId(deps.db, scope, String(sourceId));
        return finish('processed');
      }
      try {
        const rawCustomer = await client.getCustomer(sourceId);
        await upsertCustomer(
          deps.db,
          scope,
          mapWooCustomer(rawCustomer, store.currency),
        );
      } catch (error) {
        if (error instanceof WooCommerceError && error.code === 'not_found') {
          await deleteCustomerByExternalId(deps.db, scope, String(sourceId));
        } else {
          throw error;
        }
      }
      return finish('processed');
    }

    return finish('ignored', 'Unsupported WooCommerce webhook topic.');
  } catch (error) {
    const wooError =
      error instanceof WooCommerceError
        ? error
        : new WooCommerceError('unknown', 'Webhook processing failed.');
    const safeMessage = wooError.message.slice(0, 500);
    try {
      await finish('failed', safeMessage);
      safeEvent(deps, {
        event: 'webhook.failed',
        eventId: event.eventId,
        eventType: event.eventType,
        storeId,
        organizationId,
        errorCode: wooError.code,
      });
    } catch {
      // Preserve the original safe failure for BullMQ retries.
    }
    throw wooError;
  }
}
