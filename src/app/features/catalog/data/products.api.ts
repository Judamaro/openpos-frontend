// SPDX-License-Identifier: AGPL-3.0-or-later
import { HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { CursorPage } from '@core/api/pagination';
import {
  ChangePriceRequest,
  CreateProductRequest,
  AddVariantRequest,
  GenerateVariantsRequest,
  PatchVariantRequest,
  SetOptionsRequest,
  PriceHistoryEntry,
  Product,
  ProductListQuery,
  UpdateProductRequest,
  Variant,
} from './models';

const OPTS = { skipErrorToast: true };

/** CAT-01 / CAT-02: products, their option axes and their variants. */
@Injectable({ providedIn: 'root' })
export class ProductsApi {
  private readonly api = inject(ApiClient);

  list(q: ProductListQuery): Observable<CursorPage<Product>> {
    return this.api.get<CursorPage<Product>>('/products', {
      params: {
        q: q.q?.trim(),
        'filter[status]': q.status,
        'filter[category]': q.category,
        cursor: q.cursor,
        limit: q.limit ?? 25,
        sort: q.sort,
      },
      ...OPTS,
    });
  }
  get(id: string): Observable<Product> {
    return this.api.get<Product>(`/products/${id}`, OPTS);
  }
  create(body: CreateProductRequest): Observable<Product> {
    return this.api.post<Product>('/products', body, OPTS);
  }
  /** `version` is the PRODUCT version (not the variant's). Price and cost are never sent here. */
  update(id: string, body: UpdateProductRequest, version: number): Observable<Product> {
    return this.api.patch<Product>(`/products/${id}`, body, { version, ...OPTS });
  }
  archive(id: string): Observable<Product> {
    return this.api.post<Product>(`/products/${id}/archive`, null, OPTS);
  }
  restore(id: string): Observable<Product> {
    return this.api.post<Product>(`/products/${id}/restore`, null, OPTS);
  }
  delete(id: string): Observable<void> {
    return this.api.delete<void>(`/products/${id}`, OPTS);
  }

  /** `version` is the PRODUCT version. Returns the product with its new options (and renamed variant suffixes). */
  setOptions(id: string, body: SetOptionsRequest, version: number): Observable<Product> {
    return this.api.put<Product>(`/products/${id}/options`, body, { version, ...OPTS });
  }
  createVariant(productId: string, body: AddVariantRequest): Observable<Variant> {
    return this.api.post<Variant>(`/products/${productId}/variants`, body, OPTS);
  }
  /** Creates every missing combination of option values with one price and cost; returns the product. */
  generateVariants(productId: string, body: GenerateVariantsRequest): Observable<Product> {
    return this.api.post<Product>(`/products/${productId}/variants/generate`, body, OPTS);
  }
  /** `version` is the VARIANT version. */
  updateVariant(
    variantId: string,
    body: PatchVariantRequest,
    version: number,
  ): Observable<Variant> {
    return this.api.patch<Variant>(`/variants/${variantId}`, body, { version, ...OPTS });
  }
  archiveVariant(variantId: string): Observable<Variant> {
    return this.api.post<Variant>(`/variants/${variantId}/archive`, null, OPTS);
  }
  restoreVariant(variantId: string): Observable<Variant> {
    return this.api.post<Variant>(`/variants/${variantId}/restore`, null, OPTS);
  }
  makeDefaultVariant(variantId: string): Observable<Variant> {
    return this.api.post<Variant>(`/variants/${variantId}/make-default`, null, OPTS);
  }

  /** `variantVersion` is the VARIANT version (`product.variant.version`). Sensitive: wrap with `withOverride`. */
  changePrice(
    variantId: string,
    body: ChangePriceRequest,
    variantVersion: number,
    overrideToken?: string,
  ): Observable<Variant> {
    return this.api.put<Variant>(`/variants/${variantId}/price`, body, {
      version: variantVersion,
      overrideToken,
      ...OPTS,
    });
  }
  priceHistory(
    variantId: string,
    cursor: string | null,
  ): Observable<CursorPage<PriceHistoryEntry>> {
    return this.api.get<CursorPage<PriceHistoryEntry>>(`/variants/${variantId}/price-history`, {
      params: { cursor, limit: 20 },
      ...OPTS,
    });
  }

  exportCsv(filter: Pick<ProductListQuery, 'status' | 'category'>): Observable<HttpResponse<Blob>> {
    return this.api.getBlob('/exports/products.csv', {
      params: { 'filter[status]': filter.status, 'filter[category]': filter.category },
      skipErrorToast: true,
    });
  }
}
