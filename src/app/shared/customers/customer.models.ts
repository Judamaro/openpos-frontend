// SPDX-License-Identifier: AGPL-3.0-or-later
// Wire models of the Customers module (snake_case). No decimal travels in a request of this module; the money in the
// responses (`total`, `total_spent`, `avg_ticket`...) is a [MoneyString] and `quantity`/`units` a [QuantityString].

export type CustomerType = 'PERSON' | 'COMPANY';

/** Document types accepted by the Colombian validator of the backend (`ColombiaDocumentValidator`). */
export const DOCUMENT_TYPES = ['CC', 'NIT', 'CE', 'PAS'] as const;

/** Row of `GET /customers/search` (`CustomerSearchResultDto`). */
export interface CustomerSearchResult {
  id: string;
  full_name: string;
  document_type: string | null;
  document_number: string | null;
  phone_e164: string | null;
  email: string | null;
  is_system: boolean;
}

/** Item of `GET /customers` (the paginated list, by name): the search fields plus the credit account. */
export interface CustomerListItem extends Omit<CustomerSearchResult, 'is_system'> {
  credit_enabled: boolean;
  /** [MoneyString] */
  credit_limit: string;
  /** [MoneyString] */
  balance: string;
}

/** `CustomerDto`. `version` is the ETag / `If-Match` value. */
export interface Customer {
  id: string;
  type: CustomerType;
  full_name: string;
  document_type: string | null;
  document_number: string | null;
  phone_e164: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  tax_regime: string | null;
  marketing_opt_in: boolean;
  privacy_policy_version: string | null;
  consent_at: string | null;
  notes: string | null;
  is_system: boolean;
  status: string;
  anonymized_at: string | null;
  fiscal_data: unknown;
  created_at: string;
  version: number;
}

/** `POST /customers` body (only `full_name` is mandatory; `id` must be a client UUID v7). */
export interface CreateCustomerRequest {
  id: string;
  type?: CustomerType;
  full_name: string;
  document_type?: string | null;
  document_number?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  tax_regime?: string | null;
  marketing_opt_in?: boolean;
  privacy_policy_version?: string | null;
  notes?: string | null;
}

/**
 * `PATCH /customers/{id}` body (`If-Match`). Only the fields present are changed; a `Patchable<string?>` sent as
 * `null` is cleared. `full_name`, `type` and `marketing_opt_in` are plain (not clearable).
 */
export interface UpdateCustomerRequest {
  full_name?: string;
  type?: CustomerType;
  document_type?: string | null;
  document_number?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  city?: string | null;
  tax_regime?: string | null;
  marketing_opt_in?: boolean;
  privacy_policy_version?: string | null;
  notes?: string | null;
}

export interface CustomerSaleLine {
  variant_id: string;
  sku: string;
  name: string;
  quantity: string;
  unit_price: string;
  total: string;
}

/** `CustomerSaleDto`. `lines`, `branch_id` and `cashier_id` are null without `customers.history.read`. */
export interface CustomerSale {
  sale_id: string;
  ticket_number: string | null;
  status: string;
  voided: boolean;
  total: string;
  currency: string;
  completed_at: string | null;
  voided_at: string | null;
  branch_id: string | null;
  cashier_id: string | null;
  lines: CustomerSaleLine[] | null;
}

export interface TopProduct {
  variant_id: string;
  sku: string;
  name: string;
  units: string;
}

export interface CustomerStats {
  customer_id: string;
  purchases_count: number;
  total_spent: string;
  avg_ticket: string;
  last_purchase_at: string | null;
  currency: string | null;
  top_products: TopProduct[];
  updated_at: string | null;
}

/** `GET /customers/{id}/export` (habeas data). */
export interface CustomerExport {
  exported_at: string;
  customer: Customer;
}

export interface CustomerSalesQuery {
  /** ISO instants. */
  from?: string | null;
  to?: string | null;
  cursor?: string | null;
  limit?: number;
  /** `?sort=` (completed_at, total, ticket_number). */
  sort?: string | null;
}
