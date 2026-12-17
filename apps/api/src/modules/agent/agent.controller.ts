import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import type { TenantContext } from '@aiem/types';
import {
  createAgentConversationSchema,
  listAgentConversationsQuerySchema,
  updateAgentConversationSchema,
} from '@aiem/validation';
import { AgentOrganizationGuard } from '../../common/agent-organization.guard';
import { CurrentTenant, parseWithZod } from '../../common/request.utils';
import { ConversationsService } from './conversations.service';

@Controller('api/v1/agent')
@UseGuards(AgentOrganizationGuard)
export class AgentController {
  constructor(private readonly conversations: ConversationsService) {}

  @Post('conversations')
  create(@CurrentTenant() ctx: TenantContext, @Body() body: unknown) {
    const input = parseWithZod(createAgentConversationSchema, body);
    return this.conversations.createConversation(ctx, input);
  }

  @Get('conversations')
  list(
    @CurrentTenant() ctx: TenantContext,
    @Query() query: Record<string, string | undefined>,
  ) {
    const input = parseWithZod(listAgentConversationsQuerySchema, query);
    return this.conversations.listConversations(ctx, input);
  }

  @Get('conversations/:id')
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.conversations.getConversation(ctx, id);
  }

  @Patch('conversations/:id')
  archive(
    @CurrentTenant() ctx: TenantContext,
    @Param('id') id: string,
    @Body() body: unknown,
  ) {
    parseWithZod(updateAgentConversationSchema, body);
    return this.conversations.archiveConversation(ctx, id);
  }
}
