import { createAuthClient } from 'better-auth/react';
import { organizationClient } from 'better-auth/client/plugins';

export function createAiemAuthClient(baseURL?: string) {
  return createAuthClient({
    baseURL,
    plugins: [organizationClient()],
  });
}
