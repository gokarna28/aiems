'use client';

import { createAiemAuthClient } from '@aiem/auth/client';

export const authClient = createAiemAuthClient(
  process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000',
);
