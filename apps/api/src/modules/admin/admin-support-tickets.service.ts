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
  or,
  organization,
  sql,
  stores,
  supportTicketNotes,
  supportTickets,
  user as userTable,
  type Database,
} from '@aiem/database';
import type {
  AdminContext,
  StorePlatform,
  TicketPriority,
  TicketStatus,
} from '@aiem/types';
import type {
  AdminSupportTicketListQuery,
  CreateInternalNoteInput,
  UpdateSupportTicketInput,
} from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { AdminAuditService } from './admin-audit.service';

const COUNT = sql<number>`count(*)::int`;

const TICKET_STATUSES: TicketStatus[] = [
  'open',
  'in_progress',
  'waiting_for_response',
  'resolved',
  'closed',
];

const TICKET_PRIORITIES: TicketPriority[] = [
  'low',
  'normal',
  'high',
  'urgent',
];

export interface AdminOption {
  id: string;
  name: string;
  email: string;
  platformRole: string;
}

export interface SupportTicketListItem {
  id: string;
  subject: string;
  priority: TicketPriority;
  status: TicketStatus;
  organizationId: string;
  organizationName: string;
  organizationSlug: string | null;
  storeId: string | null;
  storeName: string | null;
  storeDomain: string | null;
  submittedByEmail: string | null;
  assignedAdminId: string | null;
  assignedAdminName: string | null;
  assignedAdminEmail: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SupportTicketListResult {
  items: SupportTicketListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    statuses: TicketStatus[];
    priorities: TicketPriority[];
    admins: AdminOption[];
  };
}

