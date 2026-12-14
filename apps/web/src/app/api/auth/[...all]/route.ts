import { toNextJsHandler } from 'better-auth/next-js';
import { serverAuth } from '@/lib/auth-server';

export const { GET, POST } = toNextJsHandler(serverAuth);
