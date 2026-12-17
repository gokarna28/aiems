import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  agentConversations,
  agentMessages,
  agentToolRuns,
  and,
  desc,
  eq,
  lt,
  or,
  stores,
  type Database,
} from '@aiem/database';
import { sanitizeToolOutputValue } from '@aiem/ai-tools';
import type {
  AgentConversationStatus,
  AgentMessageRole,
  AiMessage,
  AiMessageContent,
  StoreStatus,
  TenantContext,
} from '@aiem/types';
import type {
  CreateAgentConversationInput,
  ListAgentConversationsQuery,
} from '@aiem/validation';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MESSAGE_ROLES: ReadonlySet<string> = new Set([
  'user',
  'model',
  'function',
  'system',
  'tool',
]);

export interface AgentConversationView {
  id: string;
  organizationId: string;
  storeId: string;
  createdByUserId: string | null;
  title: string | null;
  status: AgentConversationStatus;
  lastMessageAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ConversationRow {
  id: string;
  organizationId: string;
  storeId: string;
  createdByUserId: string | null;
  title: string | null;
  status: AgentConversationStatus;
  lastMessageAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface OwnedConversationRow extends ConversationRow {
  storeStatus: StoreStatus;
}

const conversationColumns = {
  id: agentConversations.id,
  organizationId: agentConversations.organizationId,
  storeId: agentConversations.storeId,
  createdByUserId: agentConversations.createdByUserId,
  title: agentConversations.title,
  status: agentConversations.status,
  lastMessageAt: agentConversations.lastMessageAt,
  createdAt: agentConversations.createdAt,
  updatedAt: agentConversations.updatedAt,
} as const;

function toView(row: ConversationRow): AgentConversationView {
  return {
    id: row.id,
    organizationId: row.organizationId,
    storeId: row.storeId,
    createdByUserId: row.createdByUserId,
    title: row.title,
    status: row.status,
    lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function boundedText(
  value: string | null | undefined,
  maxLength: number,
): string | null {
  if (value === null || value === undefined) return null;
  const clean = sanitizeToolOutputValue(value, {
    maxStringLength: maxLength,
    maxDepth: 1,
  });
  return typeof clean === 'string' ? clean : null;
}

function encodeCursor(row: {
  createdAt: Date;
  id: string;
}): string {
  return Buffer.from(
    JSON.stringify({ createdAt: row.createdAt.toISOString(), id: row.id }),
    'utf8',
  ).toString('base64url');
}

function decodeCursor(cursor: string): { createdAt: Date; id: string } {
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, 'base64url').toString('utf8'),
    ) as { createdAt?: unknown; id?: unknown };
    if (
      typeof parsed.createdAt !== 'string' ||
      typeof parsed.id !== 'string' ||
      !UUID_RE.test(parsed.id)
    ) {
      throw new Error('Invalid cursor shape');
    }
    const createdAt = new Date(parsed.createdAt);
    if (Number.isNaN(createdAt.getTime())) {
      throw new Error('Invalid cursor date');
    }
    return { createdAt, id: parsed.id };
  } catch {
    throw new BadRequestException({
      code: 'invalid_cursor',
      message: 'Invalid pagination cursor.',
    });
  }
}

@Injectable()
export class ConversationsService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  private async findOwnedWithStore(
    ctx: TenantContext,
    conversationId: string,
  ): Promise<OwnedConversationRow | null> {
    if (!UUID_RE.test(conversationId)) return null;
    const rows = await this.db
      .select({ ...conversationColumns, storeStatus: stores.status })
      .from(agentConversations)
      .innerJoin(
        stores,
        and(
          eq(stores.id, agentConversations.storeId),
          eq(stores.organizationId, agentConversations.organizationId),
        ),
      )
      .where(
        and(
          eq(agentConversations.id, conversationId),
          eq(agentConversations.organizationId, ctx.organizationId),
        ),
      )
      .limit(1);
    return rows[0] ?? null;
  }

  private async requireOwned(
    ctx: TenantContext,
    conversationId: string,
  ): Promise<OwnedConversationRow> {
    const row = await this.findOwnedWithStore(ctx, conversationId);
    if (!row) {
      throw new NotFoundException({
        code: 'conversation_not_found',
        message: 'Conversation not found.',
      });
    }
    return row;
  }

