import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { organization } from 'better-auth/plugins';
import { eq, user as userTable, type Database } from '@aiem/database';
import * as schema from '@aiem/database';
import { createDefaultWorkspace } from './workspace.js';

export interface CreateAuthAdvancedOptions {
  crossSubDomainCookies?: {
    enabled: boolean;
    domain?: string;
    additionalCookies?: string[];
  };
  [key: string]: unknown;
}

export interface CreateAuthOptions {
  db: Database;
  secret: string;
  baseURL: string;
  trustedOrigins?: string[];
  advanced?: CreateAuthAdvancedOptions;
}

export function createAuth(options: CreateAuthOptions) {
  const advanced = options.advanced ?? {};
  return betterAuth({
    database: drizzleAdapter(options.db, {
      provider: 'pg',
      schema,
    }),
    secret: options.secret,
    baseURL: options.baseURL,
    trustedOrigins: options.trustedOrigins ?? [options.baseURL],
    advanced: {
      crossSubDomainCookies: options.advanced?.crossSubDomainCookies ?? {
        enabled: false,
      },
    },
    emailAndPassword: {
      enabled: true,
    },
    user: {
      additionalFields: {
        // Platform admin fields. `input: false` means a client can never set them.
        platformRole: {
          type: 'string',
          required: false,
          defaultValue: 'none',
          input: false,
        },
        adminStatus: {
          type: 'string',
          required: false,
          defaultValue: 'active',
          input: false,
        },
        lastLoginAt: {
          type: 'date',
          required: false,
          input: false,
        },
      },
    },
    databaseHooks: {
      user: {
        create: {
          after: async (user) => {
            await createDefaultWorkspace(options.db, {
              id: user.id,
              name: user.name,
              email: user.email,
            });
          },
        },
      },
      session: {
        create: {
          after: async (session) => {
            await options.db
              .update(userTable)
              .set({ lastLoginAt: new Date() })
              .where(eq(userTable.id, session.userId));
          },
        },
      },
    },
    plugins: [
      organization({
        allowUserToCreateOrganization: true,
        creatorRole: 'owner',
      }),
    ],
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;