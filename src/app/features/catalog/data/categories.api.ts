// SPDX-License-Identifier: AGPL-3.0-or-later
import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ApiClient } from '@core/api/api-client';
import { Category, CreateCategoryRequest, UpdateCategoryRequest } from './models';

const OPTS = { skipErrorToast: true };

@Injectable({ providedIn: 'root' })
export class CategoriesApi {
  private readonly api = inject(ApiClient);

  /** Flat list with `parent_id` and `depth`; build the tree with `buildCategoryTree`. */
  list(): Observable<Category[]> {
    return this.api.get<{ data: Category[] }>('/categories', OPTS).pipe(map((r) => r.data));
  }
  create(body: CreateCategoryRequest): Observable<Category> {
    return this.api.post<Category>('/categories', body, OPTS);
  }
  update(id: string, body: UpdateCategoryRequest, version: number): Observable<Category> {
    return this.api.patch<Category>(`/categories/${id}`, body, { version, ...OPTS });
  }
  delete(id: string): Observable<void> {
    return this.api.delete<void>(`/categories/${id}`, OPTS);
  }
}
