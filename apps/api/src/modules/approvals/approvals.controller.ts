import { Controller, Get, UseGuards } from '@nestjs/common';
import type { TenantContext } from '@aiem/types';
import { CurrentTenant } from '../../common/request.utils';
import { TenantOrgGuard } from '../../common/tenant.guard';
import { CommerceService } from '../commerce/commerce.service';

@Controller('api/v1/approvals')
@UseGuards(TenantOrgGuard)
export class ApprovalsController {
  constructor(private readonly commerceService: CommerceService) {}

  @Get()
  list(@CurrentTenant() ctx: TenantContext) {
    return this.commerceService.listApprovals(ctx);
  }
}
