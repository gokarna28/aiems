import { randomUUID } from 'node:crypto';
import { encryptSecret } from '@aiem/auth/credentials';
import { createDatabase } from '@aiem/database';
import {
  WooCommerceError,
  type WooCustomer,
  type WooListParams,
  type WooOrder,
  type WooPage,
  type WooProduct,
  type WooVariation,
} from '@aiem/integration-sdk';
import type { Job } from 'bullmq';
import {
  processSyncJob,
  type SyncJobPayload,
  type SyncProcessorDeps,
} from '../src/processors/commerce-sync.processor';
import {
  processWebhookJob,
  type WebhookJobPayload,
  type WebhookProcessorDeps,
} from '../src/processors/webhook.processor';
import { runReconciliationTick } from '../src/processors/reconcile.scheduler';

const DATABASE_URL =
  process.env.DATABASE_URL ??
  'postgresql://aiem:aiem_dev_password@localhost:5432/aiem';
const KEY =
  '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
const CONSUMER_KEY = 'ck_test_consumer_key_1234';
const CONSUMER_SECRET = 'cs_test_consumer_secret_5678';

let bundle: ReturnType<typeof createDatabase>;
const createdOrgIds: string[] = [];

beforeAll(() => {
  bundle = createDatabase(DATABASE_URL);
});

afterEach(async () => {
  for (const orgId of createdOrgIds.splice(0)) {
    await bundle.pool.query('delete from organization where id = $1', [orgId]);
  }
});

afterAll(async () => {
  await bundle.pool.end();
});

async function seedWooStore(options: {
  storeStatus?: string;
  connectionStatus?: string;
  withCredentials?: boolean;
  productsCursor?: Date | null;
  ordersCursor?: Date | null;
  customersCursor?: Date | null;
  lastSyncedAt?: Date | null;
  updatedAt?: Date;
} = {}) {
  const organizationId = `test-org-${randomUUID()}`;
  const storeId = randomUUID();
  const domain = `${storeId}.example.com`;
  await bundle.pool.query(
    'insert into organization (id, name) values ($1, $2)',
    [organizationId, 'Test Org'],
  );
  createdOrgIds.push(organizationId);
  await bundle.pool.query(
    `insert into stores
      (id, organization_id, name, platform, domain, normalized_domain, currency, timezone, status, capabilities, last_synced_at, updated_at)
     values ($1, $2, 'Test Shop', 'woocommerce', $3, $3, 'USD', 'UTC', $4, '{}'::jsonb, $5, $6)`,
    [
      storeId,
      organizationId,
      domain,
      options.storeStatus ?? 'pending',
      options.lastSyncedAt ? options.lastSyncedAt.toISOString() : null,
      (options.updatedAt ?? new Date()).toISOString(),
    ],
  );
  if (options.withCredentials !== false) {
    await bundle.pool.query(
      `insert into store_connections
        (organization_id, store_id, platform, auth_mode, status,
         woocommerce_consumer_key_encrypted, woocommerce_consumer_secret_encrypted,
         woocommerce_key_last_four, woocommerce_webhook_secret_encrypted,
         woocommerce_products_synced_at, woocommerce_orders_synced_at, woocommerce_customers_synced_at)
       values ($1, $2, 'woocommerce', 'woocommerce_rest', $3, $4, $5, '1234', $6, $7, $8, $9)`,
      [
        organizationId,
        storeId,
        options.connectionStatus ?? 'connected',
        encryptSecret(CONSUMER_KEY, KEY),
        encryptSecret(CONSUMER_SECRET, KEY),
        encryptSecret('whsec_test_secret', KEY),
        options.productsCursor ? options.productsCursor.toISOString() : null,
        options.ordersCursor ? options.ordersCursor.toISOString() : null,
        options.customersCursor ? options.customersCursor.toISOString() : null,
      ],
    );
  }
  return { organizationId, storeId, domain };
}

function pageOf<T>(pages: T[][] | undefined, page = 1): WooPage<T> {
  const list = pages && pages.length > 0 ? pages : [[]];
  const index = Math.max(0, page - 1);
  return {
    items: list[index] ?? [],
    page,
    totalPages: Math.max(1, list.length),
    total: list.flat().length,
  };
}

