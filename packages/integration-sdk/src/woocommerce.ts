import { createHmac, timingSafeEqual } from 'node:crypto';
import type {
  FinancialStatus,
  OrderStatus,
  ProductStatus,
} from '@aiem/types';

export type WooCommerceErrorCode =
  | 'invalid_credentials'
  | 'permission_denied'
  | 'invalid_request'
  | 'not_found'
  | 'rate_limited'
  | 'provider_unavailable'
  | 'network_error'
  | 'timeout'
  | 'invalid_response'
  | 'unknown';

const SAFE_MESSAGES: Record<WooCommerceErrorCode, string> = {
  invalid_credentials:
    'WooCommerce rejected the store credentials. Check the consumer key and secret.',
  permission_denied:
    'WooCommerce denied read access. Use a read key with products, orders, and customers permissions.',
  invalid_request: 'WooCommerce rejected the request.',
  not_found: 'The WooCommerce resource was not found.',
  rate_limited: 'WooCommerce rate limit reached. Try again later.',
  provider_unavailable: 'WooCommerce is temporarily unavailable.',
  network_error: 'Could not reach WooCommerce. Check the store URL and network.',
  timeout: 'The WooCommerce request timed out.',
  invalid_response: 'WooCommerce returned an unexpected response.',
  unknown: 'WooCommerce request failed.',
};

const RETRYABLE_CODES: ReadonlySet<WooCommerceErrorCode> = new Set([
  'rate_limited',
  'provider_unavailable',
  'network_error',
  'timeout',
]);

export class WooCommerceError extends Error {
  readonly code: WooCommerceErrorCode;
  readonly status?: number;
  readonly retryAfterMs?: number;

  constructor(code: WooCommerceErrorCode, message: string, status?: number, options?: { retryAfterMs?: number }) {
    super(message);
    this.name = 'WooCommerceError';
    this.code = code;
    this.status = status;
    this.retryAfterMs = options?.retryAfterMs;
  }
}

export interface WooProduct {
  id: number;
  name?: string;
  type?: string;
  status?: string;
  sku?: string;
  price?: string | number;
  regular_price?: string | number;
  sale_price?: string | number;
  stock_quantity?: number | null;
  stock_status?: string;
  manage_stock?: boolean;
  variations?: number[];
}

export interface WooVariation {
  id: number;
  sku?: string;
  price?: string | number;
  regular_price?: string | number;
  sale_price?: string | number;
  stock_quantity?: number | null;
  stock_status?: string;
  manage_stock?: boolean;
  attributes?: Array<{ name?: string; option?: string }>;
}

export interface WooCustomer {
  id: number;
  email?: string;
  first_name?: string;
  last_name?: string;
  username?: string;
  date_created_gmt?: string;
  date_modified_gmt?: string;
}

export interface WooOrderLineItem {
  id?: number;
  product_id?: number;
  variation_id?: number;
  name?: string;
  sku?: string;
  quantity?: number;
  price?: string | number;
  total?: string | number;
}

export interface WooOrder {
  id: number;
  number?: string;
  status?: string;
  currency?: string;
  total?: string | number;
  customer_id?: number;
  date_created_gmt?: string;
  date_created?: string;
  date_modified_gmt?: string;
  date_modified?: string;
  date_paid_gmt?: string;
  date_paid?: string;
  line_items?: WooOrderLineItem[];
}

export interface WooPage<T> {
  items: T[];
  page: number;
  totalPages: number;
  total: number | null;
}

export interface WooListParams {
  page?: number;
  perPage?: number;
  modifiedAfter?: Date | string;
}

export interface WooCommerceClientOptions {
  baseUrl: string;
  consumerKey: string;
  consumerSecret: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  retryBaseDelayMs?: number;
  maxRetryAfterMs?: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
  now?: () => number;
}

export interface MappedProduct {
  externalId: string;
  sku: string | null;
  title: string;
  status: ProductStatus;
  priceCents: number;
  currency: string;
  type: string;
  stockQuantity: number;
}

export interface MappedVariant {
  externalId: string;
  sku: string | null;
  title: string;
  priceCents: number;
  stockQuantity: number;
}

export interface MappedCustomer {
  externalId: string;
  email: string | null;
  firstName: string | null;
  lastName: string | null;
  currency: string;
}

export interface MappedOrderItem {
  externalProductId: string;
  externalVariantId: string;
  sku: string | null;
  title: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
}

