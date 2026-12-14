import { z } from 'zod';
import type { TenantContext } from '@aiem/types';

export type ToolAccessMode = 'read' | 'propose_write';

export interface ControlledToolDefinition<
  TInput extends z.ZodTypeAny = z.ZodTypeAny,
  TOutput = unknown,
> {
  name: string;
  description: string;
  mode: ToolAccessMode;
  requiresApproval: boolean;
  inputSchema: TInput;
  execute: (
    ctx: TenantContext,
    input: z.infer<TInput>,
  ) => Promise<TOutput>;
}

/**
 * Registry for schema-validated, tenant-scoped backend AI tools.
 * Intentionally decoupled from voice transports and raw database clients.
 */
export class ControlledToolRegistry {
  private readonly tools = new Map<string, ControlledToolDefinition>();

  register<TInput extends z.ZodTypeAny, TOutput>(
    tool: ControlledToolDefinition<TInput, TOutput>,
  ): void {
    if (this.tools.has(tool.name)) {
      throw new Error(`Duplicate AI tool registered: ${tool.name}`);
    }
    this.tools.set(tool.name, tool as unknown as ControlledToolDefinition);
  }

  get(name: string): ControlledToolDefinition | undefined {
    return this.tools.get(name);
  }

  listMetadata(): Array<{
    name: string;
    description: string;
    mode: ToolAccessMode;
    requiresApproval: boolean;
  }> {
    return Array.from(this.tools.values()).map((t) => ({
      name: t.name,
      description: t.description,
      mode: t.mode,
      requiresApproval: t.requiresApproval,
    }));
  }

  async run(
    name: string,
    ctx: TenantContext,
    rawInput: unknown,
  ): Promise<unknown> {
    const tool = this.tools.get(name);
    if (!tool) {
      throw new Error(`Unknown AI tool: ${name}`);
    }
    if (!ctx.organizationId) {
      throw new Error('TenantContext organizationId is required');
    }
    const parsed = tool.inputSchema.parse(rawInput);
    return tool.execute(ctx, parsed);
  }
}
