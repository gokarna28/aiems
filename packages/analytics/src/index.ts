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

export function estimateDaysOfStockRemaining(
  availableUnits: number,
  dailySalesVelocity: number,
): number | null {
  if (availableUnits <= 0) return 0;
  if (dailySalesVelocity <= 0) return null;
  return Math.round((availableUnits / dailySalesVelocity) * 10) / 10;
}
