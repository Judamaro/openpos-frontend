// SPDX-License-Identifier: AGPL-3.0-or-later
import { PaymentKind, SellBy } from '@shared/sales/sale.models';

/** `PosVariantDto` of `GET /pos/search` and `GET /pos/lookup`. */
export interface PosVariant {
  id: string;
  product_id: string;
  sku: string;
  display_name: string;
  price: string;
  tax_profile_id: string | null;
  sell_by: SellBy;
  uom: string;
  track_stock: boolean;
  allow_negative_stock: boolean;
  no_discount: boolean;
  category_id: string | null;
  image_asset_id: string | null;
  image_url: string | null;
  /** Available units in the branch; null when stock is not tracked. */
  stock_available: string | null;
}

export type CodeMatch = 'BARCODE' | 'SKU' | 'SCALE';

export interface PosLookup {
  variant: PosVariant;
  matched_by: CodeMatch;
  embedded_quantity: string | null;
  embedded_price: string | null;
}

export interface CustomerSearchResult {
  id: string;
  full_name: string;
  document_type: string | null;
  document_number: string | null;
  phone_e164: string | null;
  email: string | null;
  is_system: boolean;
}

/** `POST /customers` body (only the name is mandatory). */
export interface CreateCustomerRequest {
  id: string;
  type: 'PERSON' | 'COMPANY';
  full_name: string;
  document_type?: string | null;
  document_number?: string | null;
  phone?: string | null;
  email?: string | null;
}

export interface CreatedCustomer {
  id: string;
  full_name: string;
  document_type: string | null;
  document_number: string | null;
  phone_e164: string | null;
  email: string | null;
  is_system: boolean;
}

export interface PosPaymentMethod {
  id: string;
  code: string;
  name: string;
  kind: PaymentKind;
  requires_reference: boolean;
  opens_drawer: boolean;
  plugin_provider: string | null;
  sort_order: number;
}

export interface PosDenomination {
  currency_code: string;
  value: string;
  kind: 'BILL' | 'COIN';
}

export interface PosCategory {
  id: string;
  parent_id: string | null;
  name: string;
  sort_order: number;
  status: 'ACTIVE' | 'ARCHIVED';
}
