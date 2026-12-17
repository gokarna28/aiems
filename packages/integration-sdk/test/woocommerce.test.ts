import { describe, expect, it, vi } from 'vitest';
import {
  WooCommerceClient,
  WooCommerceError,
  buildWooCommerceBaseUrl,
  mapWooCustomer,
  mapWooOrder,
  mapWooProduct,
  mapWooVariation,
  parseWooCommerceMoneyToCents,
  signWooCommerceWebhookPayload,
  verifyWooCommerceWebhookSignature,
} from '../src/index.js';

function jsonResponse(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

describe('WooCommerce client', () => {
  it('builds safe base URLs and rejects malformed domains', () => {
    expect(buildWooCommerceBaseUrl('shop.example.com')).toBe('https://shop.example.com');
    expect(
      buildWooCommerceBaseUrl('localhost', { allowInsecureLocalhost: true }),
    ).toBe('http://localhost');
    expect(() => buildWooCommerceBaseUrl('https://evil.example')).toThrow(WooCommerceError);
    expect(() => buildWooCommerceBaseUrl('shop.example.com:8443')).toThrow(WooCommerceError);
    expect(() => buildWooCommerceBaseUrl('user@shop.example.com')).toThrow(WooCommerceError);
  });

  it('validates credentials with Basic auth and never places keys in the URL', async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      jsonResponse([{ id: 1 }]),
    );
    const client = new WooCommerceClient({
      baseUrl: 'https://shop.example.com',
      consumerKey: 'ck_test_key_1234',
      consumerSecret: 'cs_test_secret_5678',
      fetch: fetchMock as unknown as typeof fetch,
    });

    await client.validateCredentials();

    expect(fetchMock).toHaveBeenCalledTimes(3);
    for (const [url, init] of fetchMock.mock.calls) {
      const urlString = String(url);
      expect(urlString.startsWith('https://shop.example.com/wp-json/wc/v3/')).toBe(true);
      expect(urlString).not.toContain('ck_test_key_1234');
      expect(urlString).not.toContain('cs_test_secret_5678');
      const headers = (init as RequestInit).headers as Record<string, string>;
      expect(headers.Authorization).toBe(
        `Basic ${Buffer.from('ck_test_key_1234:cs_test_secret_5678').toString('base64')}`,
      );
      expect((init as RequestInit).redirect).toBe('error');
    }
  });

  it('maps auth failures to a safe error without response text or credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse(
        { message: 'Sorry, you cannot list resources. ck_test_key_1234' },
        401,
      ),
    );
    const client = new WooCommerceClient({
      baseUrl: 'https://shop.example.com',
      consumerKey: 'ck_test_key_1234',
      consumerSecret: 'cs_test_secret_5678',
      fetch: fetchMock as unknown as typeof fetch,
      maxRetries: 0,
    });

    await expect(client.validateCredentials()).rejects.toMatchObject({
      name: 'WooCommerceError',
      code: 'invalid_credentials',
      status: 401,
      message:
        'WooCommerce rejected the store credentials. Check the consumer key and secret.',
    });
    const error = await client.validateCredentials().catch((err: unknown) => err);
    expect(JSON.stringify(error)).not.toContain('ck_test_key_1234');
    expect(JSON.stringify(error)).not.toContain('cs_test_secret_5678');
  });

  it('paginates with page, per_page, modified_after, and response headers', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse([{ id: 10, name: 'Hat' }], 200, {
        'x-wp-total': '35',
        'x-wp-totalpages': '2',
      }),
    );
    const client = new WooCommerceClient({
      baseUrl: 'https://shop.example.com',
      consumerKey: 'ck_test_key_1234',
      consumerSecret: 'cs_test_secret_5678',
      fetch: fetchMock as unknown as typeof fetch,
    });

    const page = await client.listProducts({
      page: 2,
      perPage: 20,
      modifiedAfter: new Date('2026-12-16T10:00:00.000Z'),
    });

    expect(page).toEqual({
      items: [{ id: 10, name: 'Hat' }],
      page: 2,
      totalPages: 2,
      total: 35,
    });
    const url = new URL(String(fetchMock.mock.calls[0]![0]));
    expect(url.pathname).toBe('/wp-json/wc/v3/products');
    expect(url.searchParams.get('page')).toBe('2');
    expect(url.searchParams.get('per_page')).toBe('20');
    expect(url.searchParams.get('modified_after')).toBe('2026-12-16T10:00:00.000Z');
    expect(url.searchParams.get('orderby')).toBe('modified');
    expect(url.searchParams.get('order')).toBe('asc');
  });

  it('retries rate-limited requests with Retry-After and safe backoff', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({ message: 'slow down' }, 429, { 'retry-after': '1' }),
      )
      .mockResolvedValueOnce(jsonResponse([{ id: 1 }]));
    const sleep = vi.fn().mockResolvedValue(undefined);
    const client = new WooCommerceClient({
      baseUrl: 'https://shop.example.com',
      consumerKey: 'ck_test_key_1234',
      consumerSecret: 'cs_test_secret_5678',
      fetch: fetchMock as unknown as typeof fetch,
      sleep,
      maxRetryAfterMs: 5000,
    });

    const page = await client.listOrders();
    expect(page.items).toEqual([{ id: 1 }]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(1000);
  });

  it('does not expose network errors or credentials', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('connect ECONNREFUSED secret'));
    const client = new WooCommerceClient({
      baseUrl: 'https://shop.example.com',
      consumerKey: 'ck_test_key_1234',
      consumerSecret: 'cs_test_secret_5678',
      fetch: fetchMock as unknown as typeof fetch,
      maxRetries: 0,
    });
    await expect(client.getOrder(55)).rejects.toMatchObject({
      code: 'network_error',
      message: 'Could not reach WooCommerce. Check the store URL and network.',
    });
  });
});

