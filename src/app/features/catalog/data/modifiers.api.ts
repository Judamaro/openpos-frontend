// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import {
  CreateModifierGroupRequest,
  ModifierGroup,
  Product,
  UpdateModifierGroupRequest,
} from './models';

const OPTS = { skipErrorToast: true };

/** CAT-05: modifier groups and their assignment to products. */
@Injectable({ providedIn: 'root' })
export class ModifiersApi {
  private readonly api = inject(ApiClient);

  /** Every group with all its options (archived ones too); `status` narrows the groups. */
  list(status?: 'active' | 'archived'): Observable<ModifierGroup[]> {
    return this.api
      .get<{ data: ModifierGroup[] }>('/modifier-groups', {
        params: { 'filter[status]': status },
        ...OPTS,
      })
      .pipe(map((r) => r.data));
  }
  get(id: string): Observable<ModifierGroup> {
    return this.api.get<ModifierGroup>(`/modifier-groups/${id}`, OPTS);
  }
  create(body: CreateModifierGroupRequest): Observable<ModifierGroup> {
    return this.api.post<ModifierGroup>('/modifier-groups', body, OPTS);
  }
  update(id: string, body: UpdateModifierGroupRequest, version: number): Observable<ModifierGroup> {
    return this.api.patch<ModifierGroup>(`/modifier-groups/${id}`, body, { version, ...OPTS });
  }
  archive(id: string): Observable<ModifierGroup> {
    return this.api.post<ModifierGroup>(`/modifier-groups/${id}/archive`, null, OPTS);
  }
  restore(id: string): Observable<ModifierGroup> {
    return this.api.post<ModifierGroup>(`/modifier-groups/${id}/restore`, null, OPTS);
  }
  /** Replaces the groups of a product (ordered, at most 10 active ones); returns the product. */
  setProductGroups(productId: string, groupIds: string[]): Observable<Product> {
    return this.api.put<Product>(
      `/products/${productId}/modifier-groups`,
      { group_ids: groupIds },
      OPTS,
    );
  }
}
