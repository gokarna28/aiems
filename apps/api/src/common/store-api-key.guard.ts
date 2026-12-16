import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hashApiKey } from '@aiem/auth/credentials';
import { and, eq, isNull, storeCredentials, type Database } from '@aiem/database';
import { DRIZZLE_DB } from './infrastructure.module';
import type { AuthenticatedRequest } from './request.utils';

export const STORE_SCOPES_KEY = 'aiem:store_scopes';

export const RequireStoreScopes = (
  ...scopes: string[]
): MethodDecorator & ClassDecorator => SetMetadata(STORE_SCOPES_KEY, scopes);

@Injectable()
export class StoreApiKeyGuard implements CanActivate {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: Database,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const authHeader = req.headers.authorization;
    const rawHeader = Array.isArray(authHeader) ? authHeader[0] : authHeader;

    if (!rawHeader || !rawHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Bearer store API key required');
    }

    const token = rawHeader.slice('Bearer '.length).trim();
    if (!token) {
      throw new UnauthorizedException('Empty store API key');
    }

    const keyHash = hashApiKey(token);
    const rows = await this.db
      .select()
      .from(storeCredentials)
      .where(
        and(
          eq(storeCredentials.keyHash, keyHash),
          isNull(storeCredentials.revokedAt),
        ),
      )
      .limit(1);

    const cred = rows[0];
    if (!cred) {
      throw new UnauthorizedException('Invalid or revoked store API key');
    }

    const requiredScopes =
      this.reflector.getAllAndOverride<string[]>(STORE_SCOPES_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];
    for (const scope of requiredScopes) {
      if (!cred.scopes.includes(scope)) {
        throw new ForbiddenException(`Missing store scope: ${scope}`);
      }
    }

    req.storeAuth = {
      organizationId: cred.organizationId,
      storeId: cred.storeId,
      scopes: cred.scopes,
    };

    await this.db
      .update(storeCredentials)
      .set({ lastUsedAt: new Date() })
      .where(eq(storeCredentials.id, cred.id));

    return true;
  }
}
