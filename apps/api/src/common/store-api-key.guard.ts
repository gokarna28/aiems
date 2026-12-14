import {
  type CanActivate,
  type ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { hashApiKey } from '@aiem/auth/credentials';
import { and, eq, isNull, storeCredentials, type Database } from '@aiem/database';
import { DRIZZLE_DB } from './infrastructure.module';
import type { AuthenticatedRequest } from './request.utils';

@Injectable()
export class StoreApiKeyGuard implements CanActivate {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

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
