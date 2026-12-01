// SPDX-License-Identifier: AGPL-3.0-or-later
import { QueryValue } from '@core/api/api-client';
import { zonedDayStartIso } from '@shared/util/zoned-time';
import { SaleSearchFilters } from './sale.models';

const blank = (v: string | null | undefined): string | undefined => v?.trim() || undefined;

/**
 * Query string of `GET /sales`. Backend names: `ticket_number`, `from` (completed at or after), `to` (completed
 * BEFORE: exclusive, so the inclusive end day becomes the start of the next day), `total` (exact), `customer_id`,
 * `reference_last4`, `status`, `limit`, `cursor`. Dates are the business-timezone calendar days sent as UTC instants.
 * Query values are plain text (the JSON string-vs-number rule only concerns request bodies).
 */
export function buildSaleSearchParams(
  f: SaleSearchFilters,
  timeZone: string,
  cursor: string | null = null,
  limit = 25,
): Record<string, QueryValue> {
  return {
    ticket_number: blank(f.ticketNumber),
    from: f.fromDate ? (zonedDayStartIso(f.fromDate, timeZone) ?? undefined) : undefined,
    to: f.toDate ? (zonedDayStartIso(f.toDate, timeZone, 1) ?? undefined) : undefined,
    total: blank(f.total),
    customer_id: f.customerId ?? undefined,
    reference_last4: blank(f.referenceLast4),
    status: f.status ?? undefined,
    limit,
    cursor: cursor ?? undefined,
  };
}
