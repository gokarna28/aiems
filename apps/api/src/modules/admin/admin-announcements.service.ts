import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  announcements,
  auditLogs,
  desc,
  eq,
  ilike,
  inArray,
  or,
  organization,
  sql,
  user as userTable,
  type Database,
} from '@aiem/database';
import type {
  AdminContext,
  AnnouncementCategory,
  AnnouncementTargetScope,
} from '@aiem/types';
import type {
  AdminAnnouncementListQuery,
  CreateAnnouncementInput,
} from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { AdminAuditService } from './admin-audit.service';

const COUNT = sql<number>`count(*)::int`;

const CATEGORIES: AnnouncementCategory[] = [
  'maintenance',
  'feature',
  'general',
];

const STATUSES = ['published', 'draft'] as const;

export interface AnnouncementTargetOrg {
  id: string;
  name: string;
  slug: string | null;
}

export interface AnnouncementListItem {
  id: string;
  title: string;
  body: string;
  category: AnnouncementCategory;
  targetScope: AnnouncementTargetScope;
  targetOrganizationIds: string[];
  targetOrganizations: AnnouncementTargetOrg[];
  publishedAt: string | null;
  createdByUserId: string | null;
  createdByName: string | null;
  createdByEmail: string | null;
  createdAt: string;
}

