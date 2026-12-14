import { Controller, Get, UseGuards } from '@nestjs/common';
import { ControlledToolRegistry } from '@aiem/ai-tools';
import { z } from 'zod';
import { TenantOrgGuard } from '../../common/tenant.guard';

@Controller('api/v1/ai')
@UseGuards(TenantOrgGuard)
export class AiController {
  private readonly registry: ControlledToolRegistry;

  constructor() {
    this.registry = new ControlledToolRegistry();
    this.registry.register({
      name: 'store.overview.read',
      description: 'Read normalized KPI overview for an authorized store',
      mode: 'read',
      requiresApproval: false,
      inputSchema: z.object({ storeId: z.string().uuid() }),
      execute: async (ctx, input) => ({
        organizationId: ctx.organizationId,
        storeId: input.storeId,
        status: 'phase1_placeholder',
      }),
    });
  }

  @Get('tools')
  listTools() {
    return { tools: this.registry.listMetadata() };
  }
}
