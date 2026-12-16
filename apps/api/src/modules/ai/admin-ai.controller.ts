import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { AdminContext } from '@aiem/types';
import {
  setAiApiKeySchema,
  updateAiConfigSchema,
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
import { AiService } from './ai.service';

@Controller('api/v1/admin/ai')
@UseGuards(PlatformAdminGuard)
export class AdminAiController {
  constructor(private readonly ai: AiService) {}

  @Get('config')
  @RequireAdminPermission('settings:read')
  getConfig() {
    return this.ai.getConfig();
  }

  @Patch('config')
  @RequireAdminPermission('settings:manage')
  updateConfig(
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(updateAiConfigSchema, body);
    return this.ai.updateConfig({ input, admin, ipAddress: req.ip });
  }

  @Post('test-connection')
  @HttpCode(HttpStatus.OK)
  @RequireAdminPermission('settings:manage')
  testConnection(
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.ai.testConnection({ admin, ipAddress: req.ip });
  }

  @Put('api-key')
  @RequireAdminPermission('settings:manage')
  setApiKey(
    @Body() body: unknown,
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    const input = parseWithZod(setAiApiKeySchema, body);
    return this.ai.setApiKey({ input, admin, ipAddress: req.ip });
  }

  @Delete('api-key')
  @RequireAdminPermission('settings:manage')
  removeApiKey(
    @CurrentAdmin() admin: AdminContext,
    @Req() req: AuthenticatedRequest,
  ) {
    return this.ai.removeApiKey({ admin, ipAddress: req.ip });
  }

  @Get('models')
  @RequireAdminPermission('settings:read')
  listModels() {
    return this.ai.listModels();
  }
}
