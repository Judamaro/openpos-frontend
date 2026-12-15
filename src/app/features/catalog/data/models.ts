// SPDX-License-Identifier: AGPL-3.0-or-later
import { BarcodeSymbology } from '@shared/util/barcode';
import { ModifierGroup } from '@shared/catalog/modifiers';

export type { Category } from '@shared/catalog/category-tree';
export type { ModifierGroup, ModifierOption } from '@shared/catalog/modifiers';

export type ItemStatus = 'ACTIVE' | 'ARCHIVED';
export type TaxStatus = 'ACTIVE' | 'INACTIVE';
export type TaxRateType = 'PERCENT' | 'FIXED_PER_UNIT';
export type SellBy = 'UNIT' | 'WEIGHT';
export type TaxSource = 'PRODUCT' | 'CATEGORY' | 'PARENT_CATEGORY' | 'DEFAULT';

export const WEIGHT_UOMS = ['kg', 'g', 'lb', 'L'] as const;

/* ---------- taxes ---------- */

export interface TaxRate {
  id: string;
  name: string;
  type: TaxRateType;
  /** Percent units for PERCENT (`"19.000000"` = 19 %), amount per unit for FIXED_PER_UNIT. */
  rate: string;
  is_compound: boolean;
  fiscal_code: string | null;
  /** Business-local calendar dates (YYYY-MM-DD), both inclusive. */
  valid_from: string | null;
  valid_to: string | null;
  status: TaxStatus;
  version: number;
}

export interface CreateTaxRateRequest {
  name: string;
  type: TaxRateType;
  rate: string;
  is_compound: boolean;
  fiscal_code?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
}

export type UpdateTaxRateRequest = Partial<CreateTaxRateRequest> & { status?: TaxStatus };

export interface TaxProfileRate {
  rate_id: string;
  name: string;
  sequence: number;
  type: TaxRateType;
  rate: string;
  is_compound: boolean;
  fiscal_code: string | null;
}

export interface TaxProfile {
  id: string;
  name: string;
  is_default: boolean;
  status: TaxStatus;
  rates: TaxProfileRate[];
  version: number;
}

export interface CreateTaxProfileRequest {
  name: string;
  rate_ids: string[];
  is_default: boolean;
}

export type UpdateTaxProfileRequest = Partial<CreateTaxProfileRequest> & { status?: TaxStatus };

export interface TaxTemplateImportResult {
  template: string;
  rates_created: number;
  profiles_created: number;
  skipped: number;
  default_profile_id: string | null;
}

export interface EffectiveTaxRate {
  rate_id: string;
  name: string;
  type: TaxRateType;
  rate: string;
  is_compound: boolean;
  fiscal_code: string | null;
  sequence: number;
}

export interface EffectiveTax {
  product_id: string;
  at: string;
  local_date: string;
  profile_id: string | null;
  profile_name: string | null;
  source: TaxSource | null;
  rates: EffectiveTaxRate[];
}

/* ---------- categories ---------- */

export interface CreateCategoryRequest {
  id?: string;
  name: string;
  parent_id?: string | null;
  code_prefix?: string | null;
  tax_profile_id?: string | null;
  sort_order?: number | null;
  color?: string | null;
}

export interface UpdateCategoryRequest {
  name?: string;
  parent_id?: string | null;
  code_prefix?: string;
  tax_profile_id?: string | null;
  sort_order?: number;
  color?: string | null;
  status?: ItemStatus;
}

/* ---------- products ---------- */

export interface Barcode {
  code: string;
  symbology: BarcodeSymbology;
}

export interface Variant {
  id: string;
  sku: string;
  name_suffix: string | null;
  price: string;
  cost: string;
  is_default: boolean;
  low_stock_threshold: string | null;
  status: ItemStatus;
  barcodes: Barcode[];
  /** The value the variant takes on each option axis (empty for a product without options). */
  option_values?: VariantOptionValue[];
  version: number;
}

/** `VariantOptionValueDto`. */
export interface VariantOptionValue {
  option_id: string;
  option: string;
  value_id: string;
  value: string;
}

/** `ProductOptionValueDto`. */
export interface ProductOptionValue {
  id: string;
  value: string;
  sort_order: number;
}

/** `ProductOptionDto`: an option axis (size, colour...) and its values. */
export interface ProductOption {
  id: string;
  name: string;
  position: number;
  values: ProductOptionValue[];
}

/** `PUT /products/{id}/options`: the complete definition, in order (at most 3 axes, 1 to 50 values each). */
export interface SetOptionsRequest {
  options: { id?: string; name: string; values: { id?: string; value: string }[] }[];
}

/** `POST /products/{id}/variants`. `option_values` maps every axis NAME to a value text. */
export interface AddVariantRequest {
  sku: string | null;
  price: string;
  cost: string | null;
  low_stock_threshold: string | null;
  barcodes: Barcode[];
  option_values: Record<string, string>;
}

/** `POST /products/{id}/variants/generate`. */
export interface GenerateVariantsRequest {
  price: string;
  cost: string | null;
}

/** `PATCH /variants/{id}`: absent leaves a field unchanged; never price, cost or name suffix. */
export interface PatchVariantRequest {
  sku?: string;
  low_stock_threshold?: string | null;
  barcodes?: Barcode[];
  option_values?: Record<string, string>;
}