class FakeWooClient {
  productPages: WooProduct[][] = [[]];
  variationPages = new Map<number, WooVariation[][]>();
  customerPages: WooCustomer[][] = [[]];
  orderPages: WooOrder[][] = [[]];
  calls: Array<{ method: string; args: unknown[] }> = [];
  failure: Error | null = null;

  constructor(init: {
    products?: WooProduct[][];
    variations?: Record<number, WooVariation[][]>;
    customers?: WooCustomer[][];
    orders?: WooOrder[][];
    failure?: Error;
  } = {}) {
    if (init.products) this.productPages = init.products;
    if (init.customers) this.customerPages = init.customers;
    if (init.orders) this.orderPages = init.orders;
    if (init.variations) {
      for (const [id, pages] of Object.entries(init.variations)) {
        this.variationPages.set(Number(id), pages);
      }
    }
    if (init.failure) this.failure = init.failure;
  }

  private maybeFail() {
    if (this.failure) throw this.failure;
  }

  private allProducts(): WooProduct[] {
    return this.productPages.flat();
  }

  private allOrders(): WooOrder[] {
    return this.orderPages.flat();
  }

  private allCustomers(): WooCustomer[] {
    return this.customerPages.flat();
  }

  async listProducts(params: WooListParams = {}): Promise<WooPage<WooProduct>> {
    this.calls.push({ method: 'listProducts', args: [params] });
    this.maybeFail();
    return pageOf(this.productPages, params.page ?? 1);
  }

  async listProductVariations(
    productId: number,
    params: WooListParams = {},
  ): Promise<WooPage<WooVariation>> {
    this.calls.push({
      method: 'listProductVariations',
      args: [productId, params],
    });
    this.maybeFail();
    return pageOf(this.variationPages.get(productId), params.page ?? 1);
  }

  async listCustomers(params: WooListParams = {}): Promise<WooPage<WooCustomer>> {
    this.calls.push({ method: 'listCustomers', args: [params] });
    this.maybeFail();
    return pageOf(this.customerPages, params.page ?? 1);
  }

  async listOrders(params: WooListParams = {}): Promise<WooPage<WooOrder>> {
    this.calls.push({ method: 'listOrders', args: [params] });
    this.maybeFail();
    return pageOf(this.orderPages, params.page ?? 1);
  }

  async getProduct(id: number): Promise<WooProduct> {
    this.calls.push({ method: 'getProduct', args: [id] });
    this.maybeFail();
    const product = this.allProducts().find((p) => p.id === id);
    if (!product) {
      throw new WooCommerceError(
        'not_found',
        'The WooCommerce resource was not found.',
        404,
      );
    }
    return product;
  }

  async getOrder(id: number): Promise<WooOrder> {
    this.calls.push({ method: 'getOrder', args: [id] });
    this.maybeFail();
    const order = this.allOrders().find((o) => o.id === id);
    if (!order) {
      throw new WooCommerceError(
        'not_found',
        'The WooCommerce resource was not found.',
        404,
      );
    }
    return order;
  }

  async getCustomer(id: number): Promise<WooCustomer> {
    this.calls.push({ method: 'getCustomer', args: [id] });
    this.maybeFail();
    const customer = this.allCustomers().find((c) => c.id === id);
    if (!customer) {
      throw new WooCommerceError(
        'not_found',
        'The WooCommerce resource was not found.',
        404,
      );
    }
    return customer;
  }
}

