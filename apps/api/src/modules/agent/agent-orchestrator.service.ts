import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { ControlledToolRegistry, sanitizeToolOutputValue, type AgentToolContext } from '@aiem/ai-tools';
import type {
  AiGenerationResult,
  AiToolDeclaration,
  TenantContext,
} from '@aiem/types';
import {
  AiService,
  extractZodJsonSchema,
} from '../ai/ai.service';
import { ConversationsService } from './conversations.service';
import { buildAgentSystemInstruction } from './agent-system-prompt';

export interface AgentTurnParams {
  context: TenantContext;
  conversationId: string;
  userMessage: string;
  requestId?: string;
  signal?: AbortSignal;
  maxRounds?: number;
}

/**
 * Owns the internal agent turn flow: trusted context binding, system
 * instruction, bounded history, filtered tool declarations, and persistence.
 * No HTTP controller exposes this path in Phase 1.
 */
@Injectable()
export class AgentOrchestratorService {
  constructor(
    @Inject(AiService) private readonly ai: AiService,
    @Inject(ControlledToolRegistry)
    private readonly registry: ControlledToolRegistry,
    @Inject(ConversationsService)
    private readonly conversations: ConversationsService,
  ) {}

  async runTurn(params: AgentTurnParams): Promise<AiGenerationResult> {
    const { context } = params;
    const conversation = await this.conversations.getConversationForTurn(
      context,
      params.conversationId,
    );
    const requestId = params.requestId ?? randomUUID();
    const history = await this.conversations.loadHistory(
      context,
      conversation.id,
      { limit: 20 },
    );

    const toolContext: AgentToolContext = {
      organizationId: context.organizationId,
      storeId: conversation.storeId,
      userId: context.userId,
      role: context.role,
      conversationId: conversation.id,
      requestId,
      signal: params.signal,
    };

    const allowed = this.registry.listMetadata({
      mode: 'read',
      context: toolContext,
    });
    const tools: AiToolDeclaration[] = allowed.map((metadata) => {
      const definition = this.registry.get(metadata.name);
      const schema = definition
        ? extractZodJsonSchema(definition.inputSchema)
        : undefined;
      return {
        name: metadata.name,
        description: metadata.description,
        ...(schema ? { parametersJsonSchema: schema } : {}),
      };
    });

    const boundedPromptValue = sanitizeToolOutputValue(params.userMessage, {
      maxStringLength: 8_000,
      maxDepth: 1,
    });
    const prompt =
      typeof boundedPromptValue === 'string' ? boundedPromptValue : '';

    await this.conversations.addMessage(context, {
      conversationId: conversation.id,
      role: 'user',
      text: prompt,
    });

    const result = await this.ai.runTurn(
      {
        prompt,
        systemInstruction: buildAgentSystemInstruction(),
        tools,
      },
      {
        history,
        toolContext,
        registry: this.registry,
        maxRounds: params.maxRounds,
        onToolResult: async (event) => {
          await this.conversations.recordToolRun(context, {
            conversationId: conversation.id,
            messageId: null,
            toolName: event.toolName,
            argumentsJson: event.arguments,
            resultJson: event.result,
            ok: event.ok,
            errorCode: event.errorCode ?? null,
            durationMs: event.durationMs,
          });
        },
      },
    );

    await this.conversations.addMessage(context, {
      conversationId: conversation.id,
      role: 'model',
      text: result.text,
      tokenUsageJson: result.usage,
      model: result.model,
    });

    return result;
  }
}
