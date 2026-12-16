import { createAuth } from '@aiem/auth';
import { createDatabase } from '@aiem/database';

const databaseUrl =
  process.env.DATABASE_URL ??
  'postgresql://aiem:aiem_dev_password@localhost:5432/aiem';

const authSecret =
  process.env.BETTER_AUTH_SECRET ??
  'local-dev-better-auth-secret-change-in-prod-9f8a7b6c5d4e3f2a';

const baseURL = process.env.BETTER_AUTH_URL ?? 'http://localhost:3000';

const { db } = createDatabase(databaseUrl);

export const serverAuth = createAuth({
  db,
  secret: authSecret,
  baseURL,
  trustedOrigins: [baseURL, process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000'],
  advanced: {
    crossSubDomainCookies: {
      enabled: true,
      domain: '.localhost',
    },
  },
});