const simpleProduct: WooProduct = {
  id: 101,
  name: 'Cap',
  type: 'simple',
  status: 'publish',
  sku: 'CAP-1',
  price: '15.00',
  stock_quantity: 8,
};
const variableProduct: WooProduct = {
  id: 102,
  name: 'Shirt',
  type: 'variable',
  status: 'publish',
  sku: 'SHIRT',
  price: '30.00',
  stock_quantity: 0,
};
const draftProduct: WooProduct = {
  id: 103,
  name: 'Mug',
  type: 'simple',
  status: 'draft',
  sku: 'MUG-1',
  price: '9.99',
  stock_quantity: 2,
};
const variations: WooVariation[] = [
  {
    id: 201,
    sku: 'SHIRT-S',
    price: '28.00',
    stock_quantity: 4,
    attributes: [{ name: 'Size', option: 'S' }],
  },
  {
    id: 202,
    sku: 'SHIRT-L',
    price: '30.00',
    stock_quantity: 1,
    attributes: [{ name: 'Size', option: 'L' }],
  },
];
const customer: WooCustomer = {
  id: 9,
  email: 'Buyer@Example.com',
  first_name: 'Ada',
  last_name: 'Lovelace',
};
const order: WooOrder = {
  id: 500,
  number: '500',
  status: 'processing',
  currency: 'USD',
  total: '43.00',
  customer_id: 9,
  date_created_gmt: '2026-12-16T09:00:00',
  line_items: [
    {
      id: 1,
      product_id: 101,
      variation_id: 0,
      name: 'Cap',
      sku: 'CAP-1',
      quantity: 1,
      price: '15.00',
      total: '15.00',
    },
    {
      id: 2,
      product_id: 102,
      variation_id: 201,
      name: 'Shirt - S',
      sku: 'SHIRT-S',
      quantity: 1,
      price: '28.00',
      total: '28.00',
    },
  ],
};

function fullCatalogClient() {
  return new FakeWooClient({
    products: [[simpleProduct, variableProduct], [draftProduct]],
    variations: { 102: [variations] },
    customers: [[customer]],
    orders: [[order]],
  });
}

function syncDeps(
  fake: FakeWooClient,
  events: Array<Record<string, unknown>> = [],
  now: () => Date = () => new Date('2026-12-17T10:00:00.000Z'),
): SyncProcessorDeps {
  return {
    db: bundle.db,
    encryptionKey: KEY,
    createClient: () =>
      fake as unknown as ReturnType<SyncProcessorDeps['createClient']>,
    allowInsecureLocalhost: false,
    now,
    onEvent: (event) => events.push(event),
  };
}

function syncJob(
  organizationId: string,
  storeId: string,
  syncType: 'full' | 'incremental',
): Job<SyncJobPayload> {
  return {
    id: `${syncType}-job`,
    data: { organizationId, storeId, syncType },
  } as Job<SyncJobPayload>;
}

