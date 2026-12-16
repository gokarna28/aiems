import { ConflictException, Inject, Injectable } from '@nestjs/common';
import {
  actionProposals,
  alerts,
  and,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  inventoryLevels,
  orderItems,
  orders,
  or,
  productVariants,
  products,
  sql,
  stores,
  type Database,
} from '@aiem/database';
import type { OrderStatus, TenantContext } from '@aiem/types';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

const ACTIVE_STORE_STATUSES = ['connected', 'syncing'] as const;
const LOW_STOCK_THRESHOLD = 5;
const DAY_MS = 24 * 60 * 60 * 1000;
const EXCLUDED_ORDER_STATUSES = ['cancelled', 'refunded', 'failed'];

export interface CommerceKpis {
  revenueCents: number;
  orderCount: number;
  averageOrderValueCents: number;
  unitsSold: number;
  lowStockCount: number;
  openAlertsCount: number;
  pendingApprovalsCount: number;
}

export interface CommerceOverview {
  connected: boolean;
  currency: string | null;
  kpis: CommerceKpis | null;
  revenueSeries: Array<{
    date: string;
    revenueCents: number;
    orderCount: number;
  }>;
  topProducts: Array<{
    title: string;
    sku: string | null;
    quantitySold: number;
    revenueCents: number;
  }>;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    storeName: string;
    status: string;
    financialStatus: string;
    totalCents: number;
    currency: string;
    placedAt: string;
  }>;
}

