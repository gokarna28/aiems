import { Inject, Injectable } from '@nestjs/common';
import {
  and,
  auditLogs,
  desc,
  eq,
  ilike,
  or,
  organization,
  sql,
  user as userTable,
  type Database,
} from '@aiem/database';
import type { AuditActorType } from '@aiem/types';
import type { AdminAuditLogListQuery } from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

const ACTOR_TYPES: AuditActorType[] = ['user', 'admin', 'system', 'ai', 'api_key'];
const COUNT = sql<number>`count(*)::int`;

export interface AuditLogListItem {
  id: string;
  createdAt: string;
  actorType: string;
  actorRole: string | null;
  actorUserId: string | null;
  actorName: string | null;
  actorEmail: string | null;
  action: string;
  resourceType: string;
  resourceId: string;
  organizationId: string | null;
  organizationName: string | null;
  storeId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown> | null;
}

export interface AuditLogListResult {
  items: AuditLogListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    actorTypes: string[];
    categories: string[];
  };
}

@Injectable()
export class AdminAuditLogsService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async list(query: AdminAuditLogListQuery): Promise<AuditLogListResult> {
    const conditions = [];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        or(
          ilike(auditLogs.action, term),
          ilike(auditLogs.resourceType, term),
          ilike(auditLogs.resourceId, term),
          ilike(auditLogs.ipAddress, term),
          ilike(userTable.email, term),
          ilike(userTable.name, term),
          ilike(organization.name, term),
        ),
      );
    }
    if (query.actorType) {
      conditions.push(eq(auditLogs.actorType, query.actorType));
    }
    if (query.category) {
      conditions.push(
        sql`split_part(${auditLogs.action}, '.', 1) = ${query.category}`,
      );
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [totalRows, categoryRows, rows] = await Promise.all([
      this.db
        .select({ value: COUNT })
        .from(auditLogs)
        .leftJoin(userTable, eq(auditLogs.actorUserId, userTable.id))
        .leftJoin(organization, eq(auditLogs.organizationId, organization.id))
        .where(where)
        .then((result) => result[0]?.value ?? 0),
      this.db
        .select({
          value: sql<string>`distinct split_part(${auditLogs.action}, '.', 1)`,
        })
        .from(auditLogs)
        .orderBy(sql`split_part(${auditLogs.action}, '.', 1)`),
      this.db
        .select({
          id: auditLogs.id,
          createdAt: auditLogs.createdAt,
          actorType: auditLogs.actorType,
          actorRole: auditLogs.actorRole,
          actorUserId: auditLogs.actorUserId,
          actorName: userTable.name,
          actorEmail: userTable.email,
          action: auditLogs.action,
          resourceType: auditLogs.resourceType,
          resourceId: auditLogs.resourceId,
          organizationId: auditLogs.organizationId,
          organizationName: organization.name,
          storeId: auditLogs.storeId,
          ipAddress: auditLogs.ipAddress,
          metadataJson: auditLogs.metadataJson,
        })
        .from(auditLogs)
        .leftJoin(userTable, eq(auditLogs.actorUserId, userTable.id))
        .leftJoin(organization, eq(auditLogs.organizationId, organization.id))
        .where(where)
        .orderBy(desc(auditLogs.createdAt))
        .limit(query.pageSize)
        .offset(offset),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        createdAt: row.createdAt.toISOString(),
        actorType: row.actorType,
        actorRole: row.actorRole,
        actorUserId: row.actorUserId,
        actorName: row.actorName,
        actorEmail: row.actorEmail,
        action: row.action,
        resourceType: row.resourceType,
        resourceId: row.resourceId,
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        storeId: row.storeId,
        ipAddress: row.ipAddress,
        metadata: row.metadataJson ?? null,
      })),
      total: totalRows,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(Math.ceil(totalRows / query.pageSize), 1),
      filters: {
        actorTypes: ACTOR_TYPES,
        categories: categoryRows
          .map((row) => row.value)
          .filter((value): value is string => Boolean(value)),
      },
    };
  }
}
