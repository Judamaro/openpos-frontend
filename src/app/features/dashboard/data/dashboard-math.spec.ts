// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { hasSales, hourSeries, mixSeries, netSalesChange, plotValue } from './dashboard-math';
import { DashboardData } from './dashboard.models';

// Shape of a real GET /dashboard answer: money as strings with 4 decimals, counters as numbers.
const wire = JSON.parse(`{
  "currency": "COP", "period": "today", "from": "2026-12-01", "to": "2026-12-01", "branch_id": null,
  "kpis": { "net_sales": "125000.0000", "sales_count": 3, "avg_ticket": "41666.6667", "units": "7.500" },
  "comparison": { "from": "2026-11-24", "to": "2026-11-24", "net_sales": "100000.0000", "net_sales_change_pct": "25.00" },
  "sales_by_hour": [
    { "hour": 9, "sales_count": 1, "net_sales": "20000.5000" },
    { "hour": 14, "sales_count": 2, "net_sales": "104999.5000" }
  ],
  "top_products": [{ "variant_id": "v1", "name": "Café", "units": "2.000", "net_sales": "9000.0000" }],
  "payment_mix": [
    { "method_id": "m1", "method": "Efectivo", "amount": "100000.0000", "count": 2, "share_pct": "80.00" },
    { "method_id": "m2", "method": "Tarjeta", "amount": "25000.0000", "count": 1, "share_pct": "20.00" }
  ],
  "open_registers": { "count": 0, "items": [] }, "active_stock_alerts": 2,
  "cash_differences_week": { "from": "2026-11-30", "sessions": 0, "surplus_total": "0.0000", "shortage_total": "0.0000", "net": "0.0000", "out_of_tolerance_sessions": 0 },
  "margin": null, "backup_overdue": false, "last_backup_at": null, "generated_at": "2026-12-01T15:00:00Z"
}`) as DashboardData;

describe('dashboard money parsing', () => {
  it('parses money/quantity strings only for plotting', () => {
    expect(plotValue('125000.0000')).toBe(125000);
    expect(plotValue('20000.5000')).toBe(20000.5);
    expect(plotValue('-3.2500')).toBe(-3.25);
    expect(plotValue('')).toBe(0);
    expect(plotValue(null)).toBe(0);
    expect(plotValue('abc')).toBe(0);
  });

  it('fills 24 hourly buckets and keeps hours without sales at zero', () => {
    const s = hourSeries(wire.sales_by_hour);
    expect(s.labels).toHaveLength(24);
    expect(s.labels[0]).toBe('00');
    expect(s.labels[23]).toBe('23');
    expect(s.net[9]).toBe(20000.5);
    expect(s.net[14]).toBe(104999.5);
    expect(s.count[14]).toBe(2);
    expect(s.net[0]).toBe(0);
    expect(
      hourSeries([{ hour: 30, sales_count: 1, net_sales: '5.0000' }]).net.every((n) => n === 0),
    ).toBe(true);
  });

  it('builds the payment mix series in the backend order', () => {
    expect(mixSeries(wire.payment_mix)).toEqual({
      labels: ['Efectivo', 'Tarjeta'],
      amounts: [100000, 25000],
    });
  });

  it('reads the comparison percentage (string) with its trend; null means no base', () => {
    expect(netSalesChange(wire)).toEqual({ trend: 'up', pct: '25.00' });
    const down = { comparison: { ...wire.comparison, net_sales_change_pct: '-12.5' } };
    expect(netSalesChange(down)).toEqual({ trend: 'down', pct: '12.50' });
    expect(
      netSalesChange({ comparison: { ...wire.comparison, net_sales_change_pct: '0.00' } }).trend,
    ).toBe('flat');
    expect(
      netSalesChange({ comparison: { ...wire.comparison, net_sales_change_pct: null } }),
    ).toEqual({
      trend: 'none',
      pct: null,
    });
  });

  it('detects an empty day', () => {
    expect(hasSales(wire)).toBe(true);
    expect(hasSales({ ...wire, kpis: { ...wire.kpis, sales_count: 0 } })).toBe(false);
  });
});