  async createConversation(
    ctx: TenantContext,
    input: CreateAgentConversationInput,
  ): Promise<AgentConversationView> {
    const storeRows = await this.db
      .select({ id: stores.id, status: stores.status })
      .from(stores)
      .where(
        and(
          eq(stores.id, input.storeId),
          eq(stores.organizationId, ctx.organizationId),
        ),
      )
      .limit(1);
    const store = storeRows[0];
    if (!store) {
      throw new NotFoundException({
        code: 'store_not_found',
        message: 'Store not found.',
      });
    }
    if (store.status !== 'connected' && store.status !== 'syncing') {
      throw new ConflictException({
        code: 'store_not_connected',
        message: 'Store is not connected.',
      });
    }

    const inserted = await this.db
      .insert(agentConversations)
      .values({
        organizationId: ctx.organizationId,
        storeId: store.id,
        createdByUserId: ctx.userId,
        title: input.title ?? null,
        status: 'active',
      })
      .returning();
    return toView(inserted[0]!);
  }

  async listConversations(
    ctx: TenantContext,
    query: ListAgentConversationsQuery,
  ): Promise<{ items: AgentConversationView[]; nextCursor: string | null }> {
    const conditions = [
      eq(agentConversations.organizationId, ctx.organizationId),
      eq(stores.organizationId, ctx.organizationId),
    ];
    if (query.storeId) {
      conditions.push(eq(agentConversations.storeId, query.storeId));
    }
    if (query.cursor) {
      const cursor = decodeCursor(query.cursor);
      conditions.push(
        or(
          lt(agentConversations.createdAt, cursor.createdAt),
          and(
            eq(agentConversations.createdAt, cursor.createdAt),
            lt(agentConversations.id, cursor.id),
          ),
        )!,
      );
    }

    const limit = Math.max(1, Math.min(query.limit ?? 20, 50));
    const rows = await this.db
      .select(conversationColumns)
      .from(agentConversations)
      .innerJoin(
        stores,
        and(
          eq(stores.id, agentConversations.storeId),
          eq(stores.organizationId, agentConversations.organizationId),
        ),
      )
      .where(and(...conditions))
      .orderBy(desc(agentConversations.createdAt), desc(agentConversations.id))
      .limit(limit + 1);

    const hasMore = rows.length > limit;
    const page = rows.slice(0, limit);
    return {
      items: page.map(toView),
      nextCursor:
        hasMore && page.length > 0
          ? encodeCursor(page[page.length - 1]!)
          : null,
    };
  }

  async getConversation(
    ctx: TenantContext,
    conversationId: string,
  ): Promise<AgentConversationView> {
    const row = await this.requireOwned(ctx, conversationId);
    return toView(row);
  }

  async archiveConversation(
    ctx: TenantContext,
    conversationId: string,
  ): Promise<AgentConversationView> {
    const existing = await this.requireOwned(ctx, conversationId);
    if (existing.status === 'archived') {
      return toView(existing);
    }
    const updated = await this.db
      .update(agentConversations)
      .set({ status: 'archived', updatedAt: new Date() })
      .where(
        and(
          eq(agentConversations.id, existing.id),
          eq(agentConversations.organizationId, ctx.organizationId),
        ),
      )
      .returning();
    return toView(updated[0]!);
  }

  async getConversationForTurn(
    ctx: TenantContext,
    conversationId: string,
  ): Promise<AgentConversationView> {
    const row = await this.requireOwned(ctx, conversationId);
    if (row.status === 'archived') {
      throw new ConflictException({
        code: 'conversation_archived',
        message: 'Conversation is archived.',
      });
    }
    if (row.storeStatus !== 'connected' && row.storeStatus !== 'syncing') {
      throw new ConflictException({
        code: 'store_not_connected',
        message: 'Store is not connected.',
      });
    }
    return toView(row);
  }

