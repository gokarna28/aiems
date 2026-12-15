import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AdminContext } from '@aiem/types';
import {
  adminMerchantListQuerySchema,
  reviewMerchantStatusSchema,
} from '@aiem/validation';
import {
  PlatformAdminGuard,
  RequireAdminPermission,
} from '../../common/admin.guard';
import {
  CurrentAdmin,
  parseWithZod,
  type AuthenticatedRequest,
} from '../../common/request.utils';
import { AdminMerchantsService } from './admin-merchants.service';

@Controller('api/v1/admin/merchants')
@UseGuards(PlatformAdminGuard)
export class AdminMerchantsController {
  constructor(private readonly merchants: AdminMerchantsService) {}

  @Get()
  @RequireAdminPermission('merchants:read')
  list(@Query() query: Record<string, string | undefined>) {
    const input = parseWithZod(adminMerchantListQuerySchema, query);
    return this.merchants.list(input);
  }

  @Get(':id')
  @RequireAdminPermission('merchants:read')
  get(@Param('id') id: string) {
    return this.merchants.get(id);
  }

  @Patch(':id/status')
  @RequireAdminPermission('merchants:manage')
  updateStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(reviewMerchantStatusSchema, body);
    return this.merchants.updateStatus({
      id,
      input,
      admin,
      ipAddress: req.ip,
    });
  }
}
