import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import { type INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { createDatabase, type Database } from '@aiem/database';
import { ControlledToolRegistry } from '@aiem/ai-tools';
import type { TenantContext } from '@aiem/types';
import {
  BETTER_AUTH,
  DRIZZLE_DB,
} from '../src/common/infrastructure.module';
import {
  AgentOrganizationGuard,
} from '../src/common/agent-organization.guard';
import { AgentController } from '../src/modules/agent/agent.controller';
import { ConversationsService } from '../src/modules/agent/conversations.service';
import { AiController } from '../src/modules/ai/ai.controller';
import { StoreMetadataService } from '../src/modules/ai/store-metadata.service';
import {
  STORE_METADATA_READ_TOOL,
  createAgentToolRegistry,
} from '../src/modules/ai/agent-tools';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://aiem:aiem_dev_password@localhost:5432/aiem';

interface TestSession {
  user: { id: string };
  session: { activeOrganizationId: string | null };
}

let app: INestApplication;
let dbBundle: ReturnType<typeof createDatabase>;
let currentSession: TestSession | null = null;
let authMock: { api: { getSession: jest.Mock } };
const createdOrgIds: string[] = [];
const createdUserIds: string[] = [];

function http() {
  return request(app.getHttpServer());
}

function signIn(userId: string, activeOrganizationId: string | null = null) {
  currentSession = { user: { id: userId }, session: { activeOrganizationId } };
  authMock.api.getSession.mockImplementation(async () => currentSession);
}

function signOut() {
  currentSession = null;
  authMock.api.getSession.mockImplementation(async () => null);
}

async function seedUser(): Promise<string> {
  const id = `test-user-${randomUUID()}`;
  await dbBundle.pool.query(
    'insert into "user" (id, name, email) values ($1, $2, $3)',
    [id, 'Test User', `${id}@example.com`],
  );
  createdUserIds.push(id);
  return id;
}

async function seedOrg(): Promise<string> {
  const id = `test-org-${randomUUID()}`;
  await dbBundle.pool.query(
    'insert into organization (id, name) values ($1, $2)',
    [id, 'Test Org'],
  );
  createdOrgIds.push(id);
  return id;
}

async function seedMember(
  organizationId: string,
  userId: string,
  role = 'owner',
): Promise<string> {
  const id = `test-member-${randomUUID()}`;
  await dbBundle.pool.query(
    'insert into member (id, organization_id, user_id, role) values ($1, $2, $3, $4)',
    [id, organizationId, userId, role],
  );
  return id;
}

async function seedStore(
  organizationId: string,
  options: { status?: string; name?: string } = {},
): Promise<string> {
  const id = randomUUID();
  const domain = `${id}.example.com`;
  await dbBundle.pool.query(
    `insert into stores
      (id, organization_id, name, platform, domain, normalized_domain, currency, timezone, status, capabilities, last_synced_at)
     values ($1, $2, $3, 'woocommerce', $4, $4, 'USD', 'UTC', $5, '{}'::jsonb, '2026-12-16T10:00:00.000Z')`,
    [id, organizationId, options.name ?? 'Store One', domain, options.status ?? 'connected'],
  );
  return id;
}

async function seedConversationRow(
  organizationId: string,
  storeId: string,
  createdByUserId: string,
): Promise<string> {
  const id = randomUUID();
  await dbBundle.pool.query(
    `insert into agent_conversations
      (id, organization_id, store_id, created_by_user_id, title, status)
     values ($1, $2, $3, $4, 'Seeded conversation', 'active')`,
    [id, organizationId, storeId, createdByUserId],
  );
  return id;
}

function listRoutes(application: INestApplication): string[] {
  const instance = application.getHttpAdapter().getInstance() as {
    router?: { stack?: unknown[] };
    _router?: { stack?: unknown[] };
  };
  const stack = instance.router?.stack ?? instance._router?.stack ?? [];
  const routes: string[] = [];
  for (const layer of stack as Array<{
    route?: { path: string; methods: Record<string, boolean> };
  }>) {
    if (!layer.route) continue;
    for (const method of Object.keys(layer.route.methods)) {
      routes.push(`${method.toUpperCase()} ${layer.route.path}`);
    }
  }
  return routes.sort();
}

beforeAll(async () => {
  dbBundle = createDatabase(DATABASE_URL);
  authMock = {
    api: {
      getSession: jest.fn(async () => currentSession),
    },
  };
  const moduleRef = await Test.createTestingModule({
    controllers: [AgentController, AiController],
    providers: [
      ConversationsService,
      AgentOrganizationGuard,
      StoreMetadataService,
      { provide: DRIZZLE_DB, useValue: dbBundle.db },
      { provide: BETTER_AUTH, useValue: authMock },
      {
        provide: ControlledToolRegistry,
        inject: [StoreMetadataService],
        useFactory: (storeMetadata: StoreMetadataService) =>
          createAgentToolRegistry(storeMetadata),
      },
    ],
  }).compile();
  app = moduleRef.createNestApplication();
  await app.init();
});

afterEach(async () => {
  signOut();
  for (const orgId of createdOrgIds.splice(0)) {
    await dbBundle.pool.query('delete from organization where id = $1', [orgId]);
  }
  for (const userId of createdUserIds.splice(0)) {
    await dbBundle.pool.query('delete from "user" where id = $1', [userId]);
  }
});

afterAll(async () => {
  await app.close();
  await dbBundle.pool.end();
});

describe('agent organization resolution (fail closed)', () => {
  it('returns 401 without a session', async () => {
    signOut();
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    const store = await seedStore(org);
    await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: store })
      .expect(401);
  });

  it('returns 400 when context is missing and the user has multiple memberships', async () => {
    const user = await seedUser();
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    await seedMember(orgA, user);
    await seedMember(orgB, user);
    signIn(user, null);

    const res = await http().get('/api/v1/agent/conversations').expect(400);
    expect(res.body).toMatchObject({
      code: 'organization_context_ambiguous',
    });
  });

  it('returns 403 when no context is supplied even with one membership', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    signIn(user, null);

    const res = await http().get('/api/v1/agent/conversations').expect(403);
    expect(res.body).toMatchObject({
      code: 'organization_membership_invalid',
    });
  });

  it('returns 400 when header and session active organization conflict', async () => {
    const user = await seedUser();
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    await seedMember(orgA, user);
    await seedMember(orgB, user);
    signIn(user, orgA);

    const res = await http()
      .get('/api/v1/agent/conversations')
      .set('x-organization-id', orgB)
      .expect(400);
    expect(res.body).toMatchObject({
      code: 'organization_context_ambiguous',
    });
  });

  it('returns 403 when the header organization is not a verified membership', async () => {
    const user = await seedUser();
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    await seedMember(orgA, user);
    signIn(user, null);

    const res = await http()
      .get('/api/v1/ai/tools')
      .set('x-organization-id', orgB)
      .expect(403);
    expect(res.body).toMatchObject({
      code: 'organization_membership_invalid',
    });
  });

  it('does not use a client-supplied session-active header for organization context', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    signIn(user, null);

    await http()
      .get('/api/v1/agent/conversations')
      .set('x-session-active-org', org)
      .expect(403);
  });

  it('loses access immediately when membership is removed', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    const membershipId = await seedMember(org, user);
    signIn(user, org);

    await http().get('/api/v1/agent/conversations').expect(200);
    await dbBundle.pool.query('delete from member where id = $1', [membershipId]);
    const res = await http().get('/api/v1/agent/conversations').expect(403);
    expect(res.body).toMatchObject({
      code: 'organization_membership_invalid',
    });
  });
});