export interface MappedOrder {
  externalId: string;
  orderNumber: string;
  status: OrderStatus;
  financialStatus: FinancialStatus;
  totalCents: number;
  currency: string;
  placedAt: Date;
  customerExternalId: string | null;
  items: MappedOrderItem[];
}

const DEFAULT_TIMEOUT_MS = 15_000;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_BASE_DELAY_MS = 300;
const DEFAULT_MAX_RETRY_AFTER_MS = 10_000;

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function buildWooCommerceBaseUrl(
  domain: string,
  options: { allowInsecureLocalhost?: boolean } = {},
): string {
  const normalized = domain.trim().toLowerCase();
  if (
    !normalized ||
    normalized.includes('/') ||
    normalized.includes('@') ||
    normalized.includes(':') ||
    normalized.includes('?') ||
    normalized.includes('#')
  ) {
    throw new WooCommerceError(
      'invalid_request',
      'Store domain is not valid for WooCommerce.',
    );
  }
  const isLocal =
    normalized === 'localhost' || normalized === '127.0.0.1';
  const scheme = isLocal && options.allowInsecureLocalhost ? 'http' : 'https';
  return `${scheme}://${normalized}`;
}

export function parseWooCommerceMoneyToCents(value: unknown): number {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.max(0, Math.round(value * 100)) : 0;
  }
  if (typeof value !== 'string') return 0;
  const cleaned = value.trim().replace(/,/g, '');
  if (!cleaned) return 0;
  const match = /^(-)?(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return 0;
  const whole = match[2]!;
  const fraction = (match[3] ?? '').padEnd(3, '0');
  let cents = Number(BigInt(whole) * 100n) + Number(fraction.slice(0, 2));
  if (Number(fraction[2]) >= 5) cents += 1;
  if (match[1]) cents = -cents;
  return Math.max(0, cents);
}

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength);
}

function cleanNullableText(value: unknown, maxLength: number): string | null {
  const cleaned = cleanText(value, maxLength);
  return cleaned ? cleaned : null;
}

function toNonNegativeInt(value: unknown): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, Math.trunc(parsed));
}

