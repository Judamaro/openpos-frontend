// SPDX-License-Identifier: AGPL-3.0-or-later
import { SubmitAttempt } from '@shared/util/submit-attempt';
import { insufficientStockItems } from './adjustment-errors';
import { INITIAL_STOCK_MAX_BYTES, toRowErrors, validateInitialStockFile } from './initial-stock';
import { reorderCsvRows } from './reorder';
import { ApiError } from '@core/api/problem';

describe('initial stock helpers', () => {
  it('validates extension, size and emptiness', () => {
    expect(validateInitialStockFile({ name: 'a.CSV', size: 10 })).toBeNull();
    expect(validateInitialStockFile({ name: 'a.xlsx', size: 10 })).toBe('NOT_CSV');
    expect(validateInitialStockFile({ name: 'a.csv', size: 0 })).toBe('EMPTY');
    expect(validateInitialStockFile({ name: 'a.csv', size: INITIAL_STOCK_MAX_BYTES + 1 })).toBe(
      'FILE_TOO_LARGE',
    );
  });

  it('parses row errors', () => {
    expect(
      toRowErrors([
        { field: 'rows[3].sku', code: 'SKU_NOT_FOUND', message: 'x' },
        { field: 'file', code: 'X', message: 'y' },
      ]),
    ).toEqual([
      { row: 3, column: 'sku', code: 'SKU_NOT_FOUND', message: 'x' },
      { row: null, column: 'file', code: 'X', message: 'y' },
    ]);
  });
});

describe('SubmitAttempt', () => {
  it('keeps id and key until reset, and after an unknown outcome', () => {
    const a = new SubmitAttempt();
    const first = a.get();
    expect(a.get()).toEqual(first);
    a.failed(new ApiError({ status: 0 }));
    a.failed(new ApiError({ status: 503 }));
    expect(a.get()).toEqual(first);
  });
  it('renews after a definite 4xx or on reset', () => {
    const a = new SubmitAttempt();
    const first = a.get();
    a.failed(new ApiError({ status: 409, code: 'INSUFFICIENT_STOCK' }));
    const second = a.get();
    expect(second.key).not.toBe(first.key);
    a.reset();
    expect(a.get().id).not.toBe(second.id);
  });
});

describe('error helpers and exports', () => {
  it('reads the variants of INSUFFICIENT_STOCK', () => {
    const e = new ApiError({
      status: 409,
      code: 'INSUFFICIENT_STOCK',
      variants: [{ variant_id: 'v1', sku: 'A', requested: '5.000', available: '2.000' }],
    });
    expect(insufficientStockItems(e)).toEqual([
      { variant_id: 'v1', sku: 'A', requested: '5.000', available: '2.000' },
    ]);
    expect(insufficientStockItems(new ApiError({ status: 409, code: 'OTHER' }))).toEqual([]);
  });

  it('builds the reorder CSV rows', () => {
    const rows = reorderCsvRows([
      {
        variant_id: 'v',
        sku: 'A',
        display_name: 'Cola, 350',
        on_hand: '2.000',
        threshold: '5.000',
        avg_daily_sales: '1.500',
        days_of_cover: null,
        suggested_quantity: '43.000',
      },
    ]);
    expect(rows[0][0]).toBe('sku');
    expect(rows[1]).toEqual(['A', 'Cola, 350', '2.000', '5.000', '1.500', '', '43.000']);
  });
});