export interface Product {
  id: string;
  category_id: string | null;
  name: string;
  description: string | null;
  brand: string | null;
  tax_profile_id: string | null;
  track_stock: boolean;
  sell_by: SellBy;
  uom: string;
  allow_zero_price: boolean;
  allow_negative_stock: boolean;
  no_discount: boolean;
  image_asset_id: string | null;
  status: ItemStatus;
  /** The default variant. */
  variant: Variant;
  /** Option axes, by position. Absent on list rows. */
  options?: ProductOption[];
  /** Every variant, archived ones included (list rows carry them too). */
  variants?: Variant[];
  /** The active modifier groups assigned, in presentation order, with their active options (CAT-05). */
  modifier_groups?: ModifierGroup[];
  updated_at: string;
  version: number;
}

export interface CreateVariantRequest {
  id?: string;
  sku?: string | null;
  name_suffix?: string | null;
  price: string;
  cost?: string | null;
  low_stock_threshold?: string | null;
  barcodes?: Barcode[];
}

export interface CreateProductRequest {
  id?: string;
  category_id?: string | null;
  name: string;
  description?: string | null;
  brand?: string | null;
  tax_profile_id?: string | null;
  track_stock: boolean;
  sell_by: SellBy;
  uom: string;
  allow_zero_price: boolean;
  allow_negative_stock: boolean;
  no_discount: boolean;
  variant: CreateVariantRequest;
}

/** PATCH body: absent = unchanged, `null` clears nullable fields. Never carries price or cost. */
export interface UpdateProductRequest {
  name?: string;
  description?: string | null;
  brand?: string | null;
  category_id?: string | null;
  tax_profile_id?: string | null;
  track_stock?: boolean;
  sell_by?: SellBy;
  uom?: string;
  allow_zero_price?: boolean;
  allow_negative_stock?: boolean;
  no_discount?: boolean;
  variant?: {
    sku?: string;
    name_suffix?: string | null;
    /** JSON number on PATCH (backend quirk). */
    low_stock_threshold?: number | null;
    barcodes?: Barcode[];
  };
}

export interface ChangePriceRequest {
  price: string;
  cost?: string | null;
  reason?: string | null;
}

export interface PriceHistoryEntry {
  id: string;
  variant_id: string;
  old_price: string;
  new_price: string;
  old_cost: string;
  new_cost: string;
  changed_by: string | null;
  changed_at: string;
  reason: string | null;
}

export interface ProductListQuery {
  q?: string;
  status?: 'active' | 'archived' | '';
  category?: string | null;
  cursor?: string | null;
  limit?: number;
  /** `?sort=` (name, sku, price, created_at, updated_at; `-` = descending). */
  sort?: string | null;
}

/* ---------- modifier groups (CAT-05) ---------- */

/** An option in the create and patch bodies: with `id` it updates an existing one, without it creates one. */
export interface ModifierOptionRequest {
  id?: string;
  name: string;
  price_delta: string;
  consumes_variant_id?: string | null;
  consumes_quantity?: string | null;
  sort_order?: number;
}

/** `POST /modifier-groups`. */
export interface CreateModifierGroupRequest {
  id?: string;
  name: string;
  min_select: number;
  max_select: number;
  options: ModifierOptionRequest[];
}

/** `PATCH /modifier-groups/{id}`: absent leaves a field; `options` replaces them all (absent ones are archived). */
export interface UpdateModifierGroupRequest {
  name?: string;
  min_select?: number;
  max_select?: number;
  options?: ModifierOptionRequest[];
}

/* ---------- imports ---------- */

export type ImportMode = 'CREATE_ONLY' | 'UPDATE_ONLY' | 'UPSERT';
export type ImportStatus =
  'UPLOADED' | 'VALIDATING' | 'VALIDATED' | 'APPLYING' | 'COMPLETED' | 'FAILED';

export interface ImportOptionsDto {
  delimiter: string;
  skip_invalid: boolean;
  create_missing_categories: boolean;
}

/** Validation status of one import row (`GET /imports/{id}/rows`). */
export type ImportRowStatus = 'VALID' | 'ERROR' | 'WARNING';
export type ImportRowAction = 'CREATE' | 'UPDATE' | 'UNCHANGED' | 'INVALID';

export interface ImportRowIssue {
  column: string;
  code: string;
  message: string;
  severity: string;
}

/** `ImportRowDto`: one row of the file after validation; kept until the job is applied. */
export interface ImportRow {
  /** Row number in the file, header included. */
  row: number;
  status: ImportRowStatus;
  action: ImportRowAction;
  sku: string | null;
  /** Values read from the file (money as strings). */
  values: Record<string, unknown>;
  issues: ImportRowIssue[];
}

export interface ImportJob {
  id: string;
  type: string;
  mode: ImportMode;
  status: ImportStatus;
  total_rows: number;
  valid_rows: number;
  error_rows: number;
  warning_rows: number;
  created_rows: number;
  updated_rows: number;
  unchanged_rows: number;
  options: ImportOptionsDto;
  error_report_asset_id: string | null;
  failure_reason: string | null;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  version: number;
}

export interface ImportUploadOptions {
  mode: ImportMode;
  delimiter: ',' | ';';
  skipInvalid: boolean;
  createMissingCategories: boolean;
}
