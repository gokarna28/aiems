import { describe, expect, it } from 'vitest';
import {
  calculateKpiSummary,
  estimateDaysOfStockRemaining,
  calculateOrderStatusCounts,
  calculateRevenueSummary,
  estimateDaysOfStockRemaining as estimateDays,
  calculateCustomerMetrics,
  rankProductsByRevenue,
  rankProductsByQuantity,
  calculateRepeatPurchaseRate,
  calculateSalesComparison,
  computeDataFreshness,
} from '../src/index.js';

describe('@aiem/analytics', () => {
  it('computes deterministic KPI summary', () => {
    expect(calculateKpiSummary([1000, 2500, 2500])).toEqual({
      grossRevenueCents: 6000,
      orderCount: 3,
      averageOrderValueCents: 2000,
    });
    expect(calculateKpiSummary([])).toEqual({
      grossRevenueCents: 0,
      orderCount: 0,
      averageOrderValueCents: 0,
    });
  });

  it('estimates days of stock remaining safely', () => {
    expect(estimateDaysOfStockRemaining(25, 2.5)).toBe(10);
    expect(estimateDaysOfStockRemaining(10, 0)).toBeNull();
    expect(estimateDaysOfStockRemaining(0, 5)).toBe(0);
  });

  it('computes order status counts', () => {
    expect(calculateOrderStatusCounts(['completed', 'processing', 'cancelled'])).toEqual({
      total: 3,
      completed: 1,
      processing: 1,
      pending: 0,
      cancelled: 1,
      failed: 0,
      refunded: 0,
    });
    expect(calculateOrderStatusCounts([])).toEqual({
      total: 0,
      completed: 0,
      processing: 0,
      pending: 0,
      cancelled: 0,
      failed: 0,
      refunded: 0,
    });
  });

  it('computes revenue summary', () => {
    expect(calculateRevenueSummary(
      [1000, 2500, 2500],
      [0, 500, 0],
      [100, 0, 200],
    )).toEqual({
      grossRevenueCents: 6000,
      netRevenueCents: 5200,
      refundCents: 500,
      discountCents: 300,
      orderCount: 3,
      averageOrderValueCents: 2000,
    });
  });

  it('computes customer metrics', () => {
    expect(calculateCustomerMetrics(
      [1, 2, 1, 3],
      [1000, 2500, 500, 3000],
    )).toEqual({
      totalCustomers: 4,
      newCustomers: 2,
      returningCustomers: 2,
      averageSpendingCents: Math.round(7000 / 4),
    });
  });

  it('ranks products by revenue', () => {
    const products = [
      { productId: 'p1', sku: 'SKU1', title: 'A', quantitySold: 5, revenueCents: 5000 },
      { productId: 'p2', sku: 'SKU2', title: 'B', quantitySold: 3, revenueCents: 3000 },
      { productId: 'p3', sku: 'SKU3', title: 'C', quantitySold: 10, revenueCents: 1000 },
    ];
    const ranked = rankProductsByRevenue(products);
    expect(ranked[0]!.revenueCents).toBe(5000);
    expect(ranked[1]!.revenueCents).toBe(3000);
    expect(ranked[2]!.revenueCents).toBe(1000);
  });

  it('ranks products by quantity', () => {
    const products = [
      { productId: 'p1', sku: 'SKU1', title: 'A', quantitySold: 5, revenueCents: 5000 },
      { productId: 'p2', sku: 'SKU2', title: 'B', quantitySold: 3, revenueCents: 3000 },
      { productId: 'p3', sku: 'SKU3', title: 'C', quantitySold: 10, revenueCents: 1000 },
    ];
    const ranked = rankProductsByQuantity(products);
    expect(ranked[0]!.quantitySold).toBe(10);
    expect(ranked[1]!.quantitySold).toBe(5);
    expect(ranked[2]!.quantitySold).toBe(3);
  });

  it('calculates repeat purchase rate', () => {
    expect(calculateRepeatPurchaseRate([1, 2, 1, 3])).toEqual({
      repeatPurchaseRate: 0.5,
      customersWithMultipleOrders: 2,
      totalCustomers: 4,
    });
    expect(calculateRepeatPurchaseRate([1, 1, 1])).toEqual({
      repeatPurchaseRate: 0,
      customersWithMultipleOrders: 0,
      totalCustomers: 3,
    });
  });

  it('calculates sales comparison', () => {
    expect(calculateSalesComparison(5000, 4000)).toEqual({
      currentPeriod: 5000,
      previousPeriod: 4000,
      percentageChange: 25,
      isGrowth: true,
    });
    expect(calculateSalesComparison(3000, 5000)).toEqual({
      currentPeriod: 3000,
      previousPeriod: 5000,
      percentageChange: -40,
      isGrowth: false,
    });
    expect(calculateSalesComparison(1000, 0)).toEqual({
      currentPeriod: 1000,
      previousPeriod: 0,
      percentageChange: 100,
      isGrowth: true,
    });
    expect(calculateSalesComparison(0, 0)).toEqual({
      currentPeriod: 0,
      previousPeriod: 0,
      percentageChange: 0,
      isGrowth: false,
    });
  });

  it('computes data freshness', () => {
    const now = new Date();
    expect(computeDataFreshness(now, now, now)).toEqual({
      latestOrderAt: now.toISOString(),
      latestInventoryAt: now.toISOString(),
      latestCustomerAt: now.toISOString(),
    });
    expect(computeDataFreshness(null, null, null)).toEqual({
      latestOrderAt: null,
      latestInventoryAt: null,
      latestCustomerAt: null,
    });
  });
});