describe('agent conversation endpoints', () => {
  it('creates a conversation for an owned connected store and records no AI usage', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    const store = await seedStore(org);
    signIn(user, org);

    const res = await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: store, title: 'Q4 review' })
      .expect(201);
    expect(res.body).toMatchObject({
      organizationId: org,
      storeId: store,
      createdByUserId: user,
      title: 'Q4 review',
      status: 'active',
    });

    const row = await dbBundle.pool.query(
      'select organization_id, store_id, created_by_user_id, status from agent_conversations where id = $1',
      [res.body.id],
    );
    expect(row.rows[0]).toEqual({
      organization_id: org,
      store_id: store,
      created_by_user_id: user,
      status: 'active',
    });

    const usage = await dbBundle.pool.query(
      'select count(*)::int as count from usage_records where organization_id = $1',
      [org],
    );
    expect(usage.rows[0].count).toBe(0);
    expect(res.status).not.toBe(429);
  });

  it('does not create a conversation for another organization store', async () => {
    const user = await seedUser();
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    await seedMember(orgA, user);
    const storeB = await seedStore(orgB);
    signIn(user, orgA);

    await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: storeB })
      .expect(404);

    const rows = await dbBundle.pool.query(
      'select count(*)::int as count from agent_conversations where store_id = $1',
      [storeB],
    );
    expect(rows.rows[0].count).toBe(0);
  });

  it('returns 409 when creating a conversation for a disconnected store', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    const store = await seedStore(org, { status: 'disconnected' });
    signIn(user, org);

    const res = await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: store })
      .expect(409);
    expect(res.body).toMatchObject({ code: 'store_not_connected' });
  });

  it('lists by organization, filters by store, and paginates with a cursor', async () => {
    const user = await seedUser();
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    await seedMember(orgA, user);
    const storeA = await seedStore(orgA, { name: 'Store A' });
    const storeB = await seedStore(orgA, { name: 'Store B' });
    const storeC = await seedStore(orgB, { name: 'Store C' });
    signIn(user, orgA);

    await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: storeA, title: 'A1' })
      .expect(201);
    await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: storeA, title: 'A2' })
      .expect(201);
    await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: storeB, title: 'B1' })
      .expect(201);
    const otherConv = await seedConversationRow(orgB, storeC, user);

    const firstPage = await http()
      .get('/api/v1/agent/conversations?limit=2')
      .expect(200);
    expect(firstPage.body.items).toHaveLength(2);
    expect(firstPage.body.nextCursor).toEqual(expect.any(String));
    expect(firstPage.body.items.every((item: { organizationId: string }) => item.organizationId === orgA)).toBe(true);
    expect(
      firstPage.body.items.some((item: { id: string }) => item.id === otherConv),
    ).toBe(false);

    const secondPage = await http()
      .get(
        `/api/v1/agent/conversations?limit=2&cursor=${encodeURIComponent(firstPage.body.nextCursor)}`,
      )
      .expect(200);
    expect(secondPage.body.items).toHaveLength(1);
    expect(secondPage.body.nextCursor).toBeNull();
    const allIds = [
      ...firstPage.body.items.map((item: { id: string }) => item.id),
      ...secondPage.body.items.map((item: { id: string }) => item.id),
    ];
    expect(new Set(allIds).size).toBe(3);
    expect(allIds).not.toContain(otherConv);

    const filtered = await http()
      .get(`/api/v1/agent/conversations?storeId=${storeA}`)
      .expect(200);
    expect(filtered.body.items).toHaveLength(2);
    expect(
      filtered.body.items.every((item: { storeId: string }) => item.storeId === storeA),
    ).toBe(true);

    const crossOrgFilter = await http()
      .get(`/api/v1/agent/conversations?storeId=${storeC}`)
      .expect(200);
    expect(crossOrgFilter.body.items).toEqual([]);
  });

  it('returns 404 for cross-organization get and archive and leaks no data', async () => {
    const user = await seedUser();
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    await seedMember(orgA, user);
    const storeA = await seedStore(orgA);
    const storeB = await seedStore(orgB);
    const otherConv = await seedConversationRow(orgB, storeB, user);
    signIn(user, orgA);

    const getRes = await http()
      .get(`/api/v1/agent/conversations/${otherConv}`)
      .expect(404);
    expect(getRes.body).toMatchObject({ code: 'conversation_not_found' });

    const patchRes = await http()
      .patch(`/api/v1/agent/conversations/${otherConv}`)
      .send({ status: 'archived' })
      .expect(404);
    expect(patchRes.body).toMatchObject({ code: 'conversation_not_found' });
    expect(JSON.stringify(patchRes.body)).not.toContain(storeB);
    expect(storeA).toBeTruthy();
  });

  it('archives idempotently, keeps the conversation readable, and rejects mutable store binding', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    const storeA = await seedStore(org, { name: 'Store A' });
    const storeB = await seedStore(org, { name: 'Store B' });
    signIn(user, org);

    const created = await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: storeA })
      .expect(201);
    const id = created.body.id as string;

    const invalidPatch = await http()
      .patch(`/api/v1/agent/conversations/${id}`)
      .send({ status: 'archived', storeId: storeB })
      .expect(400);
    expect(invalidPatch.body).toBeDefined();

    const archived = await http()
      .patch(`/api/v1/agent/conversations/${id}`)
      .send({ status: 'archived' })
      .expect(200);
    expect(archived.body.status).toBe('archived');
    expect(archived.body.storeId).toBe(storeA);

    const archivedAgain = await http()
      .patch(`/api/v1/agent/conversations/${id}`)
      .send({ status: 'archived' })
      .expect(200);
    expect(archivedAgain.body.status).toBe('archived');

    const readBack = await http()
      .get(`/api/v1/agent/conversations/${id}`)
      .expect(200);
    expect(readBack.body).toMatchObject({
      id,
      status: 'archived',
      storeId: storeA,
      organizationId: org,
    });

    const row = await dbBundle.pool.query(
      'select store_id, organization_id from agent_conversations where id = $1',
      [id],
    );
    expect(row.rows[0]).toEqual({
      store_id: storeA,
      organization_id: org,
    });
  });

  it('keeps disconnected-store conversations readable and archivable while blocking turns and creation', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    const store = await seedStore(org);
    signIn(user, org);

    const first = await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: store, title: 'To archive' })
      .expect(201);
    const second = await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: store, title: 'Active' })
      .expect(201);

    await dbBundle.pool.query(
      `update stores set status = 'disconnected' where id = $1`,
      [store],
    );

    await http()
      .get(`/api/v1/agent/conversations/${first.body.id}`)
      .expect(200);
    const list = await http().get('/api/v1/agent/conversations').expect(200);
    expect(list.body.items).toHaveLength(2);

    await http()
      .patch(`/api/v1/agent/conversations/${first.body.id}`)
      .send({ status: 'archived' })
      .expect(200);
    await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: store })
      .expect(409);

    const conversations = app.get(ConversationsService);
    const ctx: TenantContext = { userId: user, organizationId: org, role: 'owner' };
    await expect(
      conversations.getConversationForTurn(ctx, second.body.id),
    ).rejects.toMatchObject({
      response: { code: 'store_not_connected' },
    });
    await expect(
      conversations.getConversationForTurn(ctx, first.body.id),
    ).rejects.toMatchObject({
      response: { code: 'conversation_archived' },
    });
  });

  it('removes conversations through store deletion cascade', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    const store = await seedStore(org);
    signIn(user, org);
    const created = await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: store })
      .expect(201);

    await dbBundle.pool.query('delete from stores where id = $1', [store]);
    await http()
      .get(`/api/v1/agent/conversations/${created.body.id}`)
      .expect(404);
    const list = await http().get('/api/v1/agent/conversations').expect(200);
    expect(list.body.items).toEqual([]);
  });

  it('stores messages and tool runs with the conversation organization and store', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    const store = await seedStore(org);
    signIn(user, org);
    const created = await http()
      .post('/api/v1/agent/conversations')
      .send({ storeId: store })
      .expect(201);
    const conversationId = created.body.id as string;
    const ctx: TenantContext = { userId: user, organizationId: org, role: 'owner' };
    const conversations = app.get(ConversationsService);

    const userMessage = await conversations.addMessage(ctx, {
      conversationId,
      role: 'user',
      text: 'Hello',
    });
    await conversations.addMessage(ctx, {
      conversationId,
      role: 'model',
      text: 'Answer',
    });
    await conversations.recordToolRun(ctx, {
      conversationId,
      messageId: userMessage.id,
      toolName: STORE_METADATA_READ_TOOL,
      argumentsJson: {},
      resultJson: { name: 'Store One' },
      ok: true,
      durationMs: 4,
    });

    const messages = await dbBundle.pool.query(
      `select organization_id, store_id, role, text
       from agent_messages where conversation_id = $1 order by created_at asc`,
      [conversationId],
    );
    expect(messages.rows).toHaveLength(2);
    expect(
      messages.rows.every(
        (row) => row.organization_id === org && row.store_id === store,
      ),
    ).toBe(true);

    const runs = await dbBundle.pool.query(
      `select organization_id, store_id, message_id, tool_name, ok
       from agent_tool_runs where conversation_id = $1`,
      [conversationId],
    );
    expect(runs.rows).toHaveLength(1);
    expect(runs.rows[0]).toMatchObject({
      organization_id: org,
      store_id: store,
      message_id: userMessage.id,
      tool_name: STORE_METADATA_READ_TOOL,
      ok: true,
    });

    const history = await conversations.loadHistory(ctx, conversationId);
    expect(history.map((message) => message.role)).toEqual(['user', 'model']);
  });
});

