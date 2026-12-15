import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AdminContext } from '@aiem/types';
import {
  adminStoreListQuerySchema,
  updateStoreStatusSchema,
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
import { AdminStoresService } from './admin-stores.service';

@Controller('api/v1/admin/stores')
@UseGuards(PlatformAdminGuard)
export class AdminStoresController {
  constructor(private readonly stores: AdminStoresService) {}

  @Get()
  @RequireAdminPermission('stores:read')
  list(@Query() query: Record<string, string | undefined>) {
    const input = parseWithZod(adminStoreListQuerySchema, query);
    return this.stores.list(input);
  }

  @Get(':id')
  @RequireAdminPermission('stores:read')
  get(@Param('id') id: string) {
    return this.stores.get(id);
  }

  @Patch(':id/status')
  @RequireAdminPermission('stores:manage')
  updateStatus(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(updateStoreStatusSchema, body);
    return this.stores.updateStatus({
      id,
      input,
      admin,
      ipAddress: req.ip,
    });
  }

  @Post(':id/credentials/rotate')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermission('stores:manage')
  rotateCredentials(
    @Param('id') id: string,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.stores.rotateCredentials({
      id,
      admin,
      ipAddress: req.ip,
    });
  }

  @Post(':id/credentials/revoke')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermission('stores:manage')
  revokeCredentials(
    @Param('id') id: string,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.stores.revokeCredentials({
      id,
      admin,
      ipAddress: req.ip,
    });
  }
}