@Injectable()
export class CommerceService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  private async activeStores(organizationId: string) {
    return this.db
      .select({
        id: stores.id,
        name: stores.name,
        domain: stores.domain,
        platform: stores.platform,
        currency: stores.currency,
        status: stores.status,
      })
      .from(stores)
      .where(
        and(
          eq(stores.organizationId, organizationId),
          inArray(stores.status, [...ACTIVE_STORE_STATUSES]),
        ),
      )
      .orderBy(desc(stores.createdAt));
  }

  private async requireActiveStores(ctx: TenantContext) {
    const active = await this.activeStores(ctx.organizationId);
    if (active.length === 0) {
      throw new ConflictException('Connect a store first to view this data.');
    }
    return active;
  }

  async overview(ctx: TenantContext): Promise<CommerceOverview> {
    const active = await this.activeStores(ctx.organizationId);
    if (active.length === 0) {
      return {
        connected: false,
        currency: null,
        kpis: null,
        revenueSeries: [],
        topProducts: [],
        recentOrders: [],
      };
    }

    const storeIds = active.map((store) => store.id);
    const currency = active[0]!.currency;
    const now = new Date();
    const since30 = new Date(now.getTime() - 30 * DAY_MS);
    const seriesStart = new Date(now.getTime() - 13 * DAY_MS);

    const orderScope = and(
      eq(orders.organizationId, ctx.organizationId),
      inArray(orders.storeId, storeIds),
      gte(orders.placedAt, since30),
    );

    const [
      kpiRows,
      unitsRows,
      lowStockRows,
      alertCountRows,
      approvalCountRows,
      seriesRows,
      topProductRows,
      recentOrderRows,
    ] = await Promise.all([
      this.db
        .select({
          revenueCents: sql<number>`coalesce(sum(case when ${orders.status} not in ('cancelled', 'refunded', 'failed') then ${orders.totalCents} else 0 end), 0)::int`,
          orderCount: sql<number>`count(*)::int`,
        })
        .from(orders)
        .where(orderScope),
      this.db
        .select({
          unitsSold: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(
          and(
            orderScope,
            sql`${orders.status} not in ('cancelled', 'refunded', 'failed')`,
          ),
        ),
      this.db
        .select({
          productId: products.id,
          stock: sql<number>`coalesce(sum(${inventoryLevels.availableQty}), 0)::int`,
        })
        .from(products)
        .innerJoin(productVariants, eq(productVariants.productId, products.id))
        .innerJoin(
          inventoryLevels,
          eq(inventoryLevels.variantId, productVariants.id),
        )
        .where(
          and(
            eq(products.organizationId, ctx.organizationId),
            inArray(products.storeId, storeIds),
            eq(products.status, 'active'),
          ),
        )
        .groupBy(products.id)
        .having(
          sql`coalesce(sum(${inventoryLevels.availableQty}), 0) <= ${LOW_STOCK_THRESHOLD}`,
        ),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(alerts)
        .where(
          and(
            eq(alerts.organizationId, ctx.organizationId),
            inArray(alerts.storeId, storeIds),
            eq(alerts.status, 'open'),
          ),
        ),
      this.db
        .select({ count: sql<number>`count(*)::int` })
        .from(actionProposals)
        .where(
          and(
            eq(actionProposals.organizationId, ctx.organizationId),
            inArray(actionProposals.storeId, storeIds),
            eq(actionProposals.status, 'pending'),
          ),
        ),
      this.db
        .select({
          totalCents: orders.totalCents,
          placedAt: orders.placedAt,
          status: orders.status,
        })
        .from(orders)
        .where(
          and(
            eq(orders.organizationId, ctx.organizationId),
            inArray(orders.storeId, storeIds),
            gte(orders.placedAt, seriesStart),
          ),
        ),
      this.db
        .select({
          title: orderItems.title,
          sku: orderItems.sku,
          quantitySold: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
          revenueCents: sql<number>`coalesce(sum(${orderItems.totalCents}), 0)::int`,
        })
        .from(orderItems)
        .innerJoin(orders, eq(orderItems.orderId, orders.id))
        .where(
          and(
            orderScope,
            sql`${orders.status} not in ('cancelled', 'refunded', 'failed')`,
          ),
        )
        .groupBy(orderItems.title, orderItems.sku)
        .orderBy(sql`sum(${orderItems.quantity}) desc`)
        .limit(5),
      this.db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          storeName: stores.name,
          status: orders.status,
          financialStatus: orders.financialStatus,
          totalCents: orders.totalCents,
          currency: orders.currency,
          placedAt: orders.placedAt,
        })
        .from(orders)
        .innerJoin(stores, eq(orders.storeId, stores.id))
        .where(
          and(
            eq(orders.organizationId, ctx.organizationId),
            inArray(orders.storeId, storeIds),
          ),
        )
        .orderBy(desc(orders.placedAt))
        .limit(5),
    ]);

    const kpiRow = kpiRows[0];
    const revenueCents = kpiRow?.revenueCents ?? 0;
    const orderCount = kpiRow?.orderCount ?? 0;

    const buckets = new Map<
      string,
      { revenueCents: number; orderCount: number }
    >();
    for (let i = 13; i >= 0; i -= 1) {
      const day = new Date(now.getTime() - i * DAY_MS)
        .toISOString()
        .slice(0, 10);
      buckets.set(day, { revenueCents: 0, orderCount: 0 });
    }
    for (const row of seriesRows) {
      if (EXCLUDED_ORDER_STATUSES.includes(row.status)) continue;
      const day = row.placedAt.toISOString().slice(0, 10);
      const bucket = buckets.get(day);
      if (bucket) {
        bucket.revenueCents += row.totalCents;
        bucket.orderCount += 1;
      }
    }

    return {
      connected: true,
      currency,
      kpis: {
        revenueCents,
        orderCount,
        averageOrderValueCents:
          orderCount > 0 ? Math.round(revenueCents / orderCount) : 0,
        unitsSold: unitsRows[0]?.unitsSold ?? 0,
        lowStockCount: lowStockRows.length,
        openAlertsCount: alertCountRows[0]?.count ?? 0,
        pendingApprovalsCount: approvalCountRows[0]?.count ?? 0,
      },
      revenueSeries: Array.from(buckets.entries()).map(([date, value]) => ({
        date,
        ...value,
      })),
      topProducts: topProductRows,
      recentOrders: recentOrderRows.map((row) => ({
        ...row,
        placedAt: row.placedAt.toISOString(),
      })),
    };
  }

  async listProducts(
    ctx: TenantContext,
    params: { search?: string; storeId?: string; page: number; pageSize: number },
  ) {
    const active = await this.requireActiveStores(ctx);
    const storeIds = active
      .map((store) => store.id)
      .filter((id) => !params.storeId || id === params.storeId);

    if (storeIds.length === 0) {
      throw new ConflictException('This store is not connected.');
    }

    const conditions = [
      eq(products.organizationId, ctx.organizationId),
      inArray(products.storeId, storeIds),
    ];
    if (params.search) {
      const term = `%${params.search}%`;
      conditions.push(or(ilike(products.title, term), ilike(products.sku, term))!);
    }
    const where = and(...conditions);

    const [countRows, rows] = await Promise.all([
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(products)
        .where(where),
      this.db
        .select({
          id: products.id,
          title: products.title,
          sku: products.sku,
          status: products.status,
          priceCents: products.priceCents,
          currency: products.currency,
          updatedAt: products.updatedAt,
          storeId: products.storeId,
          storeName: stores.name,
        })
        .from(products)
        .innerJoin(stores, eq(products.storeId, stores.id))
        .where(where)
        .orderBy(desc(products.updatedAt))
        .limit(params.pageSize)
        .offset((params.page - 1) * params.pageSize),
    ]);

    const productIds = rows.map((row) => row.id);
    const stockRows =
      productIds.length > 0
        ? await this.db
            .select({
              productId: productVariants.productId,
              stock: sql<number>`coalesce(sum(${inventoryLevels.availableQty}), 0)::int`,
            })
            .from(productVariants)
            .leftJoin(
              inventoryLevels,
              eq(inventoryLevels.variantId, productVariants.id),
            )
            .where(inArray(productVariants.productId, productIds))
            .groupBy(productVariants.productId)
        : [];
    const stockByProduct = new Map(
      stockRows.map((row) => [row.productId, row.stock]),
    );

    const total = countRows[0]?.total ?? 0;
    return {
      items: rows.map((row) => ({
        ...row,
        updatedAt: row.updatedAt.toISOString(),
        stock: stockByProduct.has(row.id) ? stockByProduct.get(row.id)! : null,
      })),
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    };
  }

  async listOrders(
    ctx: TenantContext,
    params: {
      search?: string;
      status?: string;
      storeId?: string;
      page: number;
      pageSize: number;
    },
  ) {
    const active = await this.requireActiveStores(ctx);
    const storeIds = active
      .map((store) => store.id)
      .filter((id) => !params.storeId || id === params.storeId);

    if (storeIds.length === 0) {
      throw new ConflictException('This store is not connected.');
    }

    const conditions = [
      eq(orders.organizationId, ctx.organizationId),
      inArray(orders.storeId, storeIds),
    ];
    if (params.search) {
      conditions.push(ilike(orders.orderNumber, `%${params.search}%`));
    }
    if (params.status) {
      conditions.push(eq(orders.status, params.status as OrderStatus));
    }
    const where = and(...conditions);

    const [countRows, rows] = await Promise.all([
      this.db
        .select({ total: sql<number>`count(*)::int` })
        .from(orders)
        .where(where),
      this.db
        .select({
          id: orders.id,
          orderNumber: orders.orderNumber,
          storeId: orders.storeId,
          storeName: stores.name,
          status: orders.status,
          financialStatus: orders.financialStatus,
          totalCents: orders.totalCents,
          currency: orders.currency,
          placedAt: orders.placedAt,
        })
        .from(orders)
        .innerJoin(stores, eq(orders.storeId, stores.id))
        .where(where)
        .orderBy(desc(orders.placedAt))
        .limit(params.pageSize)
        .offset((params.page - 1) * params.pageSize),
    ]);

    const orderIds = rows.map((row) => row.id);
    const itemRows =
      orderIds.length > 0
        ? await this.db
            .select({
              orderId: orderItems.orderId,
              itemCount: sql<number>`count(*)::int`,
              units: sql<number>`coalesce(sum(${orderItems.quantity}), 0)::int`,
            })
            .from(orderItems)
            .where(inArray(orderItems.orderId, orderIds))
            .groupBy(orderItems.orderId)
        : [];
    const itemsByOrder = new Map(
      itemRows.map((row) => [row.orderId, row]),
    );

    const total = countRows[0]?.total ?? 0;
    return {
      items: rows.map((row) => ({
        ...row,
        placedAt: row.placedAt.toISOString(),
        itemCount: itemsByOrder.get(row.id)?.itemCount ?? 0,
        units: itemsByOrder.get(row.id)?.units ?? 0,
      })),
      total,
      page: params.page,
      pageSize: params.pageSize,
      totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
    };
  }

  async listAlerts(ctx: TenantContext) {
    const active = await this.requireActiveStores(ctx);
    const storeIds = active.map((store) => store.id);

    const rows = await this.db
      .select({
        id: alerts.id,
        type: alerts.type,
        severity: alerts.severity,
        status: alerts.status,
        title: alerts.title,
        description: alerts.description,
        evidenceJson: alerts.evidenceJson,
        createdAt: alerts.createdAt,
        resolvedAt: alerts.resolvedAt,
        storeId: alerts.storeId,
        storeName: stores.name,
      })
      .from(alerts)
      .innerJoin(stores, eq(alerts.storeId, stores.id))
      .where(
        and(
          eq(alerts.organizationId, ctx.organizationId),
          inArray(alerts.storeId, storeIds),
        ),
      )
      .orderBy(desc(alerts.createdAt))
      .limit(100);

    return {
      items: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        resolvedAt: row.resolvedAt?.toISOString() ?? null,
      })),
    };
  }

  async listApprovals(ctx: TenantContext) {
    const active = await this.requireActiveStores(ctx);
    const storeIds = active.map((store) => store.id);

    const rows = await this.db
      .select({
        id: actionProposals.id,
        actionType: actionProposals.actionType,
        payloadJson: actionProposals.payloadJson,
        status: actionProposals.status,
        proposedByType: actionProposals.proposedByType,
        approvedAt: actionProposals.approvedAt,
        executedAt: actionProposals.executedAt,
        errorMessage: actionProposals.errorMessage,
        createdAt: actionProposals.createdAt,
        storeId: actionProposals.storeId,
        storeName: stores.name,
      })
      .from(actionProposals)
      .innerJoin(stores, eq(actionProposals.storeId, stores.id))
      .where(
        and(
          eq(actionProposals.organizationId, ctx.organizationId),
          inArray(actionProposals.storeId, storeIds),
        ),
      )
      .orderBy(desc(actionProposals.createdAt))
      .limit(100);

    return {
      items: rows.map((row) => ({
        ...row,
        createdAt: row.createdAt.toISOString(),
        approvedAt: row.approvedAt?.toISOString() ?? null,
        executedAt: row.executedAt?.toISOString() ?? null,
      })),
    };
  }
}
