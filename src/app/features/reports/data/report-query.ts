// SPDX-License-Identifier: AGPL-3.0-or-later
import { QueryValue } from '@core/api/api-client';
import { addDaysIso, dayInZone, inclusiveDays } from '@shared/util/zoned-time';
import {
  CashReportFilters,
  CsvDelimiter,
  DIMENSIONS,
  ExportFormat,
  MAX_DIMENSIONS,
  MAX_RANGE_DAYS,
  METRICS,
  PdfPageSize,
  ReportFilters,
  ReportKind,
} from './report-models';

/** Client-side mirror of the backend validation; the keys are `reports.errors.*` i18n keys. */
export type RangeError = 'rangeRequired' | 'rangeOrder' | 'rangeTooLarge';
export type ReportFilterError =
  RangeError | 'tooManyDimensions' | 'invalidDimension' | 'noMetrics' | 'invalidMetric';

/** `from`/`to` are calendar days: required, `from <= to`, at most 366 days inclusive (DATE_RANGE_TOO_LARGE). */
export function validateRange(from: string, to: string): RangeError | null {
  const days = from && to ? inclusiveDays(from, to) : null;
  if (days === null) return 'rangeRequired';
  if (days < 1) return 'rangeOrder';
  if (days > MAX_RANGE_DAYS) return 'rangeTooLarge';
  return null;
}

export function validateReportFilters(
  kind: ReportKind,
  f: ReportFilters,
): ReportFilterError | null {
  const range = validateRange(f.from, f.to);
  if (range) return range;
  if (f.groupBy.length > MAX_DIMENSIONS) return 'tooManyDimensions';
  if (f.groupBy.some((d) => !DIMENSIONS[kind].includes(d))) return 'invalidDimension';
  if (f.metrics.length === 0) return 'noMetrics';
  if (f.metrics.some((m) => !METRICS[kind].includes(m))) return 'invalidMetric';
  return null;
}

/** Default window: the last 30 days ending today in the business timezone (the backend default). */
export function defaultRange(
  timeZone: string,
  now: Date = new Date(),
): { from: string; to: string } {
  const to = dayInZone(timeZone, now);
  return { from: addDaysIso(to, -29) ?? to, to };
}

export interface ExportChoice {
  format: ExportFormat;
  delimiter?: CsvDelimiter;
  pageSize?: PdfPageSize;
}

/**
 * Query string of `GET /reports/sales|payments`: `from`/`to` (business-timezone days, NOT instants), `group_by` and
 * `metrics` (comma separated), `branch_id`, `basis`; `format`, `delimiter` (CSV) and `page_size` (PDF) for exports.
 */
export function buildReportParams(
  f: ReportFilters,
  exportAs?: ExportChoice,
): Record<string, QueryValue> {
  return {
    from: f.from,
    to: f.to,
    group_by: f.groupBy.join(',') || undefined,
    metrics: f.metrics.join(',') || undefined,
    branch_id: f.branchId ?? undefined,
    basis: f.basis,
    ...exportParams(exportAs),
  };
}

/** Query string of `GET /reports/cash-differences[/by-cashier]`. */
export function buildCashReportParams(
  f: CashReportFilters,
  exportAs?: ExportChoice,
): Record<string, QueryValue> {
  return {
    from: f.from,
    to: f.to,
    branch_id: f.branchId ?? undefined,
    only_out_of_tolerance: f.onlyOutOfTolerance ? true : undefined,
    ...exportParams(exportAs),
  };
}

function exportParams(e?: ExportChoice): Record<string, QueryValue> {
  if (!e) return {};
  return {
    format: e.format,
    delimiter: e.format === 'csv' ? e.delimiter : undefined,
    page_size: e.format === 'pdf' ? e.pageSize : undefined,
  };
}
