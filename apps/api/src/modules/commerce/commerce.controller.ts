import { Body, Controller, Get, Param, Post, Query, UseGuards } from '@nestjs/common';
import type { TenantContext } from '@aiem/types';
import { triggerSyncSchema, woocommerceConnectSchema } from '@aiem/validation';
import { CurrentTenant, parseWithZod } from '../../common/request.utils';
import { TenantOrgGuard } from '../../common/tenant.guard';
import { CommerceService } from './commerce.service';
import { WooCommerceService } from './woocommerce.service';
import { MetricsService } from './metrics.service';

const PAGE_SIZE = 20;

function pageNumber(value: string | undefined): number {
  const parsed = Number.parseInt(value ?? '1', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

@Controller('api/v1/commerce')
@UseGuards(TenantOrgGuard)
export class CommerceController {
  constructor(
    private readonly commerceService: CommerceService,
    private readonly woocommerceService: WooCommerceService,
    private readonly metricsService: MetricsService,
  ) {}

  @Get('overview')
  overview(@CurrentTenant() ctx: TenantContext) {
    return this.commerceService.overview(ctx);
  }

  @Get('metrics')
  async metrics(@CurrentTenant() ctx: TenantContext) {
    return this.metricsService.overview(ctx);
  }

  @Get('products')
  products(@CurrentTenant() ctx: TenantContext, @Query() query: Record<string, string | undefined>) {
    return this.commerceService.listProducts(ctx, {
      search: query.search?.trim() || undefined,
      storeId: query.storeId || undefined,
      page: pageNumber(query.page),
      pageSize: PAGE_SIZE,
    });
  }

  @Get('orders')
  orders(@CurrentTenant() ctx: TenantContext, @Query() query: Record<string, string | undefined>) {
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

  @Post('stores/:storeId/woocommerce/connect')
  connectWooCommerce(@CurrentTenant() ctx: TenantContext, @Param('storeId') storeId: string, @Body() body: unknown) {
    const input = parseWithZod(woocommerceConnectSchema, body);
    return this.woocommerceService.connectStore(ctx, storeId, input);
  }

  @Post('stores/:storeId/sync')
  triggerSync(@CurrentTenant() ctx: TenantContext, @Param('storeId') storeId: string, @Body() body: unknown) {
    const input = parseWithZod(triggerSyncSchema, body ?? {});
    return this.woocommerceService.triggerSync(ctx, storeId, input);
  }

  @Get('stores/:storeId/sync-status')
  syncStatus(@CurrentTenant() ctx: TenantContext, @Param('storeId') storeId: string) {
    return this.woocommerceService.getSyncStatus(ctx, storeId);
  }
}