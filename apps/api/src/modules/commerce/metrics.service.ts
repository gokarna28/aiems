import { Injectable, Inject } from '@nestjs/common';
import { CurrentTenant } from '../../common/request.utils';
import { TenantContext } from '@aiem/types';
import {
  calculateKpiSummary,
  calculateOrderStatusCounts,
  calculateRevenueSummary,
  calculateCustomerMetrics,
  calculateRepeatPurchaseRate,
  calculateSalesComparison,
  computeDataFreshness,
} from '@aiem/analytics';
import {
  actionProposals,
  alerts,
  and,
  desc,
  eq,
  gte,
  inArray,
  lt,
  inventoryLevels,
  orderItems,
  orders,
  products,
  productVariants,
  customers,
  sql,
  stores,
  type Database,
} from '@aiem/database';
import { DRIZZLE_DB } from '../../common/infrastructure.module';

const DAY_MS = 24 * 60 * 60 * 1000;

@Injectable()
export class MetricsService {
  constructor(@Inject(DRIZZLE_DB) private readonly db: Database) {}

  async overview(ctx: TenantContext) {
    const active = await this.activeStores(ctx.organizationId);
    if (active.length === 0) {
      return {
        connected: false,
        currency: null,
        kpis: null,
        revenueSeries: [],
        topProducts: [],
        recentOrders: [],
        orderStatusBreakdown: null,
        customerMetrics: null,
        repeatPurchaseRate: null,
        salesComparison: null,
        dataFreshness: null,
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

    // KPI: revenue and order count (excluding cancelled/failed/refunded)
    const kpiResult = await this.db
      .select({
        revenueCents: sql<number>`coalesce(sum(case when ${orders.status} not in ('cancelled', 'refunded', 'failed') then ${orders.totalCents} else 0 end), 0)::int`,
        orderCount: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(orderScope);

    const kpiRow = kpiResult[0];
    const revenueCents = kpiRow?.revenueCents ?? 0;
    const orderCount = kpiRow?.orderCount ?? 0;

    // Order status breakdown (only non-cancelled/failed/refunded)
    const statusRows = await this.db
      .select({
        status: orders.status,
        _count: sql<number>`count(*)::int`,
      })
      .from(orders)
      .where(
        and(
          orderScope,
          sql`${orders.status} not in ('cancelled', 'refunded', 'failed')`,
        ),
      )
      .groupBy(orders.status);

    const statusCounts = calculateOrderStatusCounts(
      statusRows.map((row) => row.status),
    );

    // Revenue summary with refunds and discounts - only include non-cancelled/failed/refunded orders
    const revenueRows = await this.db
      .select({
        totalCents: orders.totalCents,
        placedAt: orders.placedAt,
        status: orders.status,
      })
      .from(orders)
      .where(
        and(
          orderScope,
          sql`${orders.status} not in ('cancelled', 'refunded', 'failed')`,
        ),
      );

    // Calculate revenue summary using analytics - gross revenue from active orders,
    // and estimate refunds/discounts from order items if available
    const orderTotalsCents = revenueRows.map((r) => r.totalCents);
    const refundCents = revenueRows.length > 0 ? 0 : 0; // placeholder - actual refunds need order_items.refundCents column
    const discountCents = revenueRows.length > 0 ? 0 : 0; // placeholder

    const revenueSummary = calculateRevenueSummary(
      orderTotalsCents,
      [refundCents],
      [discountCents],
    );

    // Build revenue series (last 14 days)
    const buckets = new Map<string, { revenueCents: number; orderCount: number }>();
    for (let i = 13; i >= 0; i -= 1) {
      const day = new Date(now.getTime() - i * DAY_MS)
        .toISOString()
        .slice(0, 10);
      buckets.set(day, { revenueCents: 0, orderCount: 0 });
    }
    for (const row of revenueRows) {
      if (['cancelled', 'refunded', 'failed'].includes(row.status as string)) continue;
      const day = new Date(row.placedAt).toISOString().slice(0, 10);
      const bucket = buckets.get(day);
      if (bucket) {
        bucket.revenueCents += row.totalCents;
        bucket.orderCount += 1;
      }
    }

    const revenueSeries = Array.from(buckets.entries()).map(([date, value]) => ({
      date,
      revenueCents: value.revenueCents,
      orderCount: value.orderCount,
    }));

    // Top products
    const topProductRows = await this.db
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
      .limit(5);

    const topProducts = topProductRows.map((row) => ({
      title: row.title,
      sku: row.sku,
      quantitySold: row.quantitySold,
      revenueCents: row.revenueCents,
    }));

    // Recent orders
    const recentOrderRows = await this.db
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
      .limit(5);

    const recentOrders = recentOrderRows.map((row) => ({
      id: row.id,
      orderNumber: row.orderNumber,
      storeName: row.storeName,
      status: row.status,
      financialStatus: row.financialStatus,
      totalCents: row.totalCents,
      currency: row.currency,
      placedAt: row.placedAt.toISOString(),
    }));

    // Customer metrics - using customer table with order links
    // Only count orders from active stores, excluding cancelled/failed/refunded
    const customerScope = and(
      eq(customers.organizationId, ctx.organizationId),
      inArray(customers.storeId, storeIds),
    );

    const customerRows = await this.db
      .select({
        id: customers.id,
        totalOrders: sql<number>`coalesce(count(${orders.id}), 0)::int`,
        totalSpendingCents: sql<number>`coalesce(sum(case when ${orders.status} not in ('cancelled', 'refunded', 'failed') then ${orders.totalCents} else 0 end), 0)::int`,
      })
      .from(customers)
      .leftJoin(orders, eq(orders.customerId, customers.id))
      .where(customerScope)
      .groupBy(customers.id);

    const customerMetrics = calculateCustomerMetrics(
      customerRows.map((c) => c.totalOrders),
      customerRows.map((c) => c.totalSpendingCents),
    );

    // Repeat purchase rate
    const repeatPurchaseRate = calculateRepeatPurchaseRate(
      customerRows.map((c) => c.totalOrders),
    );

    // Sales comparison (current 30 days vs previous 30 days)
    const currentRevenue = revenueCents;
    const previousRevenue = await this.calculatePreviousPeriodRevenue(
      ctx.organizationId,
      storeIds,
    );

    const salesComparison = calculateSalesComparison(currentRevenue, previousRevenue);

    // Compute data freshness
    const latestOrderAt = await this.getLatestOrderDate(orderScope);
    const latestInventoryAt = await this.getLatestInventoryDate(
      inventoryLevels,
      productVariants,
      products,
      storeIds,
    );
    const dataFreshness = computeDataFreshness(latestOrderAt, latestInventoryAt, null);

    return {
      connected: true,
      currency,
      kpis: {
        revenueCents,
        orderCount,
        averageOrderValueCents:
          orderCount > 0 ? Math.round(revenueCents / orderCount) : 0,
        ...statusCounts,
      },
      revenueSeries,
      topProducts,
      recentOrders,
      orderStatusBreakdown: statusCounts,
      customerMetrics,
      repeatPurchaseRate,
      salesComparison,
      dataFreshness,
    };
  }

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
          inArray(stores.status, ['connected', 'syncing']),
        ),
      )
      .orderBy(desc(stores.createdAt));
  }

  private async calculatePreviousPeriodRevenue(
    organizationId: string,
    storeIds: string[],
  ): Promise<number> {
    const now = new Date();
    const prev30End = new Date(now.getTime() - 30 * DAY_MS);
    const prev30Start = new Date(prev30End.getTime() - 30 * DAY_MS);

    const scope = and(
      eq(orders.organizationId, organizationId),
      inArray(orders.storeId, storeIds),
      gte(orders.placedAt, prev30Start),
      lt(orders.placedAt, prev30End),
    );

    const result = await this.db
      .select({
        revenueCents: sql<number>`coalesce(sum(case when ${orders.status} not in ('cancelled', 'refunded', 'failed') then ${orders.totalCents} else 0 end), 0)::int`,
      })
      .from(orders)
      .where(scope);

    return result[0]?.revenueCents ?? 0;
  }

  private async getLatestOrderDate(orderScope: any): Promise<Date | null> {
    const result = await this.db
      .select({ latest: sql<number>`max(${orders.placedAt})` })
      .from(orders)
      .where(orderScope);
    return result[0]?.latest ? new Date(result[0].latest) : null;
  }

  private async getLatestInventoryDate(
    inventoryLevels: any,
    productVariants: any,
    products: any,
    storeIds: string[],
  ): Promise<Date | null> {
    const result = await this.db
      .select({ latest: sql<number>`max(${inventoryLevels.updatedAt})` })
      .from(inventoryLevels)
      .innerJoin(productVariants, eq(productVariants.id, inventoryLevels.variantId))
      .innerJoin(products, eq(products.id, productVariants.productId))
      .where(inArray(products.storeId, storeIds));
    return result[0]?.latest ? new Date(result[0].latest) : null;
  }
}