import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AdminContext } from '@aiem/types';
import {
  adminSubscriptionListQuerySchema,
  assignSubscriptionSchema,
  updateAdminSubscriptionSchema,
  updateSubscriptionPlanSchema,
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
import { AdminSubscriptionsService } from './admin-subscriptions.service';

@Controller('api/v1/admin/subscriptions')
@UseGuards(PlatformAdminGuard)
export class AdminSubscriptionsController {
  constructor(private readonly subscriptions: AdminSubscriptionsService) {}

  @Get()
  @RequireAdminPermission('subscriptions:read')
  list(@Query() query: Record<string, string | undefined>) {
    const input = parseWithZod(adminSubscriptionListQuerySchema, query);
    return this.subscriptions.list(input);
  }

  @Get('plans')
  @RequireAdminPermission('subscriptions:read')
  plans() {
    return this.subscriptions.listPlans();
  }

  @Post()
  @RequireAdminPermission('subscriptions:manage')
  assign(
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(assignSubscriptionSchema, body);
    return this.subscriptions.assign(input, admin, req.ip);
  }

  @Patch('plans/:code')
  @RequireAdminPermission('subscriptions:manage')
  updatePlan(
    @Param('code') code: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(updateSubscriptionPlanSchema, body);
    return this.subscriptions.updatePlan(code, input, admin, req.ip);
  }

  @Patch(':id')
  @RequireAdminPermission('subscriptions:manage')
  update(
    @Param('id') id: string,
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(updateAdminSubscriptionSchema, body);
    return this.subscriptions.update(id, input, admin, req.ip);
  }
}
