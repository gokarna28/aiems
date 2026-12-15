import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  auditLogs,
  desc,
  eq,
  ilike,
  inArray,
  integrationRequestNotes,
  integrationRequests,
  or,
  organization,
  sql,
  stores,
  user as userTable,
  type Database,
} from '@aiem/database';
import type {
  AdminContext,
  IntegrationRequestStatus,
  StorePlatform,
} from '@aiem/types';
import type {
  AdminIntegrationRequestListQuery,
  CreateInternalNoteInput,
  UpdateIntegrationRequestInput,
} from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { AdminAuditService } from './admin-audit.service';

const COUNT = sql<number>`count(*)::int`;

const REQUEST_STATUSES: IntegrationRequestStatus[] = [
  'new',
  'under_review',
  'in_progress',
  'waiting_for_merchant',
  'completed',
  'rejected',
];

const PLATFORMS: StorePlatform[] = [
  'woocommerce',
  'shopify',
  'laravel',
  'nextjs',
  'custom',
  'other',
  'sandbox',
];

export interface AdminOption {
  id: string;
  name: string;
  email: string;
  platformRole: string;
}

export interface IntegrationRequestListItem {
  id: string;
  title: string;
  platform: StorePlatform;
  status: IntegrationRequestStatus;
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  storeId: string | null;
  storeName: string | null;
  storeDomain: string | null;
  requestedByEmail: string | null;
  assignedAdminId: string | null;
  assignedAdminName: string | null;
  assignedAdminEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface IntegrationRequestListResult {
  items: IntegrationRequestListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    statuses: IntegrationRequestStatus[];
    platforms: StorePlatform[];
    admins: AdminOption[];
  };
}

