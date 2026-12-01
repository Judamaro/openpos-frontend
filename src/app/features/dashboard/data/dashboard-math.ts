// SPDX-License-Identifier: AGPL-3.0-or-later
import { parseDecimal } from '@shared/util/decimal';
import { DashboardData } from './dashboard.models';

/** A money/quantity string as a `number`, ONLY for plotting. Invalid input plots as 0. */
export const plotValue = (v: string | null | undefined): number => parseDecimal(v)?.toNumber() ?? 0;

export type Trend = 'up' | 'down' | 'flat' | 'none';

export interface Change {
  trend: Trend;
  /** Absolute percentage with 2 decimals (`"12.34"`), null when the backend has no base to compare with. */
  pct: string | null;
}

/** Reads `comparison.net_sales_change_pct` (`"12.34"`, `"-5.00"` or null). */
export function netSalesChange(d: Pick<DashboardData, 'comparison'>): Change {
  const big = parseDecimal(d.comparison.net_sales_change_pct);
  if (!big) return { trend: 'none', pct: null };
  const trend: Trend = big.gt(0) ? 'up' : big.lt(0) ? 'down' : 'flat';
  return { trend, pct: big.abs().toFixed(2) };
}

export interface HourSeries {
  labels: string[];
  net: number[];
  count: number[];
}

/** 24 buckets (`00`..`23`, business timezone); hours without sales are 0. */
export function hourSeries(rows: DashboardData['sales_by_hour']): HourSeries {
  const net = Array<number>(24).fill(0);
  const count = Array<number>(24).fill(0);
  for (const r of rows) {
    if (r.hour >= 0 && r.hour < 24) {
      net[r.hour] = plotValue(r.net_sales);
      count[r.hour] = r.sales_count;
    }
  }
  return { labels: net.map((_, h) => String(h).padStart(2, '0')), net, count };
}

export interface MixSeries {
  labels: string[];
  amounts: number[];
}

export function mixSeries(rows: DashboardData['payment_mix']): MixSeries {
  return { labels: rows.map((r) => r.method), amounts: rows.map((r) => plotValue(r.amount)) };
}

/** Whether the day had any sale at all (to show an empty state instead of flat charts). */
export const hasSales = (d: DashboardData): boolean => d.kpis.sales_count > 0;
