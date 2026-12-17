import { Inject, Injectable } from '@nestjs/common';
import { and, eq, stores, type Database } from '@aiem/database';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

export interface AuthorizedStoreMetadata {
  name: string;
  platform: string;
  status: string;
  currency: string;
  timezone: string;
  lastSyncedAt: string | null;
}

/**
 * Controlled store metadata service. Tool definitions receive this service
 * instead of a raw database client.
 */
@Injectable()
export class StoreMetadataService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async verifyStoreAccess(
    organizationId: string,
    storeId: string,
  ): Promise<boolean> {
    const rows = await this.db
      .select({ id: stores.id, status: stores.status })
      .from(stores)
      .where(
        and(
          eq(stores.id, storeId),
          eq(stores.organizationId, organizationId),
        ),
      )
      .limit(1);
    const store = rows[0];
    return Boolean(store && store.status !== 'disconnected');
  }

  async getStoreMetadata(
    organizationId: string,
    storeId: string,
  ): Promise<AuthorizedStoreMetadata | null> {
    const rows = await this.db
      .select({
        name: stores.name,
        platform: stores.platform,
        status: stores.status,
        currency: stores.currency,
        timezone: stores.timezone,
        lastSyncedAt: stores.lastSyncedAt,
      })
      .from(stores)
      .where(
        and(
          eq(stores.id, storeId),
          eq(stores.organizationId, organizationId),
        ),
      )
      .limit(1);
    const store = rows[0];
    if (!store) return null;
    return {
      name: store.name,
      platform: store.platform,
      status: store.status,
      currency: store.currency,
      timezone: store.timezone,
      lastSyncedAt: store.lastSyncedAt?.toISOString() ?? null,
    };
  }
}