export interface SupportTicketDetail {
  ticket: {
    id: string;
    subject: string;
    description: string;
    priority: TicketPriority;
    status: TicketStatus;
    organizationId: string;
    storeId: string | null;
    submittedByUserId: string | null;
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
  submittedBy: {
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
export class AdminSupportTicketsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AdminAuditService,
  ) {}

  async list(
    query: AdminSupportTicketListQuery,
  ): Promise<SupportTicketListResult> {
    const conditions = [];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        or(
          ilike(supportTickets.subject, term),
          ilike(organization.name, term),
          ilike(stores.name, term),
          ilike(stores.domain, term),
        ),
      );
    }
    if (query.status) {
      conditions.push(eq(supportTickets.status, query.status));
    }
    if (query.priority) {
      conditions.push(eq(supportTickets.priority, query.priority));
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [totalRows, ticketRows, admins] = await Promise.all([
      this.db
        .select({ value: COUNT })
        .from(supportTickets)
        .innerJoin(
          organization,
          eq(supportTickets.organizationId, organization.id),
        )
        .leftJoin(stores, eq(supportTickets.storeId, stores.id))
        .where(where)
        .then((rows) => rows[0]?.value ?? 0),
      this.db
        .select({
          id: supportTickets.id,
          subject: supportTickets.subject,
          priority: supportTickets.priority,
          status: supportTickets.status,
          organizationId: supportTickets.organizationId,
          organizationName: organization.name,
          organizationSlug: organization.slug,
          storeId: supportTickets.storeId,
          storeName: stores.name,
          storeDomain: stores.domain,
          submittedByUserId: supportTickets.submittedByUserId,
          assignedAdminId: supportTickets.assignedAdminId,
          createdAt: supportTickets.createdAt,
          updatedAt: supportTickets.updatedAt,
        })
        .from(supportTickets)
        .innerJoin(
          organization,
          eq(supportTickets.organizationId, organization.id),
        )
        .leftJoin(stores, eq(supportTickets.storeId, stores.id))
        .where(where)
        .orderBy(desc(supportTickets.createdAt))
        .limit(query.pageSize)
        .offset(offset),
      this.assignableAdmins(),
    ]);

    const userIds = new Set<string>();
    for (const row of ticketRows) {
      if (row.submittedByUserId) userIds.add(row.submittedByUserId);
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

    const items: SupportTicketListItem[] = ticketRows.map((row) => {
      const submittedBy = row.submittedByUserId
        ? userById.get(row.submittedByUserId)
        : null;
      const assigned = row.assignedAdminId
        ? userById.get(row.assignedAdminId)
        : null;
      return {
        id: row.id,
        subject: row.subject,
        priority: row.priority,
        status: row.status,
        organizationId: row.organizationId,
        organizationName: row.organizationName,
        organizationSlug: row.organizationSlug,
        storeId: row.storeId,
        storeName: row.storeName,
        storeDomain: row.storeDomain,
        submittedByEmail: submittedBy?.email ?? null,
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
        statuses: TICKET_STATUSES,
        priorities: TICKET_PRIORITIES,
        admins,
      },
    };
  }

  async get(id: string): Promise<SupportTicketDetail> {
    const rows = await this.db
      .select({
        id: supportTickets.id,
        subject: supportTickets.subject,
        description: supportTickets.description,
        priority: supportTickets.priority,
        status: supportTickets.status,
        organizationId: supportTickets.organizationId,
        storeId: supportTickets.storeId,
        submittedByUserId: supportTickets.submittedByUserId,
        assignedAdminId: supportTickets.assignedAdminId,
        createdAt: supportTickets.createdAt,
        updatedAt: supportTickets.updatedAt,
        organizationName: organization.name,
        organizationSlug: organization.slug,
        organizationStatus: organization.registrationStatus,
        storeName: stores.name,
        storeDomain: stores.domain,
        storePlatform: stores.platform,
        storeStatus: stores.status,
      })
      .from(supportTickets)
      .innerJoin(organization, eq(supportTickets.organizationId, organization.id))
      .leftJoin(stores, eq(supportTickets.storeId, stores.id))
      .where(eq(supportTickets.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new NotFoundException('Support ticket not found');
    }

    const [noteRows, auditRows, admins] = await Promise.all([
      this.db
        .select({
          id: supportTicketNotes.id,
          note: supportTicketNotes.note,
          isInternal: supportTicketNotes.isInternal,
          authorUserId: supportTicketNotes.authorUserId,
          authorName: userTable.name,
          authorEmail: userTable.email,
          createdAt: supportTicketNotes.createdAt,
        })
        .from(supportTicketNotes)
        .leftJoin(userTable, eq(supportTicketNotes.authorUserId, userTable.id))
        .where(eq(supportTicketNotes.ticketId, id))
        .orderBy(desc(supportTicketNotes.createdAt)),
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
            eq(auditLogs.resourceType, 'support_ticket'),
            eq(auditLogs.resourceId, id),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
      this.assignableAdmins(),
    ]);

    const relatedUserIds = [row.submittedByUserId, row.assignedAdminId].filter(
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

    const submittedByRow = row.submittedByUserId
      ? userById.get(row.submittedByUserId)
      : null;
    const assignedRow = row.assignedAdminId
      ? userById.get(row.assignedAdminId)
      : null;

    return {
      ticket: {
        id: row.id,
        subject: row.subject,
        description: row.description,
        priority: row.priority,
        status: row.status,
        organizationId: row.organizationId,
        storeId: row.storeId,
        submittedByUserId: row.submittedByUserId,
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
            platform: row.storePlatform ?? 'other',
            status: row.storeStatus ?? 'pending',
          }
        : null,
      submittedBy: submittedByRow
        ? {
            id: submittedByRow.id,
            name: submittedByRow.name,
            email: submittedByRow.email,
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
    input: UpdateSupportTicketInput;
    admin: AdminContext;
    ipAddress?: string;
  }) {
    const { id, input, admin, ipAddress } = params;
    if (
      input.status === undefined &&
      input.priority === undefined &&
      input.assignedAdminId === undefined
    ) {
      throw new BadRequestException('No changes supplied');
    }

    const existingRows = await this.db
      .select({
        id: supportTickets.id,
        organizationId: supportTickets.organizationId,
        storeId: supportTickets.storeId,
        status: supportTickets.status,
        priority: supportTickets.priority,
        assignedAdminId: supportTickets.assignedAdminId,
      })
      .from(supportTickets)
      .where(eq(supportTickets.id, id))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundException('Support ticket not found');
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
    const nextPriority = input.priority ?? existing.priority;
    const nextAssignedAdminId =
      input.assignedAdminId !== undefined
        ? input.assignedAdminId
        : existing.assignedAdminId;
    const now = new Date();

    const updated = await this.db
      .update(supportTickets)
      .set({
        status: nextStatus,
        priority: nextPriority,
        assignedAdminId: nextAssignedAdminId,
        updatedAt: now,
      })
      .where(eq(supportTickets.id, id))
      .returning({
        id: supportTickets.id,
        status: supportTickets.status,
        priority: supportTickets.priority,
        assignedAdminId: supportTickets.assignedAdminId,
        updatedAt: supportTickets.updatedAt,
      });

    await this.audit.record({
      actor: admin,
      action: 'support_ticket.updated',
      resourceType: 'support_ticket',
      resourceId: id,
      organizationId: existing.organizationId,
      storeId: existing.storeId,
      ipAddress,
      metadata: {
        previous: {
          status: existing.status,
          priority: existing.priority,
          assignedAdminId: existing.assignedAdminId,
        },
        next: {
          status: nextStatus,
          priority: nextPriority,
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
        id: supportTickets.id,
        organizationId: supportTickets.organizationId,
        storeId: supportTickets.storeId,
      })
      .from(supportTickets)
      .where(eq(supportTickets.id, id))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundException('Support ticket not found');
    }

    const inserted = await this.db
      .insert(supportTicketNotes)
      .values({
        ticketId: id,
        authorUserId: admin.userId,
        note: input.note,
        isInternal: input.isInternal,
      })
      .returning({
        id: supportTicketNotes.id,
        note: supportTicketNotes.note,
        isInternal: supportTicketNotes.isInternal,
        authorUserId: supportTicketNotes.authorUserId,
        createdAt: supportTicketNotes.createdAt,
      });

    await this.db
      .update(supportTickets)
      .set({ updatedAt: new Date() })
      .where(eq(supportTickets.id, id));

    await this.audit.record({
      actor: admin,
      action: 'support_ticket.note_added',
      resourceType: 'support_ticket',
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
