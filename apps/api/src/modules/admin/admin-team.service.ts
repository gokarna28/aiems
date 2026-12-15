import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  and,
  eq,
  sql,
  team,
  teamMembers,
  user,
  organization,
} from '@aiem/database';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { AdminAuditService } from './admin-audit.service';
import type { AdminContext } from '@aiem/types';
import type { Database } from '@aiem/database';

interface TeamRow {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  createdAt: Date;
  updatedAt: Date;
}

interface TeamActor {
  actor?: AdminContext;
  ipAddress?: string;
}

@Injectable()
export class AdminTeamService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly audit: AdminAuditService,
  ) {}

  private async record(
    ctx: TeamActor | undefined,
    action: string,
    resourceType: string,
    resourceId: string,
    organizationId: string,
    metadata?: Record<string, unknown>,
  ) {
    if (!ctx?.actor) return;
    await this.audit.record({
      actor: ctx.actor,
      action,
      resourceType,
      resourceId,
      organizationId,
      ipAddress: ctx.ipAddress,
      metadata,
    });
  }

  private async findTeamInOrg(
    teamId: string,
    organizationId: string,
  ): Promise<TeamRow> {
    const rows = await this.db
      .select({
        id: team.id,
        name: team.name,
        slug: team.slug,
        description: team.description,
        createdAt: team.createdAt,
        updatedAt: team.updatedAt,
      })
      .from(team)
      .where(and(eq(team.id, teamId), eq(team.organizationId, organizationId)))
      .limit(1);
    if (!rows[0]) {
      throw new NotFoundException('Team not found');
    }
    return rows[0];
  }

  async listTeams(query: {
    organizationId: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    const conditions = [eq(team.organizationId, query.organizationId)];
    if (query.search) {
      const term = `%${query.search}%`;
      conditions.push(
        sql`(${team.name} ilike ${term} or ${team.slug} ilike ${term})`,
      );
    }
    const where = and(...conditions);
    const pageSize = query.pageSize ?? 20;

    const totalRows =
      (
        await this.db
          .select({ value: sql<number>`count(*)::int` })
          .from(team)
          .where(where)
      )[0]?.value ?? 0;

    const rows = await this.db
      .select({
        id: team.id,
        name: team.name,
        slug: team.slug,
        description: team.description,
        memberCount: sql<number>`count(${teamMembers.userId})::int`,
      })
      .from(team)
      .leftJoin(teamMembers, eq(teamMembers.teamId, team.id))
      .where(where)
      .groupBy(team.id)
      .orderBy(team.createdAt)
      .limit(pageSize)
      .offset(((query.page ?? 1) - 1) * pageSize);

    return {
      items: rows.map((row) => ({
        id: row.id,
        name: row.name,
        slug: row.slug,
        description: row.description,
        memberCount: row.memberCount,
      })),
      total: totalRows,
      page: query.page ?? 1,
      pageSize,
      totalPages: Math.max(Math.ceil(totalRows / pageSize), 1),
    };
  }

  async getTeam(id: string, organizationId: string) {
    const teamRow = await this.findTeamInOrg(id, organizationId);
    const members = await this.db
      .select({
        id: teamMembers.id,
        userId: teamMembers.userId,
        userName: user.name,
        userEmail: user.email,
        role: teamMembers.role,
        invitedByUserId: teamMembers.invitedByUserId,
        createdAt: teamMembers.createdAt,
      })
      .from(teamMembers)
      .leftJoin(user, eq(teamMembers.userId, user.id))
      .where(eq(teamMembers.teamId, id))
      .orderBy(teamMembers.createdAt);

    return {
      ...teamRow,
      members: members.map((m) => ({
        userId: m.userId,
        name: m.userName,
        email: m.userEmail,
        role: m.role,
        invitedBy: m.invitedByUserId,
        joinedAt: m.createdAt?.toISOString() ?? null,
      })),
    };
  }

  async createTeam(
    params: {
      organizationId: string;
      name: string;
      slug: string;
      description?: string;
      adminUserId: string;
    },
    ctx?: TeamActor,
  ) {
    const org = await this.db
      .select({ id: organization.id })
      .from(organization)
      .where(eq(organization.id, params.organizationId))
      .limit(1);
    if (!org[0]) {
      throw new NotFoundException('Organization not found');
    }

    const slugTaken = await this.db
      .select({ id: team.id })
      .from(team)
      .where(
        and(
          eq(team.organizationId, params.organizationId),
          eq(team.slug, params.slug),
        ),
      )
      .limit(1);
    if (slugTaken.length > 0) {
      throw new BadRequestException(
        'Team slug already exists in this organization',
      );
    }

    const adminUser = await this.db
      .select({ id: user.id })
      .from(user)
      .where(eq(user.id, params.adminUserId))
      .limit(1);
    if (!adminUser[0]) {
      throw new NotFoundException('User not found');
    }

    const [created] = await this.db
      .insert(team)
      .values({
        name: params.name,
        slug: params.slug,
        organizationId: params.organizationId,
        description: params.description,
      })
      .returning();

    await this.db.insert(teamMembers).values({
      teamId: created.id,
      userId: params.adminUserId,
      role: 'admin',
    });

    await this.record(
      ctx,
      'team.created',
      'team',
      created.id,
      params.organizationId,
      { name: params.name, slug: params.slug },
    );

    return { id: created.id };
  }

  async updateTeam(
    params: {
      teamId: string;
      organizationId: string;
      name?: string;
      slug?: string;
      description?: string;
    },
    ctx?: TeamActor,
  ) {
    const existing = await this.findTeamInOrg(params.teamId, params.organizationId);

    if (params.slug && params.slug !== existing.slug) {
      const slugTaken = await this.db
        .select({ id: team.id })
        .from(team)
        .where(
          and(
            eq(team.organizationId, params.organizationId),
            eq(team.slug, params.slug),
          ),
        )
        .limit(1);
      if (slugTaken.length > 0) {
        throw new BadRequestException(
          'Team slug already exists in this organization',
        );
      }
    }

    const set: Record<string, unknown> = {};
    if (params.name !== undefined) set.name = params.name;
    if (params.slug !== undefined) set.slug = params.slug;
    if (params.description !== undefined) set.description = params.description;

    if (Object.keys(set).length > 0) {
      await this.db
        .update(team)
        .set({ ...set, updatedAt: new Date() })
        .where(eq(team.id, params.teamId));
    }

    await this.record(
      ctx,
      'team.updated',
      'team',
      params.teamId,
      params.organizationId,
      set,
    );
  }

  async deleteTeam(
    params: { teamId: string; organizationId: string },
    ctx?: TeamActor,
  ) {
    await this.findTeamInOrg(params.teamId, params.organizationId);

    await this.db
      .delete(teamMembers)
      .where(eq(teamMembers.teamId, params.teamId));
    await this.db.delete(team).where(eq(team.id, params.teamId));

    await this.record(
      ctx,
      'team.deleted',
      'team',
      params.teamId,
      params.organizationId,
    );
  }

  async listTeamMembers(params: {
    teamId: string;
    organizationId: string;
    search?: string;
    page?: number;
    pageSize?: number;
  }) {
    await this.findTeamInOrg(params.teamId, params.organizationId);

    const conditions = [eq(teamMembers.teamId, params.teamId)];
    if (params.search) {
      const term = `%${params.search}%`;
      conditions.push(
        sql`(${user.name} ilike ${term} or ${user.email} ilike ${term})`,
      );
    }
    const where = and(...conditions);
    const pageSize = params.pageSize ?? 20;

    const totalRows =
      (
        await this.db
          .select({ value: sql<number>`count(*)::int` })
          .from(teamMembers)
          .where(where)
      )[0]?.value ?? 0;

    const rows = await this.db
      .select({
        id: teamMembers.id,
        userId: teamMembers.userId,
        userName: user.name,
        userEmail: user.email,
        role: teamMembers.role,
        invitedByUserId: teamMembers.invitedByUserId,
        createdAt: teamMembers.createdAt,
      })
      .from(teamMembers)
      .leftJoin(user, eq(teamMembers.userId, user.id))
      .where(where)
      .orderBy(teamMembers.createdAt)
      .limit(pageSize)
      .offset(((params.page ?? 1) - 1) * pageSize);

    return {
      items: rows.map((row) => ({
        id: row.id,
        userId: row.userId,
        name: row.userName,
        email: row.userEmail,
        role: row.role,
        invitedBy: row.invitedByUserId,
        joinedAt: row.createdAt?.toISOString() ?? null,
      })),
      total: totalRows,
      page: params.page ?? 1,
      pageSize,
      totalPages: Math.max(Math.ceil(totalRows / pageSize), 1),
    };
  }

  async updateTeamMember(
    params: {
      teamId: string;
      organizationId: string;
      userId: string;
      role: string;
    },
    ctx?: TeamActor,
  ) {
    await this.findTeamInOrg(params.teamId, params.organizationId);

    const rows = await this.db
      .select({ id: teamMembers.id })
      .from(teamMembers)
      .where(
        and(
          eq(teamMembers.teamId, params.teamId),
          eq(teamMembers.userId, params.userId),
        ),
      )
      .limit(1);
    if (!rows[0]) {
      throw new NotFoundException('User is not a member of this team');
    }

    await this.db
      .update(teamMembers)
      .set({ role: params.role, updatedAt: new Date() })
      .where(eq(teamMembers.id, rows[0].id));

    await this.record(
      ctx,
      'team.member.role_updated',
      'team_member',
      rows[0].id,
      params.organizationId,
      { userId: params.userId, role: params.role },
    );
  }

  async removeTeamMember(
    params: {
      teamId: string;
      organizationId: string;
      userId: string;
    },
    ctx?: TeamActor,
  ) {
    await this.findTeamInOrg(params.teamId, params.organizationId);

    const rows = await this.db
      .select({ id: teamMembers.id, role: teamMembers.role })
      .from(teamMembers)
      .where(
        and(
          eq(teamMembers.teamId, params.teamId),
          eq(teamMembers.userId, params.userId),
        ),
      )
      .limit(1);
    if (!rows[0]) {
      throw new NotFoundException('User is not a member of this team');
    }

    if (rows[0].role === 'admin') {
      const adminCount = (
        await this.db
          .select({ value: sql<number>`count(*)::int` })
          .from(teamMembers)
          .where(
            and(
              eq(teamMembers.teamId, params.teamId),
              eq(teamMembers.role, 'admin'),
            ),
          )
      )[0]?.value ?? 0;
      if (adminCount <= 1) {
        throw new BadRequestException(
          'Cannot remove the last admin from a team',
        );
      }
    }

    await this.db
      .delete(teamMembers)
      .where(eq(teamMembers.id, rows[0].id));

    await this.record(
      ctx,
      'team.member.removed',
      'team_member',
      rows[0].id,
      params.organizationId,
      { userId: params.userId },
    );
  }
}
