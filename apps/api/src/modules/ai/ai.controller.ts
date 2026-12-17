import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { ControlledToolRegistry } from '@aiem/ai-tools';
import { AgentOrganizationGuard } from '../../common/agent-organization.guard';

@Controller('api/v1/ai')
@UseGuards(AgentOrganizationGuard)
export class AiController {
  constructor(
    @Inject(ControlledToolRegistry)
    private readonly registry: ControlledToolRegistry,
  ) {}

  @Get('tools')
  listTools() {
    return { tools: this.registry.listMetadata({ mode: 'read' }) };
  }
}
