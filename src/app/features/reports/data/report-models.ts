// SPDX-License-Identifier: AGPL-3.0-or-later

export type ReportKind = 'sales' | 'payments';
export type ReportBasis = 'sale_date' | 'accounting_date';
export type ExportFormat = 'csv' | 'pdf';
export type CsvDelimiter = 'comma' | 'semicolon' | 'tab' | 'pipe';
export type PdfPageSize = 'a4' | 'letter';

/** Backend limits (ReportCatalog): at most 2 dimensions, ranges up to 366 days. */
export const MAX_DIMENSIONS = 2;
export const MAX_RANGE_DAYS = 366;

export const DIMENSIONS: Record<ReportKind, readonly string[]> = {
  sales: ['day', 'week', 'month', 'branch', 'register', 'cashier', 'category', 'variant'],
  payments: ['day', 'week', 'month', 'branch', 'register', 'cashier', 'method'],
};
export const METRICS: Record<ReportKind, readonly string[]> = {
  sales: [
    'sales_count',
    'units',
    'gross',
    'discounts',
    'net',
    'tax',
    'total',
    'avg_ticket',
    'voids_count',
    'voids_amount',
  ],
  payments: ['amount', 'count', 'refunded_amount'],
};
export const DEFAULT_DIMENSIONS: Record<ReportKind, readonly string[]> = {
  sales: ['day'],
  payments: ['method'],
};
export const DEFAULT_METRICS: Record<ReportKind, readonly string[]> = {
  sales: ['sales_count', 'net', 'total'],
  payments: ['amount', 'count'],
};

/** Dimensions that come with a `<dim>_name` label, and the ones that are calendar dates. */
export const ENTITY_DIMENSIONS: readonly string[] = [
  'branch',
  'register',
  'cashier',
  'category',
  'variant',
  'method',
];
export const DATE_DIMENSIONS: readonly string[] = ['day', 'week', 'month'];

export type MetricKind = 'count' | 'quantity' | 'money';
export const metricKind = (metric: string): MetricKind =>
  metric === 'sales_count' || metric === 'voids_count' || metric === 'count'
    ? 'count'
    : metric === 'units'
      ? 'quantity'
      : 'money';

export interface ReportFilters {
  /** Calendar days (`YYYY-MM-DD`) in the business timezone. */
  from: string;
  to: string;
  groupBy: readonly string[];
  metrics: readonly string[];
  branchId: string | null;
  basis: ReportBasis;
}

/**
 * `GET /reports/sales|payments` as JSON. Money and quantities are strings (4 and 3 decimals, `[MoneyString]` /
 * `[QuantityString]`), counters are JSON numbers. Dimension values are strings; entities add `<dim>_name`.
 */
export interface ReportResult {
  currency: string;
  from: string;
  to: string;
  basis: ReportBasis;
  group_by: string[];
  metrics: string[];
  data: Record<string, string | number | null>[];
  totals: Record<string, string | number | null>;
}

export interface CashReportFilters {
  from: string;
  to: string;
  branchId: string | null;
  onlyOutOfTolerance: boolean;
}

export interface CashDifferenceRow {
  session_id: string;
  number: number;
  register_id: string;
  register_name: string | null;
  branch_id: string;
  branch_name: string | null;
  opened_by: string;
  opened_by_name: string | null;
  opened_at: string;
  closed_at: string | null;
  expected_cash: string;
  counted_cash: string;
  cash_difference: string;
  tolerance: string;
  out_of_tolerance: boolean;
  approved_by: string | null;
  approved_by_name: string | null;
  note: string | null;
}

export interface CashDifferencesSummary {
  sessions: number;
  surplus_total: string;
  shortage_total: string;
  net: string;
  out_of_tolerance_sessions: number;
}

export interface CashDifferencesReport {
  currency: string;
  from: string;
  to: string;
  data: CashDifferenceRow[];
  summary: CashDifferencesSummary;
}

export interface CashierDifferenceRow {
  user_id: string;
  name: string | null;
  sessions: number;
  surplus_total: string;
  shortage_total: string;
  net: string;
  out_of_tolerance_sessions: number;
  authorized_voids: number;
}

export interface CashDifferencesByCashierReport {
  currency: string;
  from: string;
  to: string;
  data: CashierDifferenceRow[];
}
