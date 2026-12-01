// SPDX-License-Identifier: AGPL-3.0-or-later

export type DashboardPeriod = 'today' | '7d' | '30d' | 'mtd';
export const DASHBOARD_PERIODS: readonly DashboardPeriod[] = ['today', '7d', '30d', 'mtd'];

/**
 * `GET /dashboard?period=&branch_id=`. Wire types: `[MoneyString]` -> money strings (`"125000.0000"`),
 * `[QuantityString]` -> quantity strings, counters are JSON numbers, `*_pct` fields are plain decimal strings
 * (`"12.34"`, or `null` when the base is zero). Money is never converted to `number` except to plot a chart.
 */
export interface DashboardData {
  currency: string;
  period: DashboardPeriod;
  from: string;
  to: string;
  branch_id: string | null;
  kpis: { net_sales: string; sales_count: number; avg_ticket: string; units: string };
  comparison: { from: string; to: string; net_sales: string; net_sales_change_pct: string | null };
  sales_by_hour: { hour: number; sales_count: number; net_sales: string }[];
  top_products: { variant_id: string; name: string | null; units: string; net_sales: string }[];
  payment_mix: {
    method_id: string;
    method: string;
    amount: string;
    count: number;
    share_pct: string;
  }[];
  open_registers: {
    count: number;
    items: {
      register_id: string;
      register_name: string | null;
      branch_id: string;
      cashier_id: string;
      cashier_name: string | null;
      opened_at: string;
      status: string;
    }[];
  };
  active_stock_alerts: number;
  cash_differences_week: {
    from: string;
    sessions: number;
    surplus_total: string;
    shortage_total: string;
    net: string;
    out_of_tolerance_sessions: number;
  };
  /** Only present with `reports.margin.read`. */
  margin: { cost: string; gross_margin: string; margin_pct: string | null } | null;
  backup_overdue: boolean;
  last_backup_at: string | null;
  generated_at: string;
}
