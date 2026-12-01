// SPDX-License-Identifier: AGPL-3.0-or-later
import { FieldError } from '@core/api/problem';

/** Same limits as the backend (`InitialStockLimits`): 5 MB and 10,000 rows. */
export const INITIAL_STOCK_MAX_BYTES = 5 * 1024 * 1024;
export const INITIAL_STOCK_MAX_ROWS = 10_000;

export const INITIAL_STOCK_TEMPLATE: readonly (readonly string[])[] = [
  ['sku', 'quantity', 'unit_cost'],
  ['COLA-350', '24', '1800'],
  ['AGUA-600', '48', ''],
];

export type InitialStockFileIssue = 'NOT_CSV' | 'FILE_TOO_LARGE' | 'EMPTY';

/** Client check before uploading; `null` = ok. */
export function validateInitialStockFile(file: {
  name: string;
  size: number;
}): InitialStockFileIssue | null {
  if (!/\.csv$/i.test(file.name)) return 'NOT_CSV';
  if (file.size === 0) return 'EMPTY';
  if (file.size > INITIAL_STOCK_MAX_BYTES) return 'FILE_TOO_LARGE';
  return null;
}

export interface RowError {
  row: number | null;
  column: string;
  code: string;
  message: string;
}

/** `rows[12].sku` -> `{ row: 12, column: 'sku' }`; fields that do not point at a row keep `row: null`. */
export function toRowErrors(errors: readonly FieldError[]): RowError[] {
  return errors.map((e) => {
    const m = /rows?\[(\d+)\]\.?([\w.]*)/i.exec(e.field ?? '');
    return {
      row: m ? Number(m[1]) : null,
      column: m ? m[2] : (e.field ?? ''),
      code: e.code,
      message: e.message,
    };
  });
}
