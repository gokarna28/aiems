import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';
import type { TenantContext } from '@aiem/types';
import { CurrentTenant } from '../../common/request.utils';
import { TenantOrgGuard } from '../../common/tenant.guard';
import { BillingService } from './billing.service';

@Controller('api/v1/billing')
@UseGuards(TenantOrgGuard)
export class BillingController {
  constructor(private readonly billing: BillingService) {}

  @Get('subscription')
  subscription(@CurrentTenant() ctx: TenantContext) {
    return this.billing.getSubscription(ctx);
  }

  @Post('subscription/change')
  changePlan(@CurrentTenant() ctx: TenantContext, @Body() body: unknown) {
    const planCode =
      body && typeof body === 'object'
        ? (body as { planCode?: unknown }).planCode
        : undefined;
    return this.billing.changePlan(ctx, planCode);
  }

  @Post('subscription/cancel')
  cancel(@CurrentTenant() ctx: TenantContext) {
    return this.billing.cancelSubscription(ctx);
  }

  @Get('usage')
  usage(@CurrentTenant() ctx: TenantContext) {
    return this.billing.getUsage(ctx);
  }

  @Get('invoices')
  invoices(@CurrentTenant() ctx: TenantContext) {
    return this.billing.getInvoices(ctx);
  }
}