function parseWooDate(value: unknown): Date | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const hasZone = /(?:z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
  const date = new Date(hasZone ? trimmed : `${trimmed}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseRetryAfter(value: string | null, now: number): number | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.round(seconds * 1000);
  }
  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) return Math.max(0, date - now);
  return undefined;
}

function mapHttpError(status: number, retryAfterMs?: number): WooCommerceError {
  const options = retryAfterMs !== undefined ? { retryAfterMs } : undefined;
  if (status === 401) {
    return new WooCommerceError('invalid_credentials', SAFE_MESSAGES.invalid_credentials, status, options);
  }
  if (status === 403) {
    return new WooCommerceError('permission_denied', SAFE_MESSAGES.permission_denied, status, options);
  }
  if (status === 404) {
    return new WooCommerceError('not_found', SAFE_MESSAGES.not_found, status, options);
  }
  if (status === 408) {
    return new WooCommerceError('timeout', SAFE_MESSAGES.timeout, status, options);
  }
  if (status === 429) {
    return new WooCommerceError('rate_limited', SAFE_MESSAGES.rate_limited, status, options);
  }
  if (status >= 500) {
    return new WooCommerceError('provider_unavailable', SAFE_MESSAGES.provider_unavailable, status, options);
  }
  if (status === 400) {
    return new WooCommerceError('invalid_request', SAFE_MESSAGES.invalid_request, status, options);
  }
  return new WooCommerceError('unknown', SAFE_MESSAGES.unknown, status, options);
}

export class WooCommerceClient {
  private readonly baseUrl: string;
  private readonly authorization: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryBaseDelayMs: number;
  private readonly maxRetryAfterMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly random: () => number;
  private readonly now: () => number;

  constructor(options: WooCommerceClientOptions) {
    let parsed: URL;
    try {
      parsed = new URL(options.baseUrl);
    } catch {
      throw new WooCommerceError('invalid_request', 'WooCommerce store URL is invalid.');
    }
    if (
      (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') ||
      parsed.username ||
      parsed.password ||
      parsed.search ||
      parsed.hash
    ) {
      throw new WooCommerceError('invalid_request', 'WooCommerce store URL is invalid.');
    }
    const pathname = parsed.pathname.replace(/\/+$/, '');
    this.baseUrl = `${parsed.protocol}//${parsed.host}${pathname}`;
    this.authorization = `Basic ${Buffer.from(
      `${options.consumerKey}:${options.consumerSecret}`,
      'utf8',
    ).toString('base64')}`;
    this.fetchImpl = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retryBaseDelayMs = options.retryBaseDelayMs ?? DEFAULT_RETRY_BASE_DELAY_MS;
    this.maxRetryAfterMs = options.maxRetryAfterMs ?? DEFAULT_MAX_RETRY_AFTER_MS;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.random = options.random ?? Math.random;
    this.now = options.now ?? Date.now;
  }

  private buildUrl(pathname: string, query: Record<string, string | undefined>): string {
    const url = new URL(`${this.baseUrl}/wp-json/wc/v3${pathname}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') {
        url.searchParams.set(key, value);
      }
    }
    return url.toString();
  }

  private retryDelayMs(attempt: number, error: WooCommerceError): number | null {
    if (error.retryAfterMs !== undefined) {
      if (error.retryAfterMs > this.maxRetryAfterMs) return null;
      return Math.max(0, error.retryAfterMs);
    }
    return Math.round(
      this.retryBaseDelayMs * 2 ** attempt + this.random() * this.retryBaseDelayMs,
    );
  }

  private async requestOnce(
    url: string,
  ): Promise<{ data: unknown; headers: Headers }> {
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          Authorization: this.authorization,
        },
        signal: controller.signal,
        redirect: 'error',
      });
    } catch {
      clearTimeout(timer);
      throw new WooCommerceError(
        timedOut ? 'timeout' : 'network_error',
        timedOut ? SAFE_MESSAGES.timeout : SAFE_MESSAGES.network_error,
      );
    }
    clearTimeout(timer);

    let text = '';
    const responseTimer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      text = await response.text();
    } catch {
      throw new WooCommerceError('timeout', SAFE_MESSAGES.timeout);
    } finally {
      clearTimeout(responseTimer);
    }

    if (!response.ok) {
      const retryAfter = parseRetryAfter(
        response.headers.get('retry-after'),
        this.now(),
      );
      throw mapHttpError(response.status, retryAfter);
    }

    if (!text.trim()) {
      throw new WooCommerceError('invalid_response', SAFE_MESSAGES.invalid_response, response.status);
    }
    try {
      return { data: JSON.parse(text) as unknown, headers: response.headers };
    } catch {
      throw new WooCommerceError('invalid_response', SAFE_MESSAGES.invalid_response, response.status);
    }
  }

  private async requestJson<T>(
    pathname: string,
    query: Record<string, string | undefined> = {},
  ): Promise<{ data: T; headers: Headers }> {
    const url = this.buildUrl(pathname, query);
    for (let attempt = 0; ; attempt += 1) {
      try {
        const response = await this.requestOnce(url);
        return { data: response.data as T, headers: response.headers };
      } catch (error) {
        const providerError =
          error instanceof WooCommerceError
            ? error
            : new WooCommerceError('unknown', SAFE_MESSAGES.unknown);
        if (
          attempt >= this.maxRetries ||
          !RETRYABLE_CODES.has(providerError.code)
        ) {
          throw providerError;
        }
        const delay = this.retryDelayMs(attempt, providerError);
        if (delay === null) throw providerError;
        await this.sleep(delay);
      }
    }
  }

  private async listPaged<T>(
    pathname: string,
    params: WooListParams,
    fixedQuery: Record<string, string>,
  ): Promise<WooPage<T>> {
    const page = Math.max(1, Math.trunc(params.page ?? 1));
    const perPage = Math.max(1, Math.min(100, Math.trunc(params.perPage ?? 100)));
    const modifiedAfter =
      params.modifiedAfter instanceof Date
        ? params.modifiedAfter.toISOString()
        : params.modifiedAfter;
    const { data, headers } = await this.requestJson<unknown>(pathname, {
      page: String(page),
      per_page: String(perPage),
      ...(modifiedAfter ? { modified_after: modifiedAfter } : {}),
      ...fixedQuery,
    });
    if (!Array.isArray(data)) {
      throw new WooCommerceError('invalid_response', SAFE_MESSAGES.invalid_response);
    }
    const totalHeader = Number(headers.get('x-wp-total'));
    const totalPagesHeader = Number(headers.get('x-wp-totalpages'));
    const totalPages =
      Number.isFinite(totalPagesHeader) && totalPagesHeader > 0
        ? Math.trunc(totalPagesHeader)
        : data.length < perPage
          ? page
          : page + 1;
    return {
      items: data as T[],
      page,
      totalPages: Math.max(page, totalPages),
      total: Number.isFinite(totalHeader) ? totalHeader : null,
    };
  }

  async validateCredentials(): Promise<void> {
    for (const pathname of ['/products', '/orders', '/customers']) {
      const { data } = await this.requestJson<unknown>(pathname, {
        per_page: '1',
        _fields: 'id',
      });
      if (!Array.isArray(data)) {
        throw new WooCommerceError('invalid_response', SAFE_MESSAGES.invalid_response);
      }
    }
  }

  listProducts(params: WooListParams = {}): Promise<WooPage<WooProduct>> {
    return this.listPaged<WooProduct>('/products', params, {
      orderby: 'modified',
      order: 'asc',
    });
  }

  listProductVariations(
    productId: number,
    params: WooListParams = {},
  ): Promise<WooPage<WooVariation>> {
    return this.listPaged<WooVariation>(
      `/products/${encodeURIComponent(String(productId))}/variations`,
      params,
      { orderby: 'id', order: 'asc' },
    );
  }

  listOrders(params: WooListParams = {}): Promise<WooPage<WooOrder>> {
    return this.listPaged<WooOrder>('/orders', params, {
      status: 'any',
      orderby: 'modified',
      order: 'asc',
    });
  }

  listCustomers(params: WooListParams = {}): Promise<WooPage<WooCustomer>> {
    return this.listPaged<WooCustomer>('/customers', params, {
      orderby: 'id',
      order: 'asc',
    });
  }

  private async getResource<T>(pathname: string): Promise<T> {
    const { data } = await this.requestJson<unknown>(pathname);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new WooCommerceError('invalid_response', SAFE_MESSAGES.invalid_response);
    }
    return data as T;
  }

  getProduct(id: number): Promise<WooProduct> {
    return this.getResource<WooProduct>(`/products/${encodeURIComponent(String(id))}`);
  }

  getOrder(id: number): Promise<WooOrder> {
    return this.getResource<WooOrder>(`/orders/${encodeURIComponent(String(id))}`);
  }

  getCustomer(id: number): Promise<WooCustomer> {
    return this.getResource<WooCustomer>(`/customers/${encodeURIComponent(String(id))}`);
  }
}

export function mapWooProductStatus(status: unknown): ProductStatus {
  const value = typeof status === 'string' ? status.toLowerCase() : '';
  if (value === 'publish') return 'active';
  if (value === 'trash' || value === 'archived') return 'archived';
  return 'draft';
}

export function mapWooOrderStatus(status: unknown): OrderStatus {
  const value = typeof status === 'string' ? status.toLowerCase().replace(/^wc-/, '') : '';
  if (value === 'processing') return 'processing';
  if (value === 'completed') return 'completed';
  if (value === 'cancelled') return 'cancelled';
  if (value === 'refunded') return 'refunded';
  if (value === 'failed') return 'failed';
  return 'pending';
}

export function mapWooFinancialStatus(order: Partial<WooOrder>): FinancialStatus {
  const status = mapWooOrderStatus(order.status);
  if (status === 'refunded') return 'refunded';
  if (status === 'cancelled' || status === 'failed') return 'voided';
  if (
    order.date_paid_gmt ||
    order.date_paid ||
    status === 'processing' ||
    status === 'completed'
  ) {
    return 'paid';
  }
  return 'pending';
}

export function mapWooProduct(
  product: WooProduct,
  storeCurrency: string,
): MappedProduct {
  const currency = /^[A-Za-z]{3}$/.test(storeCurrency)
    ? storeCurrency.toUpperCase()
    : 'USD';
  const title = cleanText(product.name, 300) || `Product ${product.id}`;
  const priceValue =
    product.price !== undefined && product.price !== ''
      ? product.price
      : product.sale_price !== undefined && product.sale_price !== ''
        ? product.sale_price
        : product.regular_price;
  return {
    externalId: String(product.id),
    sku: cleanNullableText(product.sku, 120),
    title,
    status: mapWooProductStatus(product.status),
    priceCents: parseWooCommerceMoneyToCents(priceValue),
    currency,
    type: cleanText(product.type, 32).toLowerCase() || 'simple',
    stockQuantity: toNonNegativeInt(product.stock_quantity),
  };
}

export function mapWooVariation(
  product: MappedProduct,
  variation: WooVariation,
): MappedVariant {
  const attributes = Array.isArray(variation.attributes)
    ? variation.attributes
        .map((attribute) => cleanText(attribute.option, 80))
        .filter(Boolean)
    : [];
  const title =
    attributes.length > 0
      ? cleanText(`${product.title} - ${attributes.join(' / ')}`, 300)
      : product.title;
  const priceValue =
    variation.price !== undefined && variation.price !== ''
      ? variation.price
      : variation.sale_price !== undefined && variation.sale_price !== ''
        ? variation.sale_price
        : variation.regular_price;
  const stockQuantity =
    variation.stock_quantity !== undefined && variation.stock_quantity !== null
      ? toNonNegativeInt(variation.stock_quantity)
      : variation.stock_status === 'outofstock'
        ? 0
        : product.stockQuantity;
  return {
    externalId: String(variation.id),
    sku: cleanNullableText(variation.sku, 120),
    title,
    priceCents: parseWooCommerceMoneyToCents(priceValue),
    stockQuantity,
  };
}

export function mapWooCustomer(
  customer: WooCustomer,
  storeCurrency: string,
): MappedCustomer {
  const currency = /^[A-Za-z]{3}$/.test(storeCurrency)
    ? storeCurrency.toUpperCase()
    : 'USD';
  const email = cleanNullableText(customer.email, 320);
  return {
    externalId: String(customer.id),
    email: email ? email.toLowerCase() : null,
    firstName: cleanNullableText(customer.first_name, 120),
    lastName: cleanNullableText(customer.last_name, 120),
    currency,
  };
}

export function mapWooOrder(
  order: WooOrder,
  storeCurrency: string,
): MappedOrder {
  const currencyValue =
    typeof order.currency === 'string' && /^[A-Za-z]{3}$/.test(order.currency)
      ? order.currency.toUpperCase()
      : /^[A-Za-z]{3}$/.test(storeCurrency)
        ? storeCurrency.toUpperCase()
        : 'USD';
  const items: MappedOrderItem[] = [];
  for (const line of Array.isArray(order.line_items) ? order.line_items : []) {
    const quantity = toNonNegativeInt(line.quantity);
    if (quantity <= 0) continue;
    const productId = toNonNegativeInt(line.product_id);
    const variationId = toNonNegativeInt(line.variation_id);
    const unitPriceCents = parseWooCommerceMoneyToCents(line.price);
    const totalCents =
      line.total !== undefined && line.total !== ''
        ? parseWooCommerceMoneyToCents(line.total)
        : unitPriceCents * quantity;
    items.push({
      externalProductId: String(productId),
      externalVariantId: String(variationId > 0 ? variationId : productId),
      sku: cleanNullableText(line.sku, 120),
      title: cleanText(line.name, 300) || `Item ${line.id ?? productId}`,
      quantity,
      unitPriceCents,
      totalCents,
    });
  }
  const placedAt =
    parseWooDate(order.date_created_gmt) ??
    parseWooDate(order.date_created) ??
    new Date(0);
  const customerId = toNonNegativeInt(order.customer_id);
  return {
    externalId: String(order.id),
    orderNumber: cleanText(order.number ?? String(order.id), 60) || String(order.id),
    status: mapWooOrderStatus(order.status),
    financialStatus: mapWooFinancialStatus(order),
    totalCents: parseWooCommerceMoneyToCents(order.total),
    currency: currencyValue,
    placedAt,
    customerExternalId: customerId > 0 ? String(customerId) : null,
    items,
  };
}

export function signWooCommerceWebhookPayload(payload: string, secret: string): string {
  return createHmac('sha256', secret).update(payload).digest('base64');
}

export function verifyWooCommerceWebhookSignature(options: {
  payload: string;
  signature: string;
  secret: string;
}): boolean {
  const expected = signWooCommerceWebhookPayload(options.payload, options.secret);
  const expectedBuf = Buffer.from(expected, 'utf8');
  const providedBuf = Buffer.from(options.signature, 'utf8');
  if (expectedBuf.length !== providedBuf.length) return false;
  return timingSafeEqual(expectedBuf, providedBuf);
}

export { asRecord };
