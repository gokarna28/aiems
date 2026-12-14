import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import {
  actionProposals,
  desc,
  eq,
  type Database,
} from '@aiem/database';
import type { TenantContext } from '@aiem/types';
import { DRIZZLE_DB } from '../../common/infrastructure.module';
import { CurrentTenant } from '../../common/request.utils';
import { TenantOrgGuard } from '../../common/tenant.guard';

@Controller('api/v1/approvals')
@UseGuards(TenantOrgGuard)
export class ApprovalsController {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  @Get()
  async list(@CurrentTenant() ctx: TenantContext): Promise<unknown[]> {
    return this.db
      .select()
      .from(actionProposals)
      .where(eq(actionProposals.organizationId, ctx.organizationId))
      .orderBy(desc(actionProposals.createdAt))
      .limit(50);
  }
}
