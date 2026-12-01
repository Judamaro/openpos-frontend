// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import {
  CreateTaxProfileRequest,
  CreateTaxRateRequest,
  EffectiveTax,
  TaxProfile,
  TaxRate,
  TaxTemplateImportResult,
  UpdateTaxProfileRequest,
  UpdateTaxRateRequest,
} from './models';

const OPTS = { skipErrorToast: true };

/** CFG-05: tax rates, tax profiles, the Colombia (DIAN) template and the effective tax of a product. */
@Injectable({ providedIn: 'root' })
export class TaxesApi {
  private readonly api = inject(ApiClient);

  rates(): Observable<TaxRate[]> {
    return this.api.get<{ data: TaxRate[] }>('/tax-rates', OPTS).pipe(map((r) => r.data));
  }
  createRate(body: CreateTaxRateRequest): Observable<TaxRate> {
    return this.api.post<TaxRate>('/tax-rates', body, OPTS);
  }
  updateRate(id: string, body: UpdateTaxRateRequest, version: number): Observable<TaxRate> {
    return this.api.patch<TaxRate>(`/tax-rates/${id}`, body, { version, ...OPTS });
  }
  deleteRate(id: string): Observable<void> {
    return this.api.delete<void>(`/tax-rates/${id}`, OPTS);
  }

  profiles(): Observable<TaxProfile[]> {
    return this.api.get<{ data: TaxProfile[] }>('/tax-profiles', OPTS).pipe(map((r) => r.data));
  }
  createProfile(body: CreateTaxProfileRequest): Observable<TaxProfile> {
    return this.api.post<TaxProfile>('/tax-profiles', body, OPTS);
  }
  updateProfile(
    id: string,
    body: UpdateTaxProfileRequest,
    version: number,
  ): Observable<TaxProfile> {
    return this.api.patch<TaxProfile>(`/tax-profiles/${id}`, body, { version, ...OPTS });
  }
  deleteProfile(id: string): Observable<void> {
    return this.api.delete<void>(`/tax-profiles/${id}`, OPTS);
  }
  importTemplate(template = 'co-dian'): Observable<TaxTemplateImportResult> {
    return this.api.post<TaxTemplateImportResult>('/tax-profiles/import-template', null, {
      params: { template },
      ...OPTS,
    });
  }

  effectiveTax(productId: string): Observable<EffectiveTax> {
    return this.api.get<EffectiveTax>(`/products/${productId}/effective-tax`, {
      skipErrorToast: true,
    });
  }
}
