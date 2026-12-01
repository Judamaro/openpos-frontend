// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { ReportFilters } from './report-models';
import {
  buildCashReportParams,
  buildReportParams,
  defaultRange,
  validateRange,
  validateReportFilters,
} from './report-query';

const base: ReportFilters = {
  from: '2026-11-01',
  to: '2026-11-30',
  groupBy: ['day'],
  metrics: ['sales_count', 'net'],
  branchId: null,
  basis: 'sale_date',
};

describe('report query', () => {
  it('builds business-day params (dates, not instants), comma lists and basis', () => {
    expect(buildReportParams({ ...base, groupBy: ['day', 'branch'], branchId: 'b1' })).toEqual({
      from: '2026-11-01',
      to: '2026-11-30',
      group_by: 'day,branch',
      metrics: 'sales_count,net',
      branch_id: 'b1',
      basis: 'sale_date',
    });
  });

  it('adds format, delimiter only for CSV and page_size only for PDF', () => {
    const csv = buildReportParams(base, { format: 'csv', delimiter: 'semicolon', pageSize: 'a4' });
    expect(csv['format']).toBe('csv');
    expect(csv['delimiter']).toBe('semicolon');
    expect(csv['page_size']).toBeUndefined();
    const pdf = buildReportParams(base, { format: 'pdf', delimiter: 'comma', pageSize: 'letter' });
    expect(pdf['page_size']).toBe('letter');
    expect(pdf['delimiter']).toBeUndefined();
  });

  it('cash report params drop false/empty values', () => {
    expect(
      buildCashReportParams({
        from: '2026-11-01',
        to: '2026-11-02',
        branchId: null,
        onlyOutOfTolerance: false,
      }),
    ).toEqual({
      from: '2026-11-01',
      to: '2026-11-02',
      branch_id: undefined,
      only_out_of_tolerance: undefined,
    });
    expect(
      buildCashReportParams({ from: 'a', to: 'b', branchId: 'x', onlyOutOfTolerance: true })[
        'only_out_of_tolerance'
      ],
    ).toBe(true);
  });

  it('defaults to the last 30 days ending today in the BUSINESS timezone', () => {
    // 2026-12-01 03:00 UTC is still 30 Nov in Bogota (UTC-5), already 1 Dec in UTC.
    const now = new Date('2026-12-01T03:00:00Z');
    expect(defaultRange('America/Bogota', now)).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(defaultRange('UTC', now)).toEqual({ from: '2026-11-02', to: '2026-12-01' });
  });

  it('accepts up to 366 days inclusive (DATE_RANGE_TOO_LARGE above)', () => {
    expect(validateRange('2026-01-01', '2026-12-31')).toBeNull(); // 365 days
    expect(validateRange('2024-01-01', '2024-12-31')).toBeNull(); // 366 days (leap year)
    expect(validateRange('2026-01-01', '2027-01-01')).toBeNull(); // 366 days: the limit
    expect(validateRange('2026-01-01', '2027-01-02')).toBe('rangeTooLarge'); // 367 days
  });

  it('rejects reversed and missing ranges', () => {
    expect(validateRange('2026-02-01', '2026-01-01')).toBe('rangeOrder');
    expect(validateRange('', '2026-01-01')).toBe('rangeRequired');
    expect(validateRange('2026-01-01', 'garbage')).toBe('rangeRequired');
  });

  it('flags too many dimensions, bad names and empty metrics', () => {
    expect(validateReportFilters('sales', { ...base, groupBy: ['day', 'branch', 'cashier'] })).toBe(
      'tooManyDimensions',
    );
    expect(validateReportFilters('sales', { ...base, groupBy: ['method'] })).toBe(
      'invalidDimension',
    );
    expect(
      validateReportFilters('payments', { ...base, groupBy: ['method'], metrics: ['amount'] }),
    ).toBeNull();
    expect(validateReportFilters('sales', { ...base, metrics: [] })).toBe('noMetrics');
    expect(validateReportFilters('sales', { ...base, metrics: ['amount'] })).toBe('invalidMetric');
    expect(validateReportFilters('sales', { ...base, to: '2026-10-01' })).toBe('rangeOrder');
    expect(validateReportFilters('sales', { ...base, from: '' })).toBe('rangeRequired');
    expect(validateReportFilters('sales', { ...base, groupBy: ['day', 'branch'] })).toBeNull();
  });
});