describe('WooCommerce worker sync ingestion', () => {
  it('imports paginated products, variations, inventory, customers, and orders, and stays idempotent', async () => {
    const store = await seedWooStore();
    const fake = fullCatalogClient();
    const events: Array<Record<string, unknown>> = [];
    const fixedNow = new Date('2026-12-17T10:00:00.000Z');

    const result = await processSyncJob(
      syncJob(store.organizationId, store.storeId, 'full'),
      syncDeps(fake, events, () => fixedNow),
    );

    expect(result).toMatchObject({
      status: 'completed',
      storeId: store.storeId,
      organizationId: store.organizationId,
      syncType: 'full',
      itemsProcessed: 11,
      details: {
        products: 3,
        variants: 4,
        inventoryLevels: 4,
        customers: 1,
        orders: 1,
        orderItems: 2,
      },
    });

    const productCalls = fake.calls.filter((c) => c.method === 'listProducts');
    expect(productCalls.map((c) => (c.args[0] as WooListParams).page)).toEqual([
      1, 2,
    ]);
    expect((productCalls[0]!.args[0] as WooListParams).modifiedAfter).toBeUndefined();

    const products = await bundle.pool.query(
      `select external_id, title, price_cents, status, raw_payload
       from products where store_id = $1 order by external_id`,
      [store.storeId],
    );
    expect(products.rows).toEqual([
      {
        external_id: '101',
        title: 'Cap',
        price_cents: 1500,
        status: 'active',
        raw_payload: null,
      },
      {
        external_id: '102',
        title: 'Shirt',
        price_cents: 3000,
        status: 'active',
        raw_payload: null,
      },
      {
        external_id: '103',
        title: 'Mug',
        price_cents: 999,
        status: 'draft',
        raw_payload: null,
      },
    ]);

    const variants = await bundle.pool.query(
      `select pv.external_id, pv.price_cents, il.available_qty
       from product_variants pv
       join inventory_levels il on il.variant_id = pv.id
       where pv.store_id = $1 order by pv.external_id`,
      [store.storeId],
    );
    expect(variants.rows).toEqual([
      { external_id: '101', price_cents: 1500, available_qty: 8 },
      { external_id: '103', price_cents: 999, available_qty: 2 },
      { external_id: '201', price_cents: 2800, available_qty: 4 },
      { external_id: '202', price_cents: 3000, available_qty: 1 },
    ]);

    const customers = await bundle.pool.query(
      `select external_id, email, first_name, last_name
       from customers where store_id = $1`,
      [store.storeId],
    );
    expect(customers.rows).toEqual([
      {
        external_id: '9',
        email: 'buyer@example.com',
        first_name: 'Ada',
        last_name: 'Lovelace',
      },
    ]);

    const orders = await bundle.pool.query(
      `select o.external_id, o.order_number, o.status, o.financial_status,
              o.total_cents, o.customer_id, o.raw_payload, c.external_id as customer_external_id
       from orders o left join customers c on c.id = o.customer_id
       where o.store_id = $1`,
      [store.storeId],
    );
    expect(orders.rows).toHaveLength(1);
    expect(orders.rows[0]).toMatchObject({
      external_id: '500',
      order_number: '500',
      status: 'processing',
      financial_status: 'paid',
      total_cents: 4300,
      raw_payload: null,
      customer_external_id: '9',
    });
    expect(orders.rows[0].customer_id).toBeTruthy();

    const items = await bundle.pool.query(
      `select oi.title, oi.sku, oi.quantity, oi.unit_price_cents, oi.total_cents,
              p.external_id as product_external_id,
              pv.external_id as variant_external_id
       from order_items oi
       left join products p on p.id = oi.product_id
       left join product_variants pv on pv.id = oi.variant_id
       where oi.store_id = $1 order by oi.title`,
      [store.storeId],
    );
    expect(items.rows).toEqual([
      {
        title: 'Cap',
        sku: 'CAP-1',
        quantity: 1,
        unit_price_cents: 1500,
        total_cents: 1500,
        product_external_id: '101',
        variant_external_id: '101',
      },
      {
        title: 'Shirt - S',
        sku: 'SHIRT-S',
        quantity: 1,
        unit_price_cents: 2800,
        total_cents: 2800,
        product_external_id: '102',
        variant_external_id: '201',
      },
    ]);

    const run = await bundle.pool.query(
      `select status, items_processed, details_json, error_code, error_message, completed_at
       from sync_runs where store_id = $1`,
      [store.storeId],
    );
    expect(run.rows).toHaveLength(1);
    expect(run.rows[0]).toMatchObject({
      status: 'completed',
      items_processed: 11,
      error_code: null,
      error_message: null,
    });
    expect(run.rows[0].details_json).toMatchObject({ products: 3, variants: 4 });
    expect(run.rows[0].completed_at).not.toBeNull();

    const storeState = await bundle.pool.query(
      `select status, last_synced_at from stores where id = $1`,
      [store.storeId],
    );
    expect(storeState.rows[0].status).toBe('connected');
    expect(storeState.rows[0].last_synced_at).not.toBeNull();

    const connectionState = await bundle.pool.query(
      `select status, last_error,
              woocommerce_products_synced_at, woocommerce_orders_synced_at,
              woocommerce_customers_synced_at
       from store_connections where store_id = $1`,
      [store.storeId],
    );
    expect(connectionState.rows[0].status).toBe('connected');
    expect(connectionState.rows[0].last_error).toBeNull();
    expect(connectionState.rows[0].woocommerce_products_synced_at).not.toBeNull();
    expect(connectionState.rows[0].woocommerce_orders_synced_at).not.toBeNull();
    expect(connectionState.rows[0].woocommerce_customers_synced_at).not.toBeNull();

    expect(events.map((event) => event.event)).toEqual([
      'sync.started',
      'sync.completed',
    ]);
    const eventLog = JSON.stringify(events);
    expect(eventLog).not.toContain(CONSUMER_KEY);
    expect(eventLog).not.toContain(CONSUMER_SECRET);

    await processSyncJob(
      syncJob(store.organizationId, store.storeId, 'full'),
      syncDeps(fake),
    );
    const counts = await bundle.pool.query(
      `select
        (select count(*)::int from products where store_id = $1) as products,
        (select count(*)::int from product_variants where store_id = $1) as variants,
        (select count(*)::int from inventory_levels where store_id = $1) as inventory,
        (select count(*)::int from customers where store_id = $1) as customers,
        (select count(*)::int from orders where store_id = $1) as orders,
        (select count(*)::int from order_items where store_id = $1) as order_items,
        (select count(*)::int from sync_runs where store_id = $1) as runs`,
      [store.storeId],
    );
    expect(counts.rows[0]).toEqual({
      products: 3,
      variants: 4,
      inventory: 4,
      customers: 1,
      orders: 1,
      order_items: 2,
      runs: 2,
    });
  });

  it('uses modified_after cursors for incremental syncs and updates existing rows', async () => {
    const store = await seedWooStore();
    const firstNow = new Date('2026-12-16T12:00:00.000Z');
    await processSyncJob(
      syncJob(store.organizationId, store.storeId, 'full'),
      syncDeps(fullCatalogClient(), [], () => firstNow),
    );

    const updatedCap: WooProduct = {
      id: 101,
      name: 'Cap Updated',
      type: 'simple',
      status: 'publish',
      sku: 'CAP-1',
      price: '18.00',
      stock_quantity: 3,
    };
    const incrementalFake = new FakeWooClient({
      products: [[updatedCap]],
      customers: [[]],
      orders: [[]],
    });
    const result = await processSyncJob(
      syncJob(store.organizationId, store.storeId, 'incremental'),
      syncDeps(incrementalFake, [], () => new Date('2026-12-17T12:00:00.000Z')),
    );

    expect(result).toMatchObject({
      status: 'completed',
      syncType: 'incremental',
      details: {
        products: 1,
        variants: 1,
        inventoryLevels: 1,
        customers: 0,
        orders: 0,
        orderItems: 0,
      },
    });
    expect(result.itemsProcessed).toBe(2);

    for (const method of ['listProducts', 'listCustomers', 'listOrders']) {
      const call = incrementalFake.calls.find((c) => c.method === method);
      expect(call).toBeDefined();
      expect((call!.args[0] as WooListParams).modifiedAfter).toBeInstanceOf(Date);
    }

    const product = await bundle.pool.query(
      `select title, price_cents, status from products
       where store_id = $1 and external_id = '101'`,
      [store.storeId],
    );
    expect(product.rows[0]).toEqual({
      title: 'Cap Updated',
      price_cents: 1800,
      status: 'active',
    });
    const inventory = await bundle.pool.query(
      `select il.available_qty from inventory_levels il
       join product_variants pv on pv.id = il.variant_id
       where pv.store_id = $1 and pv.external_id = '101'`,
      [store.storeId],
    );
    expect(inventory.rows[0].available_qty).toBe(3);
    const totals = await bundle.pool.query(
      `select
        (select count(*)::int from products where store_id = $1) as products,
        (select count(*)::int from product_variants where store_id = $1) as variants,
        (select count(*)::int from orders where store_id = $1) as orders`,
      [store.storeId],
    );
    expect(totals.rows[0]).toEqual({ products: 3, variants: 4, orders: 1 });
  });

  it('records safe failed-run state and does not leak credentials in errors or events', async () => {
    const store = await seedWooStore();
    const events: Array<Record<string, unknown>> = [];
    const failedFake = new FakeWooClient({
      failure: new WooCommerceError(
        'provider_unavailable',
        'WooCommerce is temporarily unavailable.',
        503,
      ),
    });
    let caught: unknown;
    try {
      await processSyncJob(
        syncJob(store.organizationId, store.storeId, 'full'),
        syncDeps(failedFake, events),
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(WooCommerceError);
    expect((caught as WooCommerceError).code).toBe('provider_unavailable');
    expect((caught as WooCommerceError).message).toBe(
      'WooCommerce is temporarily unavailable.',
    );

    const run = await bundle.pool.query(
      `select status, error_code, error_message, completed_at
       from sync_runs where store_id = $1`,
      [store.storeId],
    );
    expect(run.rows[0]).toMatchObject({
      status: 'failed',
      error_code: 'provider_unavailable',
      error_message: 'WooCommerce is temporarily unavailable.',
    });
    expect(run.rows[0].completed_at).not.toBeNull();
    const storeState = await bundle.pool.query(
      `select status, last_error_message from stores where id = $1`,
      [store.storeId],
    );
    expect(storeState.rows[0]).toEqual({
      status: 'error',
      last_error_message: 'WooCommerce is temporarily unavailable.',
    });
    const connectionState = await bundle.pool.query(
      `select status, last_error from store_connections where store_id = $1`,
      [store.storeId],
    );
    expect(connectionState.rows[0]).toEqual({
      status: 'error',
      last_error: 'WooCommerce is temporarily unavailable.',
    });
    expect(JSON.stringify(events)).not.toContain(CONSUMER_KEY);
    expect(JSON.stringify(events)).not.toContain(CONSUMER_SECRET);
    expect(JSON.stringify(caught)).not.toContain(CONSUMER_SECRET);

    const unexpectedFake = new FakeWooClient({
      failure: new Error(`unexpected failure with ${CONSUMER_SECRET}`),
    });
    let unexpected: unknown;
    try {
      await processSyncJob(
        syncJob(store.organizationId, store.storeId, 'full'),
        syncDeps(unexpectedFake),
      );
    } catch (error) {
      unexpected = error;
    }
    expect(unexpected).toBeInstanceOf(WooCommerceError);
    expect((unexpected as WooCommerceError).code).toBe('unknown');
    expect((unexpected as WooCommerceError).message).toBe(
      'Commerce synchronization failed.',
    );
    expect(JSON.stringify(unexpected)).not.toContain(CONSUMER_SECRET);
  });
});

describe('WooCommerce worker webhook processing', () => {
  async function seedEvent(
    store: { organizationId: string; storeId: string },
    eventId: string,
    eventType: string,
    sourceObjectId: string,
    payloadJson: Record<string, unknown>,
  ): Promise<string> {
    const rows = await bundle.pool.query(
      `insert into webhook_events
        (organization_id, store_id, event_id, event_type, schema_version,
         source_object_id, occurred_at, status, attempts, payload_json)
       values ($1, $2, $3, $4, 'woocommerce-webhook-v1', $5, now(), 'queued', 0, $6::jsonb)
       returning id`,
      [
        store.organizationId,
        store.storeId,
        eventId,
        eventType,
        sourceObjectId,
        JSON.stringify(payloadJson),
      ],
    );
    return rows.rows[0].id as string;
  }

  function webhookDeps(
    fake: FakeWooClient,
    events: Array<Record<string, unknown>> = [],
  ): WebhookProcessorDeps {
    return {
      db: bundle.db,
      encryptionKey: KEY,
      createClient: () =>
        fake as unknown as ReturnType<WebhookProcessorDeps['createClient']>,
      allowInsecureLocalhost: false,
      onEvent: (event) => events.push(event),
    };
  }

  function webhookJob(
    store: { organizationId: string; storeId: string },
    eventRowId: string,
    eventId: string,
    eventType: string,
  ): Job<WebhookJobPayload> {
    return {
      id: `webhook-${eventId}`,
      data: {
        eventRowId,
        organizationId: store.organizationId,
        storeId: store.storeId,
        eventId,
        eventType,
      },
    } as Job<WebhookJobPayload>;
  }

  it('fetches authoritative objects for product variation and order events and handles deletes', async () => {
    const store = await seedWooStore({
      storeStatus: 'connected',
      connectionStatus: 'connected',
    });
    const fake = new FakeWooClient({
      products: [[variableProduct, draftProduct]],
      variations: { 102: [variations] },
      orders: [[order]],
      customers: [[customer]],
    });

    const productRowId = await seedEvent(
      store,
      'delivery-product-1',
      'woocommerce.product.updated',
      '102',
      {
        provider: 'woocommerce',
        topic: 'product.updated',
        resourceId: '102',
        kind: 'variation',
        parentId: 102,
      },
    );
    const productResult = await processWebhookJob(
      webhookJob(
        store,
        productRowId,
        'delivery-product-1',
        'woocommerce.product.updated',
      ),
      webhookDeps(fake),
    );
    expect(productResult.status).toBe('processed');
    expect(fake.calls).toEqual(
      expect.arrayContaining([
        { method: 'getProduct', args: [102] },
        { method: 'listProductVariations', args: [102, { page: 1, perPage: 100 }] },
      ]),
    );
    const productRows = await bundle.pool.query(
      `select external_id from products where store_id = $1 order by external_id`,
      [store.storeId],
    );
    expect(productRows.rows.map((r) => r.external_id)).toEqual(['102']);
    await bundle.pool.query(
      `insert into products
        (organization_id, store_id, external_id, sku, title, status, price_cents, currency)
       values ($1, $2, '103', 'MUG-1', 'Mug', 'active', 999, 'USD')`,
      [store.organizationId, store.storeId],
    );
    const variantRows = await bundle.pool.query(
      `select external_id from product_variants where store_id = $1 order by external_id`,
      [store.storeId],
    );
    expect(variantRows.rows.map((r) => r.external_id)).toEqual(['201', '202']);

    const orderRowId = await seedEvent(
      store,
      'delivery-order-1',
      'woocommerce.order.updated',
      '500',
      {
        provider: 'woocommerce',
        topic: 'order.updated',
        resourceId: '500',
      },
    );
    const orderResult = await processWebhookJob(
      webhookJob(
        store,
        orderRowId,
        'delivery-order-1',
        'woocommerce.order.updated',
      ),
      webhookDeps(fake),
    );
    expect(orderResult.status).toBe('processed');
    const orderRows = await bundle.pool.query(
      `select external_id, status, total_cents from orders where store_id = $1`,
      [store.storeId],
    );
    expect(orderRows.rows).toEqual([
      { external_id: '500', status: 'processing', total_cents: 4300 },
    ]);

    const eventState = await bundle.pool.query(
      `select event_id, status, attempts, last_error from webhook_events
       where store_id = $1 order by event_id`,
      [store.storeId],
    );
    expect(eventState.rows).toEqual([
      {
        event_id: 'delivery-order-1',
        status: 'processed',
        attempts: 1,
        last_error: null,
      },
      {
        event_id: 'delivery-product-1',
        status: 'processed',
        attempts: 1,
        last_error: null,
      },
    ]);
    const storedEvent = await bundle.pool.query(
      `select payload_json from webhook_events where store_id = $1
       and event_id = 'delivery-product-1'`,
      [store.storeId],
    );
    expect(storedEvent.rows[0].payload_json).toEqual({
      provider: 'woocommerce',
      topic: 'product.updated',
      resourceId: '102',
      kind: 'variation',
      parentId: 102,
    });

    const deleteRowId = await seedEvent(
      store,
      'delivery-product-delete',
      'woocommerce.product.deleted',
      '103',
      { provider: 'woocommerce', topic: 'product.deleted', resourceId: '103' },
    );
    const deleteResult = await processWebhookJob(
      webhookJob(
        store,
        deleteRowId,
        'delivery-product-delete',
        'woocommerce.product.deleted',
      ),
      webhookDeps(fake),
    );
    expect(deleteResult.status).toBe('processed');
    const remaining = await bundle.pool.query(
      `select external_id from products where store_id = $1 order by external_id`,
      [store.storeId],
    );
    expect(remaining.rows.map((r) => r.external_id)).toEqual(['102']);
  });

  it('marks failed webhook processing safely and keeps attempts for retries', async () => {
    const store = await seedWooStore({
      storeStatus: 'connected',
      connectionStatus: 'connected',
    });
    const fake = new FakeWooClient({
      failure: new WooCommerceError(
        'provider_unavailable',
        'WooCommerce is temporarily unavailable.',
        503,
      ),
    });
    const eventRowId = await seedEvent(
      store,
      'delivery-order-retry',
      'woocommerce.order.updated',
      '501',
      { provider: 'woocommerce', topic: 'order.updated', resourceId: '501' },
    );
    let caught: unknown;
    try {
      await processWebhookJob(
        webhookJob(
          store,
          eventRowId,
          'delivery-order-retry',
          'woocommerce.order.updated',
        ),
        webhookDeps(fake),
      );
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(WooCommerceError);
    expect((caught as WooCommerceError).message).toBe(
      'WooCommerce is temporarily unavailable.',
    );
    const eventState = await bundle.pool.query(
      `select status, attempts, last_error from webhook_events where id = $1`,
      [eventRowId],
    );
    expect(eventState.rows[0]).toEqual({
      status: 'failed',
      attempts: 1,
      last_error: 'WooCommerce is temporarily unavailable.',
    });
  });
});

describe('WooCommerce reconciliation scheduler', () => {
  it('recovers stalled runs and enqueues only due stores with credentials', async () => {
    const now = new Date('2026-12-17T12:00:00.000Z');
    const old = new Date('2026-12-17T11:00:00.000Z');
    const fresh = new Date('2026-12-17T11:55:00.000Z');
    const dueStore = await seedWooStore({
      storeStatus: 'connected',
      lastSyncedAt: old,
      updatedAt: old,
    });
    const staleStore = await seedWooStore({
      storeStatus: 'syncing',
      lastSyncedAt: old,
      updatedAt: old,
    });
    await seedWooStore({
      storeStatus: 'connected',
      lastSyncedAt: fresh,
      updatedAt: fresh,
    });
    await seedWooStore({
      storeStatus: 'disconnected',
      lastSyncedAt: old,
      updatedAt: old,
      withCredentials: false,
    });

    const staleRun = await bundle.pool.query(
      `insert into sync_runs
        (organization_id, store_id, sync_type, status, items_processed, started_at)
       values ($1, $2, 'incremental', 'running', 0, $3)
       returning id`,
      [staleStore.organizationId, staleStore.storeId, old.toISOString()],
    );
    const staleRunId = staleRun.rows[0].id as string;

    const enqueues: Array<{
      payload: { organizationId: string; storeId: string; syncType: string };
      options: { jobId: string };
    }> = [];
    const result = await runReconciliationTick({
      db: bundle.db,
      enqueue: async (payload, options) => {
        enqueues.push({ payload, options });
      },
      now: () => now,
      reconcileIntervalMs: 15 * 60 * 1000,
      staleRunMs: 30 * 60 * 1000,
    });

    expect(result).toEqual({
      staleRunsFailed: 1,
      staleStoresMarkedError: 1,
      eligibleStores: 2,
      enqueued: 2,
      enqueueFailed: 0,
    });

    const runState = await bundle.pool.query(
      `select status, error_code, error_message, completed_at
       from sync_runs where id = $1`,
      [staleRunId],
    );
    expect(runState.rows[0]).toMatchObject({
      status: 'failed',
      error_code: 'sync_stalled',
      error_message: 'Synchronization stopped responding.',
    });
    expect(runState.rows[0].completed_at).not.toBeNull();
    const staleState = await bundle.pool.query(
      `select status, last_error_message from stores where id = $1`,
      [staleStore.storeId],
    );
    expect(staleState.rows[0]).toEqual({
      status: 'error',
      last_error_message: 'Synchronization stopped responding.',
    });

    const bucket = Math.floor(now.getTime() / (15 * 60 * 1000));
    const byStore = new Map(enqueues.map((e) => [e.payload.storeId, e]));
    expect(byStore.size).toBe(2);
    for (const storeId of [dueStore.storeId, staleStore.storeId]) {
      expect(byStore.get(storeId)).toEqual({
        payload: {
          organizationId:
            storeId === dueStore.storeId
              ? dueStore.organizationId
              : staleStore.organizationId,
          storeId,
          syncType: 'incremental',
        },
        options: { jobId: `sync_reconcile_${storeId}_${bucket}` },
      });
    }
    expect(JSON.stringify(enqueues)).not.toContain(CONSUMER_SECRET);
  });
});
