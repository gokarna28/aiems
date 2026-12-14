import { describe, expect, it } from 'vitest';
import {
  calculateKpiSummary,
  estimateDaysOfStockRemaining,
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
});
