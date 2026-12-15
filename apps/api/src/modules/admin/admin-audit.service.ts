import { Inject, Injectable } from '@nestjs/common';
import { auditLogs, type Database } from '@aiem/database';
import type { AdminContext } from '@aiem/types';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

export interface AdminAuditEntry {
  actor: AdminContext;
  action: string;
  resourceType: string;
  resourceId: string;
  /** Set when the change belongs to one merchant, so it shows in that merchant's history. */
  organizationId?: string | null;
  /** Set when the change belongs to one store, so it shows in that store's history. */
  storeId?: string | null;
  ipAddress?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Append-only audit trail for platform admin actions.
 * Only inserts rows; there is no update or delete path.
 */
@Injectable()
export class AdminAuditService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async record(entry: AdminAuditEntry): Promise<void> {
    await this.db.insert(auditLogs).values({
      organizationId: entry.organizationId ?? null,
      storeId: entry.storeId ?? null,
      actorType: 'admin',
      actorRole: entry.actor.platformRole,
      actorUserId: entry.actor.userId,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId,
      ipAddress: entry.ipAddress ?? null,
      metadataJson: entry.metadata ?? {},
    });
  }
}
