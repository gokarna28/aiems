import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://aiem:aiem_dev_password@localhost:5432/aiem';

let pool: Pool;
const createdOrgIds: string[] = [];
const createdUserIds: string[] = [];

async function seedOrg(): Promise<string> {
  const id = `test-org-${randomUUID()}`;
  await pool.query(
    'insert into organization (id, name) values ($1, $2)',
    [id, 'Test Org'],
  );
  createdOrgIds.push(id);
  return id;
}

async function seedUser(): Promise<string> {
  const id = `test-user-${randomUUID()}`;
  await pool.query(
    'insert into "user" (id, name, email) values ($1, $2, $3)',
    [id, 'Test User', `${id}@example.com`],
  );
  createdUserIds.push(id);
  return id;
}

async function seedStore(
  organizationId: string,
  status = 'connected',
  name = 'Test Store',
): Promise<string> {
  const id = randomUUID();
  const domain = `${id}.example.com`;
  await pool.query(
    `insert into stores
      (id, organization_id, name, platform, domain, normalized_domain, currency, timezone, status, capabilities)
     values ($1, $2, $3, 'woocommerce', $4, $4, 'USD', 'UTC', $5, '{}'::jsonb)`,
    [id, organizationId, name, domain, status],
  );
  return id;
}

async function seedConversation(
  organizationId: string,
  storeId: string,
  createdByUserId: string | null = null,
): Promise<string> {
  const id = randomUUID();
  await pool.query(
    `insert into agent_conversations
      (id, organization_id, store_id, created_by_user_id, title, status)
     values ($1, $2, $3, $4, 'Test conversation', 'active')`,
    [id, organizationId, storeId, createdByUserId],
  );
  return id;
}

async function seedMessage(
  conversationId: string,
  organizationId: string,
  storeId: string,
): Promise<string> {
  const id = randomUUID();
  await pool.query(
    `insert into agent_messages
      (id, conversation_id, organization_id, store_id, role, text)
     values ($1, $2, $3, $4, 'user', 'Hello')`,
    [id, conversationId, organizationId, storeId],
  );
  return id;
}

async function seedToolRun(
  conversationId: string,
  organizationId: string,
  storeId: string,
  messageId: string | null = null,
): Promise<string> {
  const id = randomUUID();
  await pool.query(
    `insert into agent_tool_runs
      (id, conversation_id, message_id, organization_id, store_id, tool_name, ok)
     values ($1, $2, $3, $4, $5, 'store.metadata.read', true)`,
    [id, conversationId, messageId, organizationId, storeId],
  );
  return id;
}

beforeAll(() => {
  pool = new Pool({ connectionString: DATABASE_URL });
});

afterEach(async () => {
  for (const orgId of createdOrgIds.splice(0)) {
    await pool.query('delete from organization where id = $1', [orgId]);
  }
  for (const userId of createdUserIds.splice(0)) {
    await pool.query('delete from "user" where id = $1', [userId]);
  }
});

afterAll(async () => {
  await pool.end();
});

