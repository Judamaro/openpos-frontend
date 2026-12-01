// SPDX-License-Identifier: AGPL-3.0-or-later
import { BarcodeSymbology } from '@shared/util/barcode';
import {
  Barcode,
  CreateProductRequest,
  Product,
  SellBy,
  UpdateProductRequest,
  WEIGHT_UOMS,
} from './models';

/** Raw value of the product form (see `ProductFormPage`). Money fields are decimal strings. */
export interface ProductFormValue {
  name: string;
  description: string;
  brand: string;
  category_id: string | null;
  tax_profile_id: string | null;
  track_stock: boolean;
  sell_by: SellBy;
  uom: string;
  allow_zero_price: boolean;
  allow_negative_stock: boolean;
  no_discount: boolean;
  sku: string;
  name_suffix: string;
  /** Create only. */
  price: string | null;
  /** Create only. */
  cost: string | null;
  low_stock_threshold: number | null;
  barcodes: { code: string; symbology: BarcodeSymbology }[];
}

const blank = (s: string): string | null => (s.trim() === '' ? null : s.trim());

/** Unit products are always `unit`; by weight the unit must be one of kg/g/lb/L. */
export function effectiveUom(sellBy: SellBy, uom: string): string {
  if (sellBy === 'UNIT') return 'unit';
  return (WEIGHT_UOMS as readonly string[]).includes(uom) ? uom : 'kg';
}

/** Trims codes, drops empty rows and duplicates (first wins). */
export function normalizeBarcodes(list: readonly Barcode[]): Barcode[] {
  const seen = new Set<string>();
  const out: Barcode[] = [];
  for (const b of list) {
    const code = b.code.trim();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    out.push({ code, symbology: b.symbology });
  }
  return out;
}

const sameBarcodes = (a: readonly Barcode[], b: readonly Barcode[]): boolean =>
  a.length === b.length &&
  a.every((x, i) => x.code === b[i].code && x.symbology === b[i].symbology);

/** `POST /products` body: product + default variant (price and cost only exist here). */
export function toCreateRequest(
  v: ProductFormValue,
  ids: { productId: string; variantId: string },
): CreateProductRequest {
  const barcodes = normalizeBarcodes(v.barcodes);
  return {
    id: ids.productId,
    category_id: v.category_id,
    name: v.name.trim(),
    description: blank(v.description),
    brand: blank(v.brand),
    tax_profile_id: v.tax_profile_id,
    track_stock: v.track_stock,
    sell_by: v.sell_by,
    uom: effectiveUom(v.sell_by, v.uom),
    allow_zero_price: v.allow_zero_price,
    allow_negative_stock: v.allow_negative_stock,
    no_discount: v.no_discount,
    variant: {
      id: ids.variantId,
      sku: blank(v.sku),
      name_suffix: blank(v.name_suffix),
      price: v.price ?? '0',
      cost: v.cost,
      low_stock_threshold: v.low_stock_threshold === null ? null : String(v.low_stock_threshold),
      barcodes,
    },
  };
}

/**
 * `PATCH /products/{id}` body with only the fields that changed. NEVER contains price or cost
 * (the backend rejects them: use `PUT /variants/{id}/price`). Returns `null` when nothing changed.
 */
export function toUpdateRequest(v: ProductFormValue, p: Product): UpdateProductRequest | null {
  const body: UpdateProductRequest = {};
  const name = v.name.trim();
  if (name !== p.name) body.name = name;
  if (blank(v.description) !== (p.description ?? null)) body.description = blank(v.description);
  if (blank(v.brand) !== (p.brand ?? null)) body.brand = blank(v.brand);
  if (v.category_id !== p.category_id) body.category_id = v.category_id;
  if (v.tax_profile_id !== p.tax_profile_id) body.tax_profile_id = v.tax_profile_id;
  if (v.track_stock !== p.track_stock) body.track_stock = v.track_stock;
  const uom = effectiveUom(v.sell_by, v.uom);
  if (v.sell_by !== p.sell_by) body.sell_by = v.sell_by;
  if (uom !== p.uom || v.sell_by !== p.sell_by) body.uom = uom;
  if (v.allow_zero_price !== p.allow_zero_price) body.allow_zero_price = v.allow_zero_price;
  if (v.allow_negative_stock !== p.allow_negative_stock)
    body.allow_negative_stock = v.allow_negative_stock;
  if (v.no_discount !== p.no_discount) body.no_discount = v.no_discount;

  const variant: NonNullable<UpdateProductRequest['variant']> = {};
  const sku = v.sku.trim();
  if (sku && sku !== p.variant.sku) variant.sku = sku;
  if (blank(v.name_suffix) !== (p.variant.name_suffix ?? null))
    variant.name_suffix = blank(v.name_suffix);
  const currentThreshold =
    p.variant.low_stock_threshold === null ? null : Number(p.variant.low_stock_threshold);
  if (v.low_stock_threshold !== currentThreshold)
    variant.low_stock_threshold = v.low_stock_threshold;
  const barcodes = normalizeBarcodes(v.barcodes);
  if (!sameBarcodes(barcodes, p.variant.barcodes)) variant.barcodes = barcodes;
  if (Object.keys(variant).length) body.variant = variant;

  return Object.keys(body).length ? body : null;
}

/** Initial form value for a product being edited, or for a new one. */
export function toFormValue(p: Product | null): ProductFormValue {
  return {
    name: p?.name ?? '',
    description: p?.description ?? '',
    brand: p?.brand ?? '',
    category_id: p?.category_id ?? null,
    tax_profile_id: p?.tax_profile_id ?? null,
    track_stock: p?.track_stock ?? true,
    sell_by: p?.sell_by ?? 'UNIT',
    uom: p?.uom ?? 'unit',
    allow_zero_price: p?.allow_zero_price ?? false,
    allow_negative_stock: p?.allow_negative_stock ?? false,
    no_discount: p?.no_discount ?? false,
    sku: p?.variant.sku ?? '',
    name_suffix: p?.variant.name_suffix ?? '',
    price: p?.variant.price ?? null,
    cost: p?.variant.cost ?? null,
    low_stock_threshold:
      p?.variant.low_stock_threshold != null ? Number(p.variant.low_stock_threshold) : null,
    barcodes: (p?.variant.barcodes ?? []).map((b) => ({ ...b })),
  };
}