  async addMessage(
    ctx: TenantContext,
    input: {
      conversationId: string;
      role: AgentMessageRole;
      text?: string | null;
      contentJson?: unknown;
      tokenUsageJson?: unknown;
      model?: string | null;
    },
  ): Promise<{ id: string; createdAt: Date }> {
    if (!MESSAGE_ROLES.has(input.role)) {
      throw new BadRequestException({
        code: 'invalid_message_role',
        message: 'Message role is invalid.',
      });
    }
    const conversation = await this.requireOwned(ctx, input.conversationId);
    const now = new Date();
    const inserted = await this.db
      .insert(agentMessages)
      .values({
        conversationId: conversation.id,
        organizationId: conversation.organizationId,
        storeId: conversation.storeId,
        role: input.role,
        text: boundedText(input.text, 8_000),
        contentJson:
          input.contentJson === undefined
            ? null
            : sanitizeToolOutputValue(input.contentJson),
        tokenUsageJson:
          input.tokenUsageJson === undefined
            ? null
            : sanitizeToolOutputValue(input.tokenUsageJson),
        model: boundedText(input.model, 128),
      })
      .returning({ id: agentMessages.id, createdAt: agentMessages.createdAt });

    await this.db
      .update(agentConversations)
      .set({ lastMessageAt: now, updatedAt: now })
      .where(
        and(
          eq(agentConversations.id, conversation.id),
          eq(agentConversations.organizationId, ctx.organizationId),
        ),
      );
    return inserted[0]!;
  }

  async recordToolRun(
    ctx: TenantContext,
    input: {
      conversationId: string;
      messageId?: string | null;
      toolName: string;
      argumentsJson?: unknown;
      resultJson?: unknown;
      ok: boolean;
      errorCode?: string | null;
      durationMs?: number | null;
    },
  ): Promise<{ id: string }> {
    const conversation = await this.requireOwned(ctx, input.conversationId);
    if (input.messageId) {
      if (!UUID_RE.test(input.messageId)) {
        throw new BadRequestException({
          code: 'message_not_found',
          message: 'Message not found.',
        });
      }
      const messageRows = await this.db
        .select({ id: agentMessages.id })
        .from(agentMessages)
        .where(
          and(
            eq(agentMessages.id, input.messageId),
            eq(agentMessages.conversationId, conversation.id),
            eq(agentMessages.organizationId, conversation.organizationId),
            eq(agentMessages.storeId, conversation.storeId),
          ),
        )
        .limit(1);
      if (!messageRows[0]) {
        throw new BadRequestException({
          code: 'message_not_found',
          message: 'Message not found.',
        });
      }
    }

    const toolName = boundedText(input.toolName, 120) ?? 'unknown';
    const errorCode = boundedText(input.errorCode, 80);
    const durationMs =
      typeof input.durationMs === 'number' && Number.isFinite(input.durationMs)
        ? Math.max(0, Math.min(600_000, Math.round(input.durationMs)))
        : null;

    const inserted = await this.db
      .insert(agentToolRuns)
      .values({
        conversationId: conversation.id,
        messageId: input.messageId ?? null,
        organizationId: conversation.organizationId,
        storeId: conversation.storeId,
        toolName,
        argumentsJson: sanitizeToolOutputValue(input.argumentsJson ?? {}),
        resultJson: sanitizeToolOutputValue(input.resultJson ?? null),
        ok: input.ok,
        errorCode,
        durationMs,
      })
      .returning({ id: agentToolRuns.id });
    return inserted[0]!;
  }

  async loadHistory(
    ctx: TenantContext,
    conversationId: string,
    options: { limit?: number } = {},
  ): Promise<AiMessage[]> {
    const conversation = await this.requireOwned(ctx, conversationId);
    const limit = Math.max(1, Math.min(options.limit ?? 20, 50));
    const rows = await this.db
      .select({
        role: agentMessages.role,
        text: agentMessages.text,
        contentJson: agentMessages.contentJson,
        createdAt: agentMessages.createdAt,
      })
      .from(agentMessages)
      .where(
        and(
          eq(agentMessages.conversationId, conversation.id),
          eq(agentMessages.organizationId, conversation.organizationId),
          eq(agentMessages.storeId, conversation.storeId),
        ),
      )
      .orderBy(desc(agentMessages.createdAt), desc(agentMessages.id))
      .limit(limit);

    const ordered = [...rows].reverse();
    const messages: AiMessage[] = [];
    for (const row of ordered) {
      let content: AiMessageContent[] = [];
      if (Array.isArray(row.contentJson)) {
        content = row.contentJson.filter(
          (item): item is AiMessageContent =>
            Boolean(
              item &&
                typeof item === 'object' &&
                typeof (item as { kind?: unknown }).kind === 'string',
            ),
        );
      }
      if (content.length === 0 && row.text) {
        content = [{ kind: 'text', text: row.text }];
      }
      if (content.length === 0) continue;
      messages.push({ role: row.role, content });
    }
    return messages;
  }
}