export interface AnnouncementListResult {
  items: AnnouncementListItem[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  filters: {
    categories: AnnouncementCategory[];
    statuses: readonly string[];
    merchants: Array<{ id: string; name: string }>;
  };
}

export interface AnnouncementDetail {
  announcement: {
    id: string;
    title: string;
    body: string;
    category: AnnouncementCategory;
    targetScope: AnnouncementTargetScope;
    targetOrganizationIds: string[];
    publishedAt: string | null;
    createdByUserId: string | null;
    createdAt: string;
  };
  createdBy: {
    id: string;
    name: string;
    email: string;
  } | null;
  targetOrganizations: AnnouncementTargetOrg[];
  auditLogs: Array<{
    id: string;
    action: string;
    actorRole: string | null;
    actorEmail: string | null;
    ipAddress: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
  }>;
}

@Injectable()
export class AdminAnnouncementsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AdminAuditService,
  ) {}

  async list(query: AdminAnnouncementListQuery): Promise<AnnouncementListResult> {
    const conditions = [];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        or(ilike(announcements.title, term), ilike(announcements.body, term)),
      );
    }
    if (query.category) {
      conditions.push(eq(announcements.category, query.category));
    }
    if (query.status === 'published') {
      conditions.push(sql`${announcements.publishedAt} is not null`);
    } else if (query.status === 'draft') {
      conditions.push(sql`${announcements.publishedAt} is null`);
    }
    const where = conditions.length > 0 ? and(...conditions) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [totalRows, rows, merchantOptions] = await Promise.all([
      this.db
        .select({ value: COUNT })
        .from(announcements)
        .where(where)
        .then((result) => result[0]?.value ?? 0),
      this.db
        .select({
          id: announcements.id,
          title: announcements.title,
          body: announcements.body,
          category: announcements.category,
          targetScope: announcements.targetScope,
          targetOrganizationIds: announcements.targetOrganizationIds,
          publishedAt: announcements.publishedAt,
          createdByUserId: announcements.createdByUserId,
          createdByName: userTable.name,
          createdByEmail: userTable.email,
          createdAt: announcements.createdAt,
        })
        .from(announcements)
        .leftJoin(userTable, eq(announcements.createdByUserId, userTable.id))
        .where(where)
        .orderBy(desc(announcements.createdAt))
        .limit(query.pageSize)
        .offset(offset),
      this.db
        .select({ id: organization.id, name: organization.name })
        .from(organization)
        .orderBy(organization.name),
    ]);

    const targetIds = [
      ...new Set(
        rows
          .filter((row) => row.targetScope === 'selected')
          .flatMap((row) => row.targetOrganizationIds ?? []),
      ),
    ];
    const targetOrgRows =
      targetIds.length === 0
        ? []
        : await this.db
            .select({
              id: organization.id,
              name: organization.name,
              slug: organization.slug,
            })
            .from(organization)
            .where(inArray(organization.id, targetIds));
    const targetOrgById = new Map(targetOrgRows.map((row) => [row.id, row]));

    const items: AnnouncementListItem[] = rows.map((row) => ({
      id: row.id,
      title: row.title,
      body: row.body,
      category: row.category,
      targetScope: row.targetScope,
      targetOrganizationIds: row.targetOrganizationIds ?? [],
      targetOrganizations:
        row.targetScope === 'selected'
          ? (row.targetOrganizationIds ?? [])
              .map((id) => targetOrgById.get(id))
              .filter((org): org is AnnouncementTargetOrg => Boolean(org))
          : [],
      publishedAt: row.publishedAt?.toISOString() ?? null,
      createdByUserId: row.createdByUserId,
      createdByName: row.createdByName,
      createdByEmail: row.createdByEmail,
      createdAt: row.createdAt.toISOString(),
    }));

    return {
      items,
      total: totalRows,
      page: query.page,
      pageSize: query.pageSize,
      totalPages: Math.max(Math.ceil(totalRows / query.pageSize), 1),
      filters: {
        categories: CATEGORIES,
        statuses: STATUSES,
        merchants: merchantOptions,
      },
    };
  }

  async get(id: string): Promise<AnnouncementDetail> {
    const rows = await this.db
      .select({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        category: announcements.category,
        targetScope: announcements.targetScope,
        targetOrganizationIds: announcements.targetOrganizationIds,
        publishedAt: announcements.publishedAt,
        createdByUserId: announcements.createdByUserId,
        createdAt: announcements.createdAt,
        createdByName: userTable.name,
        createdByEmail: userTable.email,
      })
      .from(announcements)
      .leftJoin(userTable, eq(announcements.createdByUserId, userTable.id))
      .where(eq(announcements.id, id))
      .limit(1);

    const row = rows[0];
    if (!row) {
      throw new NotFoundException('Announcement not found');
    }

    const targetIds =
      row.targetScope === 'selected' ? row.targetOrganizationIds ?? [] : [];

    const [targetOrganizations, auditRows] = await Promise.all([
      targetIds.length === 0
        ? Promise.resolve([] as AnnouncementTargetOrg[])
        : this.db
            .select({
              id: organization.id,
              name: organization.name,
              slug: organization.slug,
            })
            .from(organization)
            .where(inArray(organization.id, targetIds))
            .orderBy(organization.name),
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
            eq(auditLogs.resourceType, 'announcement'),
            eq(auditLogs.resourceId, id),
          ),
        )
        .orderBy(desc(auditLogs.createdAt))
        .limit(20),
    ]);

    return {
      announcement: {
        id: row.id,
        title: row.title,
        body: row.body,
        category: row.category,
        targetScope: row.targetScope,
        targetOrganizationIds: row.targetOrganizationIds ?? [],
        publishedAt: row.publishedAt?.toISOString() ?? null,
        createdByUserId: row.createdByUserId,
        createdAt: row.createdAt.toISOString(),
      },
      createdBy:
        row.createdByUserId && row.createdByEmail
          ? {
              id: row.createdByUserId,
              name: row.createdByName ?? row.createdByEmail,
              email: row.createdByEmail,
            }
          : null,
      targetOrganizations,
      auditLogs: auditRows.map((entry) => ({
        ...entry,
        createdAt: entry.createdAt.toISOString(),
      })),
    };
  }

  async create(
    input: CreateAnnouncementInput,
    admin: AdminContext,
    ipAddress?: string,
  ) {
    let targetOrganizationIds: string[] = [];
    if (input.targetScope === 'selected') {
      targetOrganizationIds = [...new Set(input.targetOrganizationIds)];
      if (targetOrganizationIds.length === 0) {
        throw new BadRequestException(
          'Select at least one merchant for a targeted announcement',
        );
      }
      const orgRows = await this.db
        .select({ id: organization.id })
        .from(organization)
        .where(inArray(organization.id, targetOrganizationIds));
      if (orgRows.length !== targetOrganizationIds.length) {
        throw new BadRequestException(
          'One or more selected merchants do not exist',
        );
      }
    }

    const now = new Date();
    const publishedAt = input.publishNow ? now : null;

    const inserted = await this.db
      .insert(announcements)
      .values({
        title: input.title,
        body: input.body,
        category: input.category,
        targetScope: input.targetScope,
        targetOrganizationIds,
        publishedAt,
        createdByUserId: admin.userId,
      })
      .returning({
        id: announcements.id,
        title: announcements.title,
        body: announcements.body,
        category: announcements.category,
        targetScope: announcements.targetScope,
        targetOrganizationIds: announcements.targetOrganizationIds,
        publishedAt: announcements.publishedAt,
        createdByUserId: announcements.createdByUserId,
        createdAt: announcements.createdAt,
      });

    const row = inserted[0]!;

    await this.audit.record({
      actor: admin,
      action: 'announcement.created',
      resourceType: 'announcement',
      resourceId: row.id,
      ipAddress,
      metadata: {
        title: input.title,
        category: input.category,
        targetScope: input.targetScope,
        targetOrganizationIds,
        published: input.publishNow,
        publishedAt: publishedAt?.toISOString() ?? null,
      },
    });

    return {
      ...row,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      createdAt: row.createdAt.toISOString(),
      createdBy: {
        id: admin.userId,
        name: admin.name,
        email: admin.email,
      },
    };
  }

  async setPublished(params: {
    id: string;
    published: boolean;
    admin: AdminContext;
    ipAddress?: string;
  }) {
    const { id, published, admin, ipAddress } = params;
    const existingRows = await this.db
      .select({
        id: announcements.id,
        title: announcements.title,
        publishedAt: announcements.publishedAt,
      })
      .from(announcements)
      .where(eq(announcements.id, id))
      .limit(1);

    const existing = existingRows[0];
    if (!existing) {
      throw new NotFoundException('Announcement not found');
    }
    if (published && existing.publishedAt) {
      throw new BadRequestException('Announcement is already published');
    }
    if (!published && !existing.publishedAt) {
      throw new BadRequestException('Announcement is already a draft');
    }

    const nextPublishedAt = published ? new Date() : null;
    const updated = await this.db
      .update(announcements)
      .set({ publishedAt: nextPublishedAt })
      .where(eq(announcements.id, id))
      .returning({
        id: announcements.id,
        publishedAt: announcements.publishedAt,
      });

    await this.audit.record({
      actor: admin,
      action: published
        ? 'announcement.published'
        : 'announcement.unpublished',
      resourceType: 'announcement',
      resourceId: id,
      ipAddress,
      metadata: {
        title: existing.title,
        previous: {
          publishedAt: existing.publishedAt?.toISOString() ?? null,
        },
        next: {
          publishedAt: nextPublishedAt?.toISOString() ?? null,
        },
      },
    });

    const row = updated[0]!;
    return {
      id: row.id,
      publishedAt: row.publishedAt?.toISOString() ?? null,
      published: Boolean(row.publishedAt),
    };
  }
}
