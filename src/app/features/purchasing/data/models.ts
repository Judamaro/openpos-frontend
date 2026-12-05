// SPDX-License-Identifier: AGPL-3.0-or-later

export type SupplierStatus = 'ACTIVE' | 'INACTIVE';

/** `GET /suppliers/{id}` (COM-01). `phone` is E.164. */
export interface Supplier {
  id: string;
  name: string;
  tax_id: string | null;
  code: string | null;
  email: string | null;
  phone: string | null;
  payment_terms_days: number;
  notes: string | null;
  status: SupplierStatus;
  created_at: string;
  updated_at: string;
  version: number;
}

/** `POST /suppliers`: an omitted optional field stays empty. */
export interface CreateSupplierRequest {
  name: string;
  tax_id?: string;
  code?: string;
  email?: string;
  phone?: string;
  payment_terms_days?: number;
  notes?: string;
}

/** `PATCH /suppliers/{id}`: a field not sent stays; an empty optional text (`""`) clears it. */
export interface UpdateSupplierRequest {
  name?: string;
  tax_id?: string;
  code?: string;
  email?: string;
  phone?: string;
  payment_terms_days?: number;
  notes?: string;
  status?: SupplierStatus;
}

/** A variant a supplier sells (`GET /suppliers/{id}/products`). `last_cost` is a decimal string. */
export interface SupplierProduct {
  id: string;
  supplier_id: string;
  variant_id: string;
  sku: string;
  display_name: string;
  supplier_sku: string | null;
  last_cost: string | null;
  last_cost_at: string | null;
  is_preferred: boolean;
  version: number;
}

/** One item of `PUT /suppliers/{id}/products`: a null or omitted field keeps its value; `""` clears the SKU. */
export interface SupplierProductInput {
  variant_id: string;
  supplier_sku?: string | null;
  is_preferred?: boolean | null;
}

export interface SupplierListQuery {
  q?: string;
  status?: SupplierStatus | null;
  cursor?: string | null;
  limit?: number;
}