describe('WooCommerce normalization', () => {
  it('parses money to integer cents without float drift', () => {
    expect(parseWooCommerceMoneyToCents('19.99')).toBe(1999);
    expect(parseWooCommerceMoneyToCents('1000')).toBe(100000);
    expect(parseWooCommerceMoneyToCents('12.345')).toBe(1235);
    expect(parseWooCommerceMoneyToCents('0')).toBe(0);
    expect(parseWooCommerceMoneyToCents('bad')).toBe(0);
  });

  it('maps product, variant, customer, and order fields', () => {
    const product = mapWooProduct(
      {
        id: 101,
        name: '  T-Shirt\n',
        type: 'variable',
        status: 'publish',
        sku: 'TS-1',
        price: '25.50',
        stock_quantity: 7,
      },
      'usd',
    );
    expect(product).toEqual({
      externalId: '101',
      sku: 'TS-1',
      title: 'T-Shirt',
      status: 'active',
      priceCents: 2550,
      currency: 'USD',
      type: 'variable',
      stockQuantity: 7,
    });

    const variant = mapWooVariation(product, {
      id: 202,
      sku: 'TS-1-L',
      price: '27.00',
      stock_quantity: 3,
      attributes: [{ name: 'Size', option: 'L' }],
    });
    expect(variant).toMatchObject({
      externalId: '202',
      sku: 'TS-1-L',
      title: 'T-Shirt - L',
      priceCents: 2700,
      stockQuantity: 3,
    });

    const customer = mapWooCustomer(
      {
        id: 9,
        email: 'Buyer@Example.com',
        first_name: 'Ada',
        last_name: 'Lovelace',
      },
      'usd',
    );
    expect(customer).toEqual({
      externalId: '9',
      email: 'buyer@example.com',
      firstName: 'Ada',
      lastName: 'Lovelace',
      currency: 'USD',
    });

    const order = mapWooOrder(
      {
        id: 500,
        number: '500',
        status: 'processing',
        currency: 'EUR',
        total: '49.98',
        customer_id: 9,
        date_created_gmt: '2026-12-15T08:30:00',
        date_paid_gmt: '2026-12-15T08:31:00',
        line_items: [
          {
            id: 1,
            product_id: 101,
            variation_id: 202,
            name: 'T-Shirt',
            sku: 'TS-1-L',
            quantity: 2,
            price: '24.99',
            total: '49.98',
          },
        ],
      },
      'USD',
    );
    expect(order).toMatchObject({
      externalId: '500',
      orderNumber: '500',
      status: 'processing',
      financialStatus: 'paid',
      totalCents: 4998,
      currency: 'EUR',
      customerExternalId: '9',
      placedAt: new Date('2026-12-15T08:30:00.000Z'),
      items: [
        {
          externalProductId: '101',
          externalVariantId: '202',
          sku: 'TS-1-L',
          title: 'T-Shirt',
          quantity: 2,
          unitPriceCents: 2499,
          totalCents: 4998,
        },
      ],
    });
  });

  it('maps WooCommerce statuses into normalized statuses', () => {
    expect(mapWooOrder({ id: 1, status: 'refunded', total: '0' }, 'USD').financialStatus).toBe('refunded');
    expect(mapWooOrder({ id: 1, status: 'on-hold', total: '0' }, 'USD').status).toBe('pending');
    expect(mapWooOrder({ id: 1, status: 'failed', total: '0' }, 'USD').financialStatus).toBe('voided');
    expect(mapWooProduct({ id: 1, status: 'draft', type: 'simple' }, 'USD').status).toBe('draft');
    expect(mapWooProduct({ id: 1, status: 'publish', type: 'simple' }, 'USD').status).toBe('active');
  });

  it('signs and verifies WooCommerce webhook signatures', () => {
    const payload = JSON.stringify({ id: 42, status: 'processing' });
    const secret = 'whsec_test_secret';
    const signature = signWooCommerceWebhookPayload(payload, secret);
    expect(
      verifyWooCommerceWebhookSignature({ payload, signature, secret }),
    ).toBe(true);
    expect(
      verifyWooCommerceWebhookSignature({
        payload,
        signature,
        secret: 'wrong',
      }),
    ).toBe(false);
  });
});