describe('agent tool metadata and isolation', () => {
  it('serves only read-only tool metadata from GET /api/v1/ai/tools and never executes a tool', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    await seedMember(org, user);
    signIn(user, org);

    const storeMetadata = app.get(StoreMetadataService);
    const verifySpy = jest.spyOn(storeMetadata, 'verifyStoreAccess');
    const readSpy = jest.spyOn(storeMetadata, 'getStoreMetadata');

    const res = await http().get('/api/v1/ai/tools').expect(200);
    expect(res.body.tools).toEqual([
      expect.objectContaining({
        name: STORE_METADATA_READ_TOOL,
        mode: 'read',
        requiresApproval: false,
        scope: 'store',
      }),
    ]);
    expect(
      res.body.tools.some(
        (tool: { name: string }) => tool.name === 'store.overview.read',
      ),
    ).toBe(false);
    expect(
      res.body.tools.some(
        (tool: { name: string }) => tool.name === 'get_store_sales_summary',
      ),
    ).toBe(false);
    expect(verifySpy).not.toHaveBeenCalled();
    expect(readSpy).not.toHaveBeenCalled();
    expect(res.status).not.toBe(429);
    verifySpy.mockRestore();
    readSpy.mockRestore();
  });

  it('executes store.metadata.read internally only for the owned, connected store', async () => {
    const user = await seedUser();
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    await seedMember(orgA, user);
    const storeA = await seedStore(orgA, { name: 'Store A' });
    const storeB = await seedStore(orgA, { name: 'Store B' });
    const otherOrgStore = await seedStore(orgB, { name: 'Store B Org' });
    const disconnectedStore = await seedStore(orgA, {
      status: 'disconnected',
      name: 'Offline Store',
    });
    const registry = app.get(ControlledToolRegistry);

    const result = await registry.run(
      STORE_METADATA_READ_TOOL,
      {
        organizationId: orgA,
        storeId: storeA,
        userId: user,
        role: 'owner',
        requestId: 'req-1',
      },
      {},
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.output).toEqual({
        name: 'Store A',
        platform: 'woocommerce',
        status: 'connected',
        currency: 'USD',
        timezone: 'UTC',
        lastSyncedAt: '2026-12-16T10:00:00.000Z',
      });
    }

    const otherStoreResult = await registry.run(
      STORE_METADATA_READ_TOOL,
      {
        organizationId: orgA,
        storeId: storeB,
        userId: user,
        role: 'owner',
        requestId: 'req-2',
      },
      {},
    );
    expect(otherStoreResult.ok).toBe(true);
    if (otherStoreResult.ok) {
      expect((otherStoreResult.output as { name: string }).name).toBe('Store B');
    }

    const crossTenant = await registry.run(
      STORE_METADATA_READ_TOOL,
      {
        organizationId: orgB,
        storeId: storeA,
        userId: user,
        role: 'owner',
        requestId: 'req-3',
      },
      {},
    );
    expect(crossTenant).toEqual({
      ok: false,
      error: { code: 'forbidden', message: 'Store access is not allowed.' },
    });

    const disconnected = await registry.run(
      STORE_METADATA_READ_TOOL,
      {
        organizationId: orgA,
        storeId: disconnectedStore,
        userId: user,
        role: 'owner',
        requestId: 'req-4',
      },
      {},
    );
    expect(disconnected).toEqual({
      ok: false,
      error: { code: 'forbidden', message: 'Store access is not allowed.' },
    });
    expect(otherOrgStore).toBeTruthy();
  });

  it('lists only the conversation and tool management routes (no HTTP tool execution)', () => {
    const routes = listRoutes(app);
    expect(routes).toEqual(
      [
        'GET /api/v1/agent/conversations',
        'GET /api/v1/agent/conversations/:id',
        'GET /api/v1/ai/tools',
        'PATCH /api/v1/agent/conversations/:id',
        'POST /api/v1/agent/conversations',
      ].sort(),
    );
    expect(
      routes.some(
        (route) =>
          route.includes('/tools') && !route.startsWith('GET '),
      ),
    ).toBe(false);
    expect(
      routes.some((route) =>
        /execute|run|messages/i.test(route),
      ),
    ).toBe(false);
  });
});
