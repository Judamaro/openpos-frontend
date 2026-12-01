// SPDX-License-Identifier: AGPL-3.0-or-later
import { ReorderSuggestion } from './models';

export const REORDER_CSV_HEADER = [
  'sku',
  'name',
  'on_hand',
  'threshold',
  'avg_daily_sales',
  'days_of_cover',
  'suggested_quantity',
] as const;

/** Rows (header included) of the reorder-suggestions export. */
export function reorderCsvRows(list: readonly ReorderSuggestion[]): string[][] {
  return [
    [...REORDER_CSV_HEADER],
    ...list.map((s) => [
      s.sku,
      s.display_name,
      s.on_hand,
      s.threshold,
      s.avg_daily_sales,
      s.days_of_cover ?? '',
      s.suggested_quantity,
    ]),
  ];
}
