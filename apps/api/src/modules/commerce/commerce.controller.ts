import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import type { TenantContext } from '@aiem/types';
import { CurrentTenant } from '../../common/request.utils';
import { TenantOrgGuard } from '../../common/tenant.guard';
import { CommerceService } from './commerce.service';

const PAGE_SIZE = 20;

function pageNumber(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '1', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

@Controller('api/v1/commerce')
@UseGuards(TenantOrgGuard)
export class CommerceController {
  constructor(private readonly commerceService: CommerceService) {}

  @Get('overview')
  overview(@CurrentTenant() ctx: TenantContext) {
    return this.commerceService.overview(ctx);
  }

  @Get('products')
  products(
    @CurrentTenant() ctx: TenantContext,
    @Query() query: Record<string, string | undefined>,
  ) {
    return this.commerceService.listProducts(ctx, {
      search: query.search?.trim() || undefined,
      storeId: query.storeId || undefined,
      page: pageNumber(query.page),
      pageSize: PAGE_SIZE,
    });
  }

  @Get('orders')
  orders(
    @CurrentTenant() ctx: TenantContext,
    @Query() query: Record<string, string | undefined>,
  ) {
    return this.commerceService.listOrders(ctx, {
      search: query.search?.trim() || undefined,
      status: query.status || undefined,
      storeId: query.storeId || undefined,
      page: pageNumber(query.page),
      pageSize: PAGE_SIZE,
    });
  }

  @Get('alerts')
  alerts(@CurrentTenant() ctx: TenantContext) {
    return this.commerceService.listAlerts(ctx);
  }

  @Get('approvals')
  approvals(@CurrentTenant() ctx: TenantContext) {
    return this.commerceService.listApprovals(ctx);
  }
}