export interface IntegrationRequestDetail {
  request: {
    id: string;
    title: string;
    description: string;
    platform: StorePlatform;
    status: IntegrationRequestStatus;
    organizationId: string;
    storeId: string | null;
    requestedByUserId: string | null;
    assignedAdminId: string | null;
    createdAt: string;
    updatedAt: string;
  };
  organization: {
    id: string;
    name: string;
    slug: string | null;
    registrationStatus: string;
  };
  store: {
    id: string;
    name: string;
    domain: string;
    platform: StorePlatform;
    status: string;
  } | null;
  requestedBy: {
    id: string;
    name: string;
    email: string;
  } | null;
  assignedAdmin: {
    id: string;
    name: string;
    email: string;
  } | null;
  notes: Array<{
    id: string;
    note: string;
    isInternal: boolean;
    authorUserId: string | null;
    authorName: string | null;
    authorEmail: string | null;
    createdAt: string;
  }>;
  auditLogs: Array<{
    id: string;
    action: string;
    actorRole: string | null;
    actorEmail: string | null;
    ipAddress: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
  admins: AdminOption[];
}

@Injectable()
export class AdminIntegrationRequestsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AdminAuditService,
  ) {}

  async list(
    query: AdminIntegrationRequestListQuery,
  ): Promise<IntegrationRequestListResult> {
    const conditions = [];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        or(
          ilike(integrationRequests.title, term),
          ilike(organization.name, term),
          ilike(stores.name, term),
          ilike(stores.domain, term),
        ),
      );
    }
    if (query.status) {
      conditions.push(eq(integrationRequests.status, query.status));
    }
    if (query.platform) {
      conditions.push(eq(integrationRequests.platform, query.platform));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [totalRows, requestRows, admins] = await Promise.all([
      this.db
        .select({ value: COUNT })
        .from(integrationRequests)
        .innerJoin(
          organization,
          eq(integrationRequests.organizationId, organization.id),
        )
        .leftJoin(stores, eq(integrationRequests.storeId, stores.id))
        .where(where)
        .then((rows) => rows[0]?.value ?? 0),
      this.db
        .select({
          id: integrationRequests.id,
          title: integrationRequests.title,
          platform: integrationRequests.platform,
          status: integrationRequests.status,
          organizationId: integrationRequests.organizationId,
          organizationName: organization.name,
          organizationSlug: organization.slug,
          storeId: integrationRequests.storeId,
          storeName: stores.name,
          storeDomain: stores.domain,
          requestedByUserId: integrationRequests.requestedByUserId,
          assignedAdminId: integrationRequests.assignedAdminId,
          createdAt: integrationRequests.createdAt,
          updatedAt: integrationRequests.updatedAt,
        })
        .from(integrationRequests)
        .innerJoin(
          organization,
          eq(integrationRequests.organizationId, organization.id),
        )
        .leftJoin(stores, eq(integrationRequests.storeId, stores.id))
        .where(where)
        .orderBy(desc(integrationRequests.createdAt))
        .limit(query.pageSize)
        .offset(offset),
      this.assignableAdmins(),
    ]);

    const userIds = new Set<string>();
    for (const row of requestRows) {
      if (row.requestedByUserId) userIds.add(row.requestedByUserId);
      if (row.assignedAdminId) userIds.add(row.assignedAdminId);
    }
    const userRows =
      userIds.size === 0
        ? []
        : await this.db
            .select({
              id: userTable.id,
              name: userTable.name,
              email: userTable.email,
            })
            .from(userTable)
            .where(inArray(userTable.id, [...userIds]));
    const userById = new Map(userRows.map((row) => [row.id, row]));

    const items: IntegrationRequestListItem[] = requestRows.map((row) => {
      const requestedBy = row.requestedByUserId
        ? userById.get(row.requestedByUserId)
        : null;
      const assigned = row.assignedAdminId
        ? userById.get(row.assignedAdminId)
        : null;
      return {
        id: row.id,
        title: row.title,
        platform: row.platform,
        status: row.status,
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        organizationSlug: row.organizationSlug,
        storeId: row.storeId,
        storeName: row.storeName,
        storeDomain: row.storeDomain,
        requestedByEmail: requestedBy?.email ?? null,
        assignedAdminId: row.assignedAdminId,
        assignedAdminName: assigned?.name ?? null,
        assignedAdminEmail: assigned?.email ?? null,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });

    return {
      items,
      total: totalRows,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(Math.ceil(totalRows / query.pageSize), 1),
      filters: {
        statuses: REQUEST_STATUSES,
        platforms: PLATFORMS,
        admins,
      },
    };
  }

  async get(id: string): Promise<IntegrationRequestDetail> {
    const rows = await this.db
      .select({
        id: integrationRequests.id,
        title: integrationRequests.title,
        description: integrationRequests.description,
        platform: integrationRequests.platform,
        status: integrationRequests.status,
        organizationId: integrationRequests.organizationId,
        storeId: integrationRequests.storeId,
        requestedByUserId: integrationRequests.requestedByUserId,
        assignedAdminId: integrationRequests.assignedAdminId,
        createdAt: integrationRequests.createdAt,
        updatedAt: integrationRequests.updatedAt,
        organizationName: organization.name,
        organizationSlug: organization.slug,
        organizationStatus: organization.registrationStatus,
        storeName: stores.name,
        storeDomain: stores.domain,
        storePlatform: stores.platform,
        storeStatus: stores.status,
      })
      .from(integrationRequests)
      .innerJoin(
        organization,
        eq(integrationRequests.organizationId, organization.id),
      )
      .leftJoin(stores, eq(integrationRequests.storeId, stores.id))
      .where(eq(integrationRequests.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new NotFoundException('Integration request not found');
    }

    const [noteRows, auditRows, admins] = await Promise.all([
      this.db
        .select({
          id: integrationRequestNotes.id,
          note: integrationRequestNotes.note,
          isInternal: integrationRequestNotes.isInternal,
          authorUserId: integrationRequestNotes.authorUserId,
          authorName: userTable.name,
          authorEmail: userTable.email,
          createdAt: integrationRequestNotes.createdAt,
        })
        .from(integrationRequestNotes)
        .leftJoin(
          userTable,
          eq(integrationRequestNotes.authorUserId, userTable.id),
        )
        .where(eq(integrationRequestNotes.requestId, id))
        .orderBy(desc(integrationRequestNotes.createdAt)),
      this.db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          actorRole: auditLogs.actorRole,
          actorEmail: userTable.email,
          ipAddress: auditLogs.ipAddress,
          metadata: auditLogs.metadataJson,
          createdAt: auditLogs.createdAt,
        })
        .from(auditLogs)
        .leftJoin(userTable, eq(auditLogs.actorUserId, userTable.id))
        .where(
          and(
            eq(auditLogs.resourceType, 'integration_request'),
            eq(auditLogs.resourceId, id),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
      this.assignableAdmins(),
    ]);

    const relatedUserIds = [row.requestedByUserId, row.assignedAdminId].filter(
      (value): value is string => Boolean(value),
    );
    const relatedUsers =
      relatedUserIds.length === 0
        ? []
        : await this.db
            .select({
              id: userTable.id,
              name: userTable.name,
              email: userTable.email,
            })
            .from(userTable)
            .where(inArray(userTable.id, relatedUserIds));
    const userById = new Map(relatedUsers.map((user) => [user.id, user]));

    const requestedByRow = row.requestedByUserId
      ? userById.get(row.requestedByUserId)
      : null;
    const assignedRow = row.assignedAdminId
      ? userById.get(row.assignedAdminId)
      : null;

    return {
      request: {
        id: row.id,
        title: row.title,
        description: row.description,
        platform: row.platform,
        status: row.status,
        organizationId: row.organizationId,
        storeId: row.storeId,
        requestedByUserId: row.requestedByUserId,
        assignedAdminId: row.assignedAdminId,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      },
      organization: {
        id: row.organizationId,
        name: row.organizationName,
        slug: row.organizationSlug,
        registrationStatus: row.organizationStatus,
      },
      store: row.storeId
        ? {
            id: row.storeId,
            name: row.storeName ?? '',
            domain: row.storeDomain ?? '',
            platform: row.storePlatform ?? row.platform,
            status: row.storeStatus ?? 'pending',
          }
        : null,
      requestedBy: requestedByRow
        ? {
            id: requestedByRow.id,
            name: requestedByRow.name,
            email: requestedByRow.email,
          }
        : null,
      assignedAdmin: assignedRow
        ? {
            id: assignedRow.id,
            name: assignedRow.name,
            email: assignedRow.email,
          }
        : null,
      notes: noteRows.map((note) => ({
        ...note,
        createdAt: note.createdAt.toISOString(),
      })),
      auditLogs: auditRows.map((entry) => ({
        ...entry,
        createdAt: entry.createdAt.toISOString(),
      })),
      admins,
    };
  }

  async update(params: {
    id: string;
    input: UpdateIntegrationRequestInput;
    admin: AdminContext;
    ipAddress?: string;
  }) {
    const { id, input, admin, ipAddress } = params;
    if (input.status === undefined && input.assignedAdminId === undefined) {
      throw new BadRequestException('No changes supplied');
    }

    const existingRows = await this.db
      .select({
        id: integrationRequests.id,
        organizationId: integrationRequests.organizationId,
        storeId: integrationRequests.storeId,
        status: integrationRequests.status,
        assignedAdminId: integrationRequests.assignedAdminId,
      })
      .from(integrationRequests)
      .where(eq(integrationRequests.id, id))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundException('Integration request not found');
    }

    if (
      input.assignedAdminId !== undefined &&
      input.assignedAdminId !== null
    ) {
      const assigneeRows = await this.db
        .select({
          id: userTable.id,
          platformRole: userTable.platformRole,
          adminStatus: userTable.adminStatus,
        })
        .from(userTable)
        .where(eq(userTable.id, input.assignedAdminId))
        .limit(1);
      const assignee = assigneeRows[0];
      if (
        !assignee ||
        assignee.platformRole === 'none' ||
        assignee.adminStatus !== 'active'
      ) {
        throw new BadRequestException(
          'Assignee must be an active platform admin',
        );
      }
    }

    const nextStatus = input.status ?? existing.status;
    const nextAssignedAdminId =
      input.assignedAdminId !== undefined
        ? input.assignedAdminId
        : existing.assignedAdminId;
    const now = new Date();

    const updated = await this.db
      .update(integrationRequests)
      .set({
        status: nextStatus,
        assignedAdminId: nextAssignedAdminId,
        updatedAt: now,
      })
      .where(eq(integrationRequests.id, id))
      .returning({
        id: integrationRequests.id,
        status: integrationRequests.status,
        assignedAdminId: integrationRequests.assignedAdminId,
        updatedAt: integrationRequests.updatedAt,
      });

    await this.audit.record({
      actor: admin,
      action: 'integration_request.updated',
      resourceType: 'integration_request',
      resourceId: id,
      organizationId: existing.organizationId,
      storeId: existing.storeId,
      ipAddress,
      metadata: {
        previous: {
          status: existing.status,
          assignedAdminId: existing.assignedAdminId,
        },
        next: {
          status: nextStatus,
          assignedAdminId: nextAssignedAdminId,
        },
      },
    });

    const row = updated[0]!;
    return {
      ...row,
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async addNote(params: {
    id: string;
    input: CreateInternalNoteInput;
    admin: AdminContext;
    ipAddress?: string;
  }) {
    const { id, input, admin, ipAddress } = params;
    const existingRows = await this.db
      .select({
        id: integrationRequests.id,
        organizationId: integrationRequests.organizationId,
        storeId: integrationRequests.storeId,
      })
      .from(integrationRequests)
      .where(eq(integrationRequests.id, id))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundException('Integration request not found');
    }

    const inserted = await this.db
      .insert(integrationRequestNotes)
      .values({
        requestId: id,
        authorUserId: admin.userId,
        note: input.note,
        isInternal: input.isInternal,
      })
      .returning({
        id: integrationRequestNotes.id,
        note: integrationRequestNotes.note,
        isInternal: integrationRequestNotes.isInternal,
        authorUserId: integrationRequestNotes.authorUserId,
        createdAt: integrationRequestNotes.createdAt,
      });

    await this.db
      .update(integrationRequests)
      .set({ updatedAt: new Date() })
      .where(eq(integrationRequests.id, id));

    await this.audit.record({
      actor: admin,
      action: 'integration_request.note_added',
      resourceType: 'integration_request',
      resourceId: id,
      organizationId: existing.organizationId,
      storeId: existing.storeId,
      ipAddress,
      metadata: {
        noteId: inserted[0]!.id,
        isInternal: input.isInternal,
      },
    });

    const note = inserted[0]!;
    return {
      ...note,
      authorName: admin.name,
      authorEmail: admin.email,
      createdAt: note.createdAt.toISOString(),
    };
  }

  private async assignableAdmins(): Promise<AdminOption[]> {
    const rows = await this.db
      .select({
        id: userTable.id,
        name: userTable.name,
        email: userTable.email,
        platformRole: userTable.platformRole,
      })
      .from(userTable)
      .where(
        and(
          sql`${userTable.platformRole} <> 'none'`,
          eq(userTable.adminStatus, 'active'),
        ),
      )
      .orderBy(userTable.name);

    return rows.map((row) => ({
      id: row.id,
      name: row.name || row.email,
      email: row.email,
      platformRole: row.platformRole,
    }));
  }
}
