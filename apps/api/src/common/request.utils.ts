import {
  BadRequestException,
  createParamDecorator,
  type ExecutionContext,
} from '@nestjs/common';
import type { ZodTypeAny } from 'zod';
import type { TenantContext } from '@aiem/types';

export interface AuthenticatedRequest {
  headers: Record<string, string | string[] | undefined>;
  userId?: string;
  tenantContext?: TenantContext;
  storeAuth?: {
    organizationId: string;
    storeId: string;
    scopes: string[];
  };
}

export const CurrentTenant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.tenantContext) {
      throw new Error('TenantContext missing on request');
    }
    return req.tenantContext;
  },
);

export const CurrentUserId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): string => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.userId) {
      throw new Error('userId missing on request');
    }
    return req.userId;
  },
);

export function parseWithZod<T extends ZodTypeAny>(
  schema: T,
  payload: unknown,
): ReturnType<T['parse']> {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new BadRequestException({
      message: 'Validation failed',
      issues: result.error.issues,
    });
  }
  return result.data;
}