describe('agent database integrity', () => {
  it('creates the stores (id, organization_id) unique index and agent tables', async () => {
    const index = await pool.query(
      `select indexname from pg_indexes
       where schemaname = 'public' and tablename = 'stores' and indexname = 'stores_id_org_uidx'`,
    );
    expect(index.rowCount).toBe(1);
    const tables = await pool.query(
      `select table_name from information_schema.tables
       where table_schema = 'public'
         and table_name in ('agent_conversations', 'agent_messages', 'agent_tool_runs')
       order by table_name`,
    );
    expect(tables.rows.map((row) => row.table_name)).toEqual([
      'agent_conversations',
      'agent_messages',
      'agent_tool_runs',
    ]);
  });

  it('rejects a conversation whose store belongs to another organization', async () => {
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    const storeB = await seedStore(orgB);
    const id = randomUUID();
    await expect(
      pool.query(
        `insert into agent_conversations (id, organization_id, store_id, status)
         values ($1, $2, $3, 'active')`,
        [id, orgA, storeB],
      ),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'agent_conversations_store_org_fk',
    });
  });

  it('rejects a message whose organization or store differs from its conversation', async () => {
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    const storeA = await seedStore(orgA);
    const storeB = await seedStore(orgB);
    const conversation = await seedConversation(orgA, storeA);

    await expect(
      pool.query(
        `insert into agent_messages (conversation_id, organization_id, store_id, role, text)
         values ($1, $2, $3, 'user', 'Mismatch')`,
        [conversation, orgB, storeA],
      ),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'agent_messages_conversation_org_store_fk',
    });

    await expect(
      pool.query(
        `insert into agent_messages (conversation_id, organization_id, store_id, role, text)
         values ($1, $2, $3, 'user', 'Mismatch')`,
        [conversation, orgA, storeB],
      ),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'agent_messages_conversation_org_store_fk',
    });
  });

  it('rejects a tool run whose organization, store, or message differs from its conversation', async () => {
    const orgA = await seedOrg();
    const orgB = await seedOrg();
    const storeA = await seedStore(orgA);
    const storeB = await seedStore(orgB);
    const convA = await seedConversation(orgA, storeA);
    const convB = await seedConversation(orgB, storeB);
    const messageB = await seedMessage(convB, orgB, storeB);

    await expect(
      pool.query(
        `insert into agent_tool_runs
          (conversation_id, organization_id, store_id, tool_name, ok)
         values ($1, $2, $3, 'store.metadata.read', true)`,
        [convA, orgB, storeA],
      ),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'agent_tool_runs_conversation_org_store_fk',
    });

    await expect(
      pool.query(
        `insert into agent_tool_runs
          (conversation_id, organization_id, store_id, tool_name, ok)
         values ($1, $2, $3, 'store.metadata.read', true)`,
        [convA, orgA, storeB],
      ),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'agent_tool_runs_conversation_org_store_fk',
    });

    await expect(
      pool.query(
        `insert into agent_tool_runs
          (conversation_id, message_id, organization_id, store_id, tool_name, ok)
         values ($1, $2, $3, $4, 'store.metadata.read', true)`,
        [convA, messageB, orgA, storeA],
      ),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'agent_tool_runs_message_conv_org_store_fk',
    });
  });

  it('allows an unattached or matching tool-run message and keeps NO ACTION on message delete', async () => {
    const org = await seedOrg();
    const store = await seedStore(org);
    const conversation = await seedConversation(org, store);
    const message = await seedMessage(conversation, org, store);

    const unattached = await seedToolRun(conversation, org, store, null);
    const attached = await seedToolRun(conversation, org, store, message);
    expect(unattached).toBeTruthy();
    expect(attached).toBeTruthy();

    await expect(
      pool.query('delete from agent_messages where id = $1', [message]),
    ).rejects.toMatchObject({
      code: '23503',
      constraint: 'agent_tool_runs_message_conv_org_store_fk',
    });
  });

  it('cascades store deletion to conversations, messages, and tool runs', async () => {
    const org = await seedOrg();
    const store = await seedStore(org);
    const conversation = await seedConversation(org, store);
    const message = await seedMessage(conversation, org, store);
    await seedToolRun(conversation, org, store, message);

    await pool.query('delete from stores where id = $1', [store]);

    const conversations = await pool.query(
      'select count(*)::int as count from agent_conversations where id = $1',
      [conversation],
    );
    const messages = await pool.query(
      'select count(*)::int as count from agent_messages where conversation_id = $1',
      [conversation],
    );
    const runs = await pool.query(
      'select count(*)::int as count from agent_tool_runs where conversation_id = $1',
      [conversation],
    );
    expect(conversations.rows[0].count).toBe(0);
    expect(messages.rows[0].count).toBe(0);
    expect(runs.rows[0].count).toBe(0);
  });

  it('cascades organization deletion to agent conversation data', async () => {
    const org = await seedOrg();
    const store = await seedStore(org);
    const conversation = await seedConversation(org, store);
    const message = await seedMessage(conversation, org, store);
    await seedToolRun(conversation, org, store, message);

    await pool.query('delete from organization where id = $1', [org]);

    const conversations = await pool.query(
      'select count(*)::int as count from agent_conversations where organization_id = $1',
      [org],
    );
    const messages = await pool.query(
      'select count(*)::int as count from agent_messages where organization_id = $1',
      [org],
    );
    const runs = await pool.query(
      'select count(*)::int as count from agent_tool_runs where organization_id = $1',
      [org],
    );
    expect(conversations.rows[0].count).toBe(0);
    expect(messages.rows[0].count).toBe(0);
    expect(runs.rows[0].count).toBe(0);
  });

  it('sets conversation creator to null when the user is deleted', async () => {
    const user = await seedUser();
    const org = await seedOrg();
    const store = await seedStore(org);
    const conversation = await seedConversation(org, store, user);

    await pool.query('delete from "user" where id = $1', [user]);

    const rows = await pool.query(
      'select id, created_by_user_id from agent_conversations where id = $1',
      [conversation],
    );
    expect(rows.rowCount).toBe(1);
    expect(rows.rows[0].created_by_user_id).toBeNull();
  });
});
