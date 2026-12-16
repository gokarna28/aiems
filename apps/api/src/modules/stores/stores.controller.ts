import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common';
import type { TenantContext } from '@aiem/types';
import { createStoreSchema } from '@aiem/validation';
import { CurrentTenant, parseWithZod } from '../../common/request.utils';
import { TenantOrgGuard } from '../../common/tenant.guard';
import { StoresService } from './stores.service';

@Controller('api/v1/stores')
@UseGuards(TenantOrgGuard)
export class StoresController {
  constructor(private readonly storesService: StoresService) {}

  @Get()
  list(@CurrentTenant() ctx: TenantContext) {
    return this.storesService.listStores(ctx);
  }

  @Post()
  register(@CurrentTenant() ctx: TenantContext, @Body() body: unknown) {
    const input = parseWithZod(createStoreSchema, body);
    return this.storesService.registerStore(ctx, input);
  }

  @Post(':storeId/pairing-code')
  generatePairingCode(
    @CurrentTenant() ctx: TenantContext,
    @Param('storeId') storeId: string,
  ) {
    return this.storesService.generatePairingCode(ctx, storeId);
  }

  @Get(':storeId/audit-logs')
  auditLogs(
    @CurrentTenant() ctx: TenantContext,
    @Param('storeId') storeId: string,
  ) {
    return this.storesService.getStoreAuditLogs(ctx, storeId);
  }

  @Get(':storeId')
  detail(@CurrentTenant() ctx: TenantContext, @Param('storeId') storeId: string) {
    return this.storesService.getStore(ctx, storeId);
  }
}
