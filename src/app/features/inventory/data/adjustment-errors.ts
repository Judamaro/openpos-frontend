// SPDX-License-Identifier: AGPL-3.0-or-later
import { isApiError } from '@core/api/problem';
import { InsufficientStockItem } from './models';

/** Variants listed by an INSUFFICIENT_STOCK problem (`variants` extension). */
export function insufficientStockItems(e: unknown): InsufficientStockItem[] {
  if (!isApiError(e) || e.code !== 'INSUFFICIENT_STOCK') return [];
  const raw = e.extra<unknown>('variants');
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === 'object')
    .map((x) => ({
      variant_id: String(x['variant_id'] ?? ''),
      sku: String(x['sku'] ?? ''),
      requested: String(x['requested'] ?? ''),
      available: String(x['available'] ?? ''),
    }));
}

/** Value and threshold reported by ADJUSTMENT_APPROVAL_REQUIRED or COUNT_APPROVAL_REQUIRED, if any. */
export function approvalInfo(e: unknown): { value: string; threshold: string } | null {
  if (!isApiError(e)) return null;
  if (e.code !== 'ADJUSTMENT_APPROVAL_REQUIRED' && e.code !== 'COUNT_APPROVAL_REQUIRED')
    return null;
  const value = e.extra<string>('value');
  const threshold = e.extra<string>('threshold');
  return value !== undefined && threshold !== undefined
    ? { value: String(value), threshold: String(threshold) }
    : null;
}
