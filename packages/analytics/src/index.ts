export interface KpiSummary {
  grossRevenueCents: number;
  orderCount: number;
  averageOrderValueCents: number;
}

export function calculateKpiSummary(
  orderTotalsCents: number[],
): KpiSummary {
  const orderCount = orderTotalsCents.length;
  const grossRevenueCents = orderTotalsCents.reduce((sum, n) => sum + n, 0);
  const averageOrderValueCents =
    orderCount > 0 ? Math.round(grossRevenueCents / orderCount) : 0;

  return {
    grossRevenueCents,
    orderCount,
    averageOrderValueCents,
  };
}

export interface OrderStatusCounts {
  total: number;
  completed: number;
  processing: number;
  pending: number;
  cancelled: number;
  failed: number;
  refunded: number;
}

export function calculateOrderStatusCounts(
  orderStatuses: string[],
): OrderStatusCounts {
  const counts = {
    total: orderStatuses.length,
    completed: 0,
    processing: 0,
    pending: 0,
    cancelled: 0,
    failed: 0,
    refunded: 0,
  };

  for (const status of orderStatuses) {
    switch (status) {
      case 'completed':
        counts.completed += 1;
        break;
      case 'processing':
        counts.processing += 1;
        break;
      case 'pending':
        counts.pending += 1;
        break;
      case 'cancelled':
        counts.cancelled += 1;
        break;
      case 'failed':
        counts.failed += 1;
        break;
      case 'refunded':
        counts.refunded += 1;
        break;
    }
  }

  return counts;
}

export interface RevenueSummary {
  grossRevenueCents: number;
  netRevenueCents: number;
  refundCents: number;
  discountCents: number;
  orderCount: number;
  averageOrderValueCents: number;
}

export function calculateRevenueSummary(
  orderTotalsCents: number[],
  orderRefundCents: number[],
  orderDiscountCents: number[],
): RevenueSummary {
  const grossRevenueCents = orderTotalsCents.reduce(
    (sum, n) => sum + n,
    0,
  );
  const refundCents = orderRefundCents.reduce((sum, n) => sum + n, 0);
  const discountCents = orderDiscountCents.reduce((sum, n) => sum + n, 0);
  const orderCount = orderTotalsCents.length;
  const netRevenueCents = grossRevenueCents - refundCents - discountCents;
  const averageOrderValueCents =
    orderCount > 0 ? Math.round(grossRevenueCents / orderCount) : 0;

  return {
    grossRevenueCents,
    netRevenueCents,
    refundCents,
    discountCents,
    orderCount,
    averageOrderValueCents,
  };
}

export function estimateDaysOfStockRemaining(
  availableUnits: number,
  dailySalesVelocity: number,
): number | null {
  if (availableUnits <= 0) return 0;
  if (dailySalesVelocity <= 0) return null;
  return Math.round((availableUnits / dailySalesVelocity) * 10) / 10;
}

export interface CustomerMetrics {
  totalCustomers: number;
  newCustomers: number;
  returningCustomers: number;
  averageSpendingCents: number;
}

export function calculateCustomerMetrics(
  customerOrderCounts: number[],
  customerSpendingCents: number[],
): CustomerMetrics {
  const totalCustomers = customerOrderCounts.length;
  const newCustomers = customerOrderCounts.filter((c) => c === 1).length;
  const returningCustomers = totalCustomers - newCustomers;
  const totalSpending = customerSpendingCents.reduce(
    (sum, n) => sum + n,
    0,
  );
  const averageSpendingCents =
    totalCustomers > 0 ? Math.round(totalSpending / totalCustomers) : 0;

  return {
    totalCustomers,
    newCustomers,
    returningCustomers,
    averageSpendingCents,
  };
}

export interface ProductPerformance {
  productId: string;
  sku: string | null;
  title: string;
  quantitySold: number;
  revenueCents: number;
}

export function rankProductsByRevenue(
  products: ProductPerformance[],
): ProductPerformance[] {
  return [...products].sort(
    (a, b) => b.revenueCents - a.revenueCents,
  );
}

export function rankProductsByQuantity(
  products: ProductPerformance[],
): ProductPerformance[] {
  return [...products].sort(
    (a, b) => b.quantitySold - a.quantitySold,
  );
}

export interface RepeatPurchaseRate {
  repeatPurchaseRate: number;
  customersWithMultipleOrders: number;
  totalCustomers: number;
}

export function calculateRepeatPurchaseRate(
  customerOrderCounts: number[],
): RepeatPurchaseRate {
  const totalCustomers = customerOrderCounts.length;
  const customersWithMultipleOrders = customerOrderCounts.filter(
    (c) => c >= 2,
  ).length;

  let repeatPurchaseRate: number = 0;
  if (totalCustomers > 0) {
    repeatPurchaseRate = Math.round(
      (customersWithMultipleOrders / totalCustomers) * 100,
    ) / 100;
  }

  return {
    repeatPurchaseRate,
    customersWithMultipleOrders,
    totalCustomers,
  };
}

export interface SalesComparison {
  currentPeriod: number;
  previousPeriod: number;
  percentageChange: number;
  isGrowth: boolean;
}

export function calculateSalesComparison(
  currentRevenue: number,
  previousRevenue: number,
): SalesComparison {
  let percentageChange: number = 0;
  let isGrowth: boolean = false;

  if (previousRevenue > 0) {
    percentageChange = Math.round(
      ((currentRevenue - previousRevenue) / previousRevenue) * 100,
    );
    isGrowth = currentRevenue > previousRevenue;
  } else if (currentRevenue > 0 && previousRevenue === 0) {
    percentageChange = 100;
    isGrowth = true;
  } else if (currentRevenue === 0 && previousRevenue === 0) {
    percentageChange = 0;
    isGrowth = false;
  } else if (previousRevenue === 0 && currentRevenue === 0) {
    percentageChange = 0;
    isGrowth = false;
  }

  // Calculate percentage change safely
  let pc: number = 0;
  if (previousRevenue > 0) {
    pc = Math.round(((currentRevenue - previousRevenue) / previousRevenue) * 100);
  } else if (currentRevenue > 0 && previousRevenue === 0) {
    pc = 100;
  } else if (currentRevenue === 0 && previousRevenue === 0) {
    pc = 0;
  }

  return {
    currentPeriod: currentRevenue,
    previousPeriod: previousRevenue,
    percentageChange: pc,
    isGrowth: currentRevenue > previousRevenue,
  };
}

export interface DataFreshness {
  latestOrderAt: string | null;
  latestInventoryAt: string | null;
  latestCustomerAt: string | null;
}

export function computeDataFreshness(
  latestOrderAt: Date | null,
  latestInventoryAt: Date | null,
  latestCustomerAt: Date | null,
): DataFreshness {
  const format = (date: Date | null): string | null =>
    date ? date.toISOString() : null;

  return {
    latestOrderAt: format(latestOrderAt),
    latestInventoryAt: format(latestInventoryAt),
    latestCustomerAt: format(latestCustomerAt),
  };